/** PK戦: 型・定数・座標計算(ホストと各端末の両方で使う) */

export type Zone = 'LH' | 'LL' | 'C' | 'RH' | 'RL';
export type Outcome = 'goal' | 'save' | 'miss' | 'post';

export interface Kick {
  kicker: string;
  keeper: string;
  /** 助走を始めた時刻(=スワイプした時刻)。まだなら null */
  kickAt: number | null;
  contactAt: number;
  arriveAt: number;
  /** ねらい(ゴール座標: x=-1..1 が枠内(キッカーから見て左が負), y=0..1 が枠内) */
  aim: { x: number; y: number };
  /** 実際に飛んだ先(ブレ込み) */
  shot: { x: number; y: number };
  power: number;
  feintAt: number | null;
  dive: { zone: Zone; at: number } | null;
  auto: boolean;
  outcome: Outcome | null;
  judgedAt: number;
}

export const RUNUP = 1100;
export const FEINT = 700;

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** 画面上のゴールとボールの位置(SVG viewBox 0 0 100 140) */
export interface GoalGeom {
  /** ゴール中央の x */
  gx: number;
  /** ゴールの半分の幅 */
  ghw: number;
  gtop: number;
  gbot: number;
  /** ボール(ペナルティスポット) */
  sx: number;
  sy: number;
}

/** 観戦者用(キッカーの斜め後ろの俯瞰) */
export const SIDE_G: GoalGeom = { gx: 50, ghw: 35, gtop: 22, gbot: 46, sx: 50, sy: 112 };
/** キッカー視点(ボールの真後ろ) */
export const KICK_G: GoalGeom = { gx: 50, ghw: 40, gtop: 34, gbot: 62, sx: 50, sy: 114 };

export const goalPtG = (g: GoalGeom, x: number, y: number) => ({ x: g.gx + x * g.ghw, y: g.gbot - y * (g.gbot - g.gtop) });


/** ゾーンごとのキーパーの手の届く中心(メートル換算: 幅7.32m 高さ2.44m) */
export const ZONE_M: Record<Zone, { x: number; y: number }> = {
  LH: { x: -2.3, y: 1.65 },
  LL: { x: -2.4, y: 0.45 },
  C: { x: 0, y: 1.3 },
  RH: { x: 2.3, y: 1.65 },
  RL: { x: 2.4, y: 0.45 },
};
/** ゾーンの中心(ゴール座標) */
export const zoneGoal = (z: Zone) => ({ x: ZONE_M[z].x / 3.66, y: ZONE_M[z].y / 2.44 });

/** スワイプ(viewBox 座標の移動量)→ ねらい(ゴール座標)。上向きでなければ null */
export function aimFromSwipe(g: GoalGeom, dx: number, dy: number): { x: number; y: number } | null {
  if (dy > -4 || Math.hypot(dx, dy) < 8) return null;
  const h = g.gbot - g.gtop;
  const qy = g.sy + dy;
  const gy = qy > g.gbot ? 0.1 : (g.gbot - qy) / h;
  const ty = g.gbot - gy * h;
  const x = g.sx + dx * ((g.sy - ty) / -dy);
  return { x: clamp((x - g.gx) / g.ghw, -1.8, 1.8), y: clamp(gy, 0.05, 1.5) };
}

/** スワイプの向き → 画面上の方向(L=画面の左) */
export function zoneFromSwipe(dx: number, dy: number): Zone {
  if (Math.hypot(dx, dy) < 5 || Math.abs(dx) < Math.abs(dy) * 0.45) return 'C';
  const side = dx < 0 ? 'L' : 'R';
  const high = -dy > Math.abs(dx) * 0.3;
  return `${side}${high ? 'H' : 'L'}` as Zone;
}

/** 左右を入れかえる(キーパー視点の画面の向き ⇔ ゴール座標) */
export const mirrorZone = (z: Zone): Zone => (z === 'C' ? 'C' : (((z[0] === 'L' ? 'R' : 'L') + z[1]) as Zone));

export const ZONE_ARROW: Record<Zone, string> = { LH: '↖', LL: '↙', C: '↑', RH: '↗', RL: '↘' };
