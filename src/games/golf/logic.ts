import { rankBy } from '../../lib/rng';
import type { GameMode } from '../../types';
import { COUNTDOWN } from '../types';
import { HOLES, capOf } from './course';
import { estimateLeft } from './sim';

/** ホストが持つボールの様子(止まった位置だけ) */
export interface BallSt {
  x: number;
  y: number;
  /** 打数(罰打込み) */
  n: number;
  /** 0:プレー中 1:カップイン 2:ギブアップ 3:時間切れ */
  st: 0 | 1 | 2 | 3;
  /** ショット番号(更新の目印) */
  k: number;
}

export interface Ev {
  i: number;
  id: string;
  /** in:カップイン give:ギブアップ */
  k: 'in' | 'give';
  n: number;
  at: number;
}

export interface S {
  players: string[];
  mode: GameMode;
  /** 遊ぶホール(HOLES の番号) */
  holes: number[];
  /** 今のホール(holes の何番目か) */
  hi: number;
  phase: 'play' | 'card';
  startAt: number;
  endAt: number;
  /** スコア表を見せる終わりの時刻 */
  cardUntil: number;
  /** ホールごとの風 */
  winds: { d: number; s: number }[];
  balls: Record<string, BallSt>;
  /** scores[id][ホール] */
  scores: Record<string, number[]>;
  ev: Ev[];
  seq: number;
  done: boolean;
}

export type A = { k: 'shot'; hi: number; x: number; y: number; n: number; st: 0 | 1 | 2 };

export const limitFor = (mode: GameMode) => (mode === 'party' ? 90000 : 120000);
const CARD_MS = 6500;
const CARD_LAST_MS = 7000;

export const holeOf = (s: S) => HOLES[s.holes[s.hi]];

function resetBalls(s: S) {
  const h = holeOf(s);
  s.balls = {};
  for (const id of s.players) s.balls[id] = { x: h.tee.x, y: h.tee.y, n: 0, st: 0, k: 0 };
}

export function init(players: string[], mode: GameMode, now: number): S {
  const holes = mode === 'party' ? [Math.floor(Math.random() * HOLES.length)] : HOLES.map((_, i) => i);
  const winds = holes.map(() => ({ d: Math.round(Math.random() * 628) / 100, s: Math.round(Math.random() * 4 * 10) / 10 }));
  const startAt = now + COUNTDOWN + 600;
  const s: S = {
    players,
    mode,
    holes,
    hi: 0,
    phase: 'play',
    startAt,
    endAt: startAt + limitFor(mode),
    cardUntil: 0,
    winds,
    balls: {},
    scores: Object.fromEntries(players.map((p) => [p, []])),
    ev: [],
    seq: 0,
    done: false,
  };
  resetBalls(s);
  return s;
}

/** 時間切れの人の点数: その時点の打数 + 残りの予想 + 1打罰(上限はパー+5) */
export function timeoutScore(s: S, b: BallSt): number {
  const h = holeOf(s);
  const cap = capOf(h) + 1;
  if (b.n === 0) return cap;
  const d = Math.hypot(b.x - h.pin.x, b.y - h.pin.y);
  return Math.min(cap, b.n + estimateLeft(d) + 1);
}

function endHole(s: S, now: number) {
  for (const id of s.players) {
    const b = s.balls[id];
    if (b.st === 0) {
      b.st = 3;
      s.scores[id][s.hi] = timeoutScore(s, b);
    }
  }
  s.phase = 'card';
  s.cardUntil = now + (s.hi >= s.holes.length - 1 ? CARD_LAST_MS : CARD_MS);
}

export function action(s: S, a: A, from: string, now: number): boolean {
  if (s.done || s.phase !== 'play' || !s.players.includes(from)) return false;
  if (a.k !== 'shot' || a.hi !== s.hi) return false;
  const b = s.balls[from];
  if (!b || b.st !== 0) return false;
  if (now < s.startAt - 500) return false;
  if (![a.x, a.y, a.n].every(Number.isFinite)) return false;
  const h = holeOf(s);
  const cap = capOf(h);
  const n = Math.max(b.n, Math.min(cap + 1, Math.round(a.n)));
  b.x = Math.round(a.x * 10) / 10;
  b.y = Math.round(a.y * 10) / 10;
  b.n = n;
  b.k++;
  if (a.st === 1) {
    b.st = 1;
    b.x = h.pin.x;
    b.y = h.pin.y;
    s.scores[from][s.hi] = n;
    s.ev.push({ i: ++s.seq, id: from, k: 'in', n, at: now });
  } else if (a.st === 2 || n >= cap + 1) {
    b.st = 2;
    s.scores[from][s.hi] = cap + 1;
    s.ev.push({ i: ++s.seq, id: from, k: 'give', n: cap + 1, at: now });
  }
  if (s.players.every((p) => s.balls[p].st !== 0)) endHole(s, now);
  return true;
}

export function tick(s: S, now: number): boolean {
  if (s.done) return false;
  let changed = false;
  const old = s.ev.length;
  s.ev = s.ev.filter((e) => e.at > now - 8000);
  if (s.ev.length !== old) changed = true;
  if (s.phase === 'play' && now >= s.endAt + 800) {
    endHole(s, now);
    changed = true;
  } else if (s.phase === 'card' && now >= s.cardUntil) {
    if (s.hi >= s.holes.length - 1) s.done = true;
    else {
      s.hi++;
      s.phase = 'play';
      s.startAt = now + COUNTDOWN + 300;
      s.endAt = s.startAt + limitFor(s.mode);
      s.ev = [];
      resetBalls(s);
    }
    changed = true;
  }
  return changed;
}

export const totalOf = (s: S, id: string) => (s.scores[id] ?? []).reduce((a, b) => a + (b ?? 0), 0);

export function ranking(s: S): string[][] | null {
  if (!s.done) return null;
  return rankBy(
    s.players,
    (p) => p,
    (a, b) => totalOf(s, a) - totalOf(s, b),
  );
}

/** パーとの差の呼び名 */
export function scoreName(n: number, par: number): string {
  if (n === 1) return 'ホールインワン!!';
  const d = n - par;
  if (d <= -3) return 'アルバトロス!!';
  if (d === -2) return 'イーグル!!';
  if (d === -1) return 'バーディー!';
  if (d === 0) return 'パー!';
  if (d === 1) return 'ボギー';
  if (d === 2) return 'ダブルボギー';
  if (d === 3) return 'トリプルボギー';
  return `+${d}`;
}
