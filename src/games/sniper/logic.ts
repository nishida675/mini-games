import { rankBy, shuffle } from '../../lib/rng';
import type { GameMode } from '../../types';
import { COUNTDOWN } from '../types';
import { HIT_R, SPOTS, aimError, rayHit, type V3 } from './town';

/** hide: かくれる / peek: のぞく / scope: スコープ中 / move: いどう中 / dizzy: ヒットされてピヨピヨ */
export type Mode = 'hide' | 'peek' | 'scope' | 'move' | 'dizzy';

export interface P {
  spot: number;
  m: Mode;
  /** move / dizzy の終わる時刻 */
  until: number;
  /** いどう先 */
  to: number;
  /** 今の「見えている」時間の始まり(隠れていれば null) */
  vf: number | null;
  /** 1つ前の「見えている」時間 */
  lvf: number | null;
  vt: number;
  hits: number;
  hitBy: number;
  shotAt: number;
  /** この時刻から いどう できる */
  moveOk: number;
}

export interface Shot {
  i: number;
  by: string;
  at: number;
  hit: string | null;
  /** 弾の行き先 */
  e: [number, number, number];
  /** 壁や地面にペイントがついた */
  sp: boolean;
}

export interface Splat {
  i: number;
  x: number;
  y: number;
  z: number;
  /** 撃った人の番号(色) */
  c: number;
}

export interface S {
  players: string[];
  startAt: number;
  endAt: number;
  /** このヒット数で終わり(パーティー版は null) */
  goal: number | null;
  ps: Record<string, P>;
  shots: Shot[];
  splats: Splat[];
  seq: number;
  done: boolean;
}

export type A = { k: 'mode'; m: 'hide' | 'peek' | 'scope'; t: number } | { k: 'move'; to: number; t: number } | { k: 'shot'; t: number; yaw: number; pitch: number };

/** 隠れた直後もこの時間だけ当たり判定を残す(通信の遅れのぶん) */
export const GRACE = 150;
export const SHOT_CD = 1000;
export const MOVE_MS = 1800;
export const DIZZY_MS = 2600;
export const MOVE_CD = 5000;
export const limitFor = (mode: GameMode) => (mode === 'party' ? 70000 : 150000);

const r2 = (n: number) => Math.round(n * 100) / 100;

export function init(players: string[], mode: GameMode, now: number): S {
  const startAt = now + COUNTDOWN + 400;
  const spots = shuffle(SPOTS.map((_, i) => i));
  const ps: Record<string, P> = {};
  players.forEach((id, i) => {
    ps[id] = { spot: spots[i], m: 'peek', until: 0, to: -1, vf: startAt, lvf: null, vt: 0, hits: 0, hitBy: 0, shotAt: 0, moveOk: startAt + 3000 };
  });
  return { players, startAt, endAt: startAt + limitFor(mode), goal: mode === 'party' ? null : 5, ps, shots: [], splats: [], seq: 0, done: false };
}

function taken(s: S): Set<number> {
  const t = new Set<number>();
  for (const id of s.players) {
    const p = s.ps[id];
    t.add(p.spot);
    if (p.m === 'move') t.add(p.to);
  }
  return t;
}

function hideNow(p: P, t: number) {
  if (p.vf !== null) {
    p.lvf = p.vf;
    p.vt = t;
    p.vf = null;
  }
}

/** 時刻 t にその人が見えていたか(隠れた直後は GRACE だけ残す) */
export function visibleAt(p: P, t: number): boolean {
  if (p.m === 'dizzy' || p.m === 'move') return false;
  if (p.vf !== null && t >= p.vf - 30) return true;
  return p.lvf !== null && t >= p.lvf - 30 && t <= p.vt + GRACE;
}

export function action(s: S, a: A, from: string, now: number): boolean {
  const p = s.ps[from];
  if (s.done || !p || now < s.startAt) return false;
  const t = Math.max(now - 600, Math.min(now, Number(a.t) || now));
  switch (a.k) {
    case 'mode': {
      if (p.m === 'move' || p.m === 'dizzy') return false;
      if (a.m !== 'hide' && a.m !== 'peek' && a.m !== 'scope') return false;
      if (a.m === p.m) return false;
      if (a.m === 'hide') hideNow(p, t);
      else if (p.vf === null) p.vf = t;
      p.m = a.m;
      return true;
    }
    case 'move': {
      if (p.m === 'move' || p.m === 'dizzy' || now < p.moveOk) return false;
      const used = taken(s);
      let to = a.to | 0;
      if (to < 0 || to >= SPOTS.length || to === p.spot) return false;
      if (used.has(to)) {
        // だれかがいたら、空いている場所にこっそり変える(だれがいるかは教えない)
        const free = SPOTS.map((_, i) => i).filter((i) => !used.has(i));
        if (!free.length) return false;
        to = free[Math.floor(Math.random() * free.length)];
      }
      hideNow(p, t);
      p.m = 'move';
      p.to = to;
      p.until = now + MOVE_MS;
      return true;
    }
    case 'shot': {
      if (p.m !== 'peek' && p.m !== 'scope') return false;
      if (now - p.shotAt < SHOT_CD - 150) return false;
      if (![a.yaw, a.pitch].every(Number.isFinite)) return false;
      p.shotAt = now;
      const from0 = SPOTS[p.spot].pos;
      let hit: string | null = null;
      let bestD = Infinity;
      for (const id of s.players) {
        if (id === from) continue;
        const q = s.ps[id];
        if (!visibleAt(q, t)) continue;
        const { err, depth } = aimError(from0, a.yaw, a.pitch, SPOTS[q.spot].pos);
        if (depth > 0.5 && err < HIT_R && depth < bestD) {
          bestD = depth;
          hit = id;
        }
      }
      let e: V3;
      let sp = false;
      if (hit) {
        const q = s.ps[hit];
        e = SPOTS[q.spot].pos;
        hideNow(q, now);
        q.lvf = null;
        q.m = 'dizzy';
        q.until = now + DIZZY_MS;
        q.hitBy++;
        p.hits++;
        if (s.goal !== null && p.hits >= s.goal) s.endAt = Math.min(s.endAt, now + DIZZY_MS);
      } else {
        const w = rayHit(from0, a.yaw, a.pitch);
        if (w) {
          e = w;
          sp = true;
          s.splats.push({ i: ++s.seq, x: r2(w.x), y: r2(w.y), z: r2(w.z), c: s.players.indexOf(from) });
          if (s.splats.length > 24) s.splats.shift();
        } else {
          const d = 70;
          e = { x: from0.x + Math.cos(a.yaw) * d, y: from0.y + Math.tan(a.pitch) * d, z: from0.z + Math.sin(a.yaw) * d };
        }
      }
      s.shots.push({ i: ++s.seq, by: from, at: now, hit, e: [r2(e.x), r2(e.y), r2(e.z)], sp });
      if (s.shots.length > 12) s.shots.shift();
      return true;
    }
  }
  return false;
}

export function tick(s: S, now: number): boolean {
  if (s.done) return false;
  let changed = false;
  const n = s.shots.length;
  s.shots = s.shots.filter((x) => x.at > now - 3000);
  if (s.shots.length !== n) changed = true;
  for (const id of s.players) {
    const p = s.ps[id];
    if (p.m === 'move' && now >= p.until) {
      p.spot = p.to;
      p.to = -1;
      p.m = 'hide';
      p.moveOk = now + MOVE_CD;
      changed = true;
    } else if (p.m === 'dizzy' && now >= p.until) {
      // ピヨピヨが終わったら、別の空いている隠れ場所へ自動でいどう
      const used = taken(s);
      const free = SPOTS.map((_, i) => i).filter((i) => !used.has(i));
      if (free.length) p.spot = free[Math.floor(Math.random() * free.length)];
      p.m = 'hide';
      p.moveOk = now + 2000;
      changed = true;
    }
  }
  if (now >= s.endAt) {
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
    (a, b) => s.ps[b].hits - s.ps[a].hits || s.ps[a].hitBy - s.ps[b].hitBy,
  );
}
