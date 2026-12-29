import { rankBy } from '../../lib/rng';
import type { GameMode } from '../../types';
import { COUNTDOWN } from '../types';
import { L } from './track';

/** 他の人に見せる自分のカートの様子 */
export interface Car {
  x: number;
  y: number;
  /** 向き(rad) */
  h: number;
  /** 速さ */
  v: number;
  /** 進んだ距離(周回込み) */
  p: number;
  /** 1:バリア 2:ダッシュ中 4:スピン中 */
  f: number;
}

/** 攻撃イベント。at に to の端末が適用する。
 * k なし: 投げどんぐり(to が null ならだれにも当たらない) / k=1: 体当たりでスリップ / k=2: ダッシュ中の体当たり(強くスリップ) */
export interface Hit {
  i: number;
  fr: string;
  to: string | null;
  at: number;
  k?: 1 | 2;
}

/** 置いたはちみつ */
export interface Trap {
  i: number;
  x: number;
  y: number;
  by: string;
  at: number;
}

export interface S {
  players: string[];
  laps: number;
  startAt: number;
  /** 制限時間の終わり */
  endAt: number;
  /** 1人目がゴールした時刻 */
  firstFin: number | null;
  cars: Record<string, Car>;
  /** ゴールタイム(スタートからの ms) */
  fin: Record<string, number>;
  hits: Hit[];
  traps: Trap[];
  seq: number;
  /** 体当たりのクールダウン用(「ぶつけた人>相手」→ ホスト時刻) */
  bumpT: Record<string, number>;
  done: boolean;
}

export type A =
  | { k: 'pos'; x: number; y: number; h: number; v: number; p: number; f: number }
  | { k: 'fin'; t: number }
  | { k: 'throw' }
  | { k: 'trap'; x: number; y: number }
  | { k: 'trapHit'; i: number }
  | { k: 'bump'; to: string; hard: boolean };

/** 1人目のゴールから、この時間で打ち切り */
export const FIN_GRACE = 12000;
/** 終了後に最後の位置を受け取る猶予 */
const END_GRACE = 900;
/** どんぐりが飛んでいく時間 */
export const THROW_MS = 650;
const BUMP_CD_HOST = 2000;

export const lapsFor = (mode: GameMode) => (mode === 'party' ? 2 : 3);
export const limitFor = (mode: GameMode) => (mode === 'party' ? 70000 : 130000);

/** 実際に終わる時刻(制限時間か、1人目のゴール + 猶予の早いほう) */
export function deadline(s: S): number {
  return s.firstFin === null ? s.endAt : Math.min(s.endAt, s.firstFin + FIN_GRACE);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function init(players: string[], mode: GameMode, now: number): S {
  const startAt = now + COUNTDOWN + 600;
  return {
    players,
    laps: lapsFor(mode),
    startAt,
    endAt: startAt + limitFor(mode),
    firstFin: null,
    cars: {},
    fin: {},
    hits: [],
    traps: [],
    seq: 0,
    bumpT: {},
    done: false,
  };
}

export function action(s: S, a: A, from: string, now: number): boolean {
  if (s.done || !s.players.includes(from)) return false;
  switch (a.k) {
    case 'pos': {
      const max = s.laps * L + 400;
      if (![a.x, a.y, a.h, a.v, a.p].every(Number.isFinite)) return false;
      s.cars[from] = { x: r1(a.x), y: r1(a.y), h: Math.round(a.h * 1000) / 1000, v: r1(a.v), p: r1(Math.max(-200, Math.min(max, a.p))), f: a.f | 0 };
      return true;
    }
    case 'fin': {
      if (from in s.fin || now < s.startAt) return false;
      const t = Math.max(s.startAt, Math.min(now, Number(a.t) || now));
      s.fin[from] = Math.round(t - s.startAt);
      if (s.firstFin === null) s.firstFin = t;
      if (s.players.every((p) => p in s.fin)) s.done = true;
      return true;
    }
    case 'throw': {
      const me = s.cars[from];
      let to: string | null = null;
      if (me) {
        // すぐ前を走っている人(ゴールした人は除く)
        let bestP = Infinity;
        for (const id of s.players) {
          const c = s.cars[id];
          if (id === from || !c || id in s.fin) continue;
          if (c.p > me.p && c.p < bestP) {
            bestP = c.p;
            to = id;
          }
        }
      }
      s.hits.push({ i: ++s.seq, fr: from, to, at: now + THROW_MS });
      return true;
    }
    case 'trap': {
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) return false;
      s.traps.push({ i: ++s.seq, x: r1(a.x), y: r1(a.y), by: from, at: now });
      if (s.traps.length > 10) s.traps.shift();
      return true;
    }
    case 'bump': {
      if (a.to === from || !s.players.includes(a.to) || a.to in s.fin) return false;
      // 同じ相手には数秒あける。お互いに「ぶつけた」と言ってきたら先に届いたほうだけ
      if (now - (s.bumpT[`${from}>${a.to}`] ?? -1e9) < BUMP_CD_HOST) return false;
      if (now - (s.bumpT[`${a.to}>${from}`] ?? -1e9) < 1500) return false;
      s.bumpT[`${from}>${a.to}`] = now;
      s.hits.push({ i: ++s.seq, fr: from, to: a.to, at: now, k: a.hard ? 2 : 1 });
      return true;
    }
    case 'trapHit': {
      const n = s.traps.length;
      s.traps = s.traps.filter((t) => t.i !== a.i);
      return s.traps.length !== n;
    }
  }
  return false;
}

export function tick(s: S, now: number): boolean {
  if (s.done) return false;
  let changed = false;
  const old = s.hits.length;
  s.hits = s.hits.filter((h) => h.at > now - 4000);
  if (s.hits.length !== old) changed = true;
  if (now > deadline(s) + END_GRACE) {
    s.done = true;
    changed = true;
  }
  return changed;
}

export function ranking(s: S): string[][] | null {
  if (!s.done) return null;
  return rankBy(
    s.players,
    (p) => p,
    (a, b) => {
      const fa = s.fin[a];
      const fb = s.fin[b];
      if (fa !== undefined && fb !== undefined) return fa - fb;
      if (fa !== undefined) return -1;
      if (fb !== undefined) return 1;
      return Math.round(s.cars[b]?.p ?? -999) - Math.round(s.cars[a]?.p ?? -999);
    },
  );
}
