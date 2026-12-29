import { mulberry32 } from '../../lib/rng';

/**
 * コース(すべてオリジナル)。単位はヤード。ティーはだいたい (0,0)、ピンは -y の方向。
 * 地面の種類は形(線分の太さ・楕円)の組み合わせで決める。
 */

export type Surf = 'tee' | 'fair' | 'rough' | 'bunker' | 'water' | 'green' | 'ob';

export interface Ell {
  x: number;
  y: number;
  rx: number;
  ry: number;
  /** 回転(rad) */
  a?: number;
}

export interface Hole {
  name: string;
  par: number;
  tee: { x: number; y: number };
  pin: { x: number; y: number };
  /** フェアウェイの中心線と半分の幅 */
  fair: { pts: [number, number][]; hw: number };
  /** これより中心線から離れると OB */
  corridor: number;
  green: Ell;
  /** グリーンの傾斜(下りの向きへの加速度 ヤード/秒²) */
  slope: { x: number; y: number };
  bunkers: Ell[];
  water: Ell[];
  /** 追加の OB(林) */
  obs: Ell[];
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

export const HOLES: Hole[] = [
  {
    name: 'こもれび池のショートホール',
    par: 3,
    tee: { x: 0, y: 0 },
    pin: { x: 3, y: -146 },
    fair: { pts: [[0, -6], [-2, -70], [2, -128]], hw: 15 },
    corridor: 46,
    green: { x: 2, y: -145, rx: 15, ry: 12, a: 0.2 },
    slope: { x: -0.9, y: 0.5 },
    bunkers: [
      { x: -16, y: -141, rx: 6, ry: 4.5, a: 0.5 },
      { x: 17, y: -155, rx: 7, ry: 4, a: -0.4 },
      { x: 10, y: -126, rx: 5, ry: 3 },
    ],
    water: [{ x: -16, y: -98, rx: 17, ry: 11, a: 0.3 }],
    obs: [],
    bounds: { x0: -60, y0: -190, x1: 60, y1: 20 },
  },
  {
    name: 'くねくね小道のミドルホール',
    par: 4,
    tee: { x: 0, y: 0 },
    pin: { x: 128, y: -246 },
    fair: { pts: [[0, -8], [-2, -120], [4, -205], [40, -238], [100, -248], [112, -248]], hw: 18 },
    corridor: 44,
    green: { x: 126, y: -247, rx: 14, ry: 13 },
    slope: { x: 0.4, y: 1.0 },
    bunkers: [
      { x: -22, y: -222, rx: 9, ry: 6, a: 0.6 },
      { x: 114, y: -266, rx: 8, ry: 4, a: 0.2 },
      { x: 142, y: -236, rx: 4, ry: 7 },
      { x: 26, y: -175, rx: 5, ry: 4 },
    ],
    water: [],
    obs: [{ x: 75, y: -140, rx: 52, ry: 70, a: 0.15 }],
    bounds: { x0: -70, y0: -300, x1: 185, y1: 20 },
  },
  {
    name: 'いけごえのミドルホール',
    par: 4,
    tee: { x: 0, y: 0 },
    pin: { x: 14, y: -268 },
    fair: { pts: [[0, -8], [-6, -90], [-10, -160], [-6, -212], [8, -252]], hw: 17 },
    corridor: 48,
    green: { x: 12, y: -266, rx: 14, ry: 12, a: -0.3 },
    slope: { x: 1.0, y: -0.4 },
    bunkers: [
      { x: 26, y: -150, rx: 7, ry: 5, a: -0.3 },
      { x: -6, y: -278, rx: 8, ry: 4, a: 0.5 },
      { x: 30, y: -258, rx: 4, ry: 6 },
    ],
    water: [
      { x: -6, y: -186, rx: 52, ry: 14, a: 0.05 },
      { x: 34, y: -200, rx: 16, ry: 10 },
    ],
    obs: [],
    bounds: { x0: -75, y0: -315, x1: 80, y1: 20 },
  },
];

export const capOf = (h: Hole) => h.par + 4;

/* ---------- 形の判定 ---------- */

function inEll(e: Ell, x: number, y: number, grow = 0): boolean {
  let dx = x - e.x;
  let dy = y - e.y;
  if (e.a) {
    const c = Math.cos(-e.a);
    const s = Math.sin(-e.a);
    const tx = dx * c - dy * s;
    dy = dx * s + dy * c;
    dx = tx;
  }
  const rx = e.rx + grow;
  const ry = e.ry + grow;
  return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1;
}

/** 折れ線までの距離 */
export function distToLine(pts: [number, number][], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const vx = bx - ax;
    const vy = by - ay;
    const l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2));
    const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
    if (d < best) best = d;
  }
  return best;
}

export function surfAt(h: Hole, x: number, y: number): Surf {
  const b = h.bounds;
  if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return 'ob';
  const d = distToLine(h.fair.pts, x, y);
  const dTee = Math.hypot(x - h.tee.x, y - h.tee.y);
  const dPin = Math.hypot(x - h.pin.x, y - h.pin.y);
  if (d > h.corridor && dTee > 30 && dPin > 34) return 'ob';
  for (const o of h.obs) if (inEll(o, x, y)) return 'ob';
  for (const w of h.water) if (inEll(w, x, y)) return 'water';
  if (inEll(h.green, x, y)) return 'green';
  for (const bk of h.bunkers) if (inEll(bk, x, y)) return 'bunker';
  if (Math.abs(x - h.tee.x) < 5 && y - h.tee.y < 4 && y - h.tee.y > -6) return 'tee';
  if (d < h.fair.hw || inEll(h.green, x, y, 3)) return 'fair';
  return 'rough';
}

/** グリーンのまわり(カラー)も含めてグリーンの近くか */
export const nearGreen = (h: Hole, x: number, y: number) => inEll(h.green, x, y, 3);

/* ---------- 飾り(木) ---------- */

export interface Deco {
  x: number;
  y: number;
  s: number;
  kind: number;
}

const decoCache = new Map<number, Deco[]>();

export function decosOf(hi: number): Deco[] {
  const c = decoCache.get(hi);
  if (c) return c;
  const h = HOLES[hi];
  const rnd = mulberry32(100 + hi * 17);
  const out: Deco[] = [];
  const b = h.bounds;
  const m = 40;
  let tries = 0;
  while (out.length < 150 && tries < 6000) {
    tries++;
    const x = b.x0 - m + rnd() * (b.x1 - b.x0 + 2 * m);
    const y = b.y0 - m + rnd() * (b.y1 - b.y0 + 2 * m);
    const sf = surfAt(h, x, y);
    if (sf !== 'ob') continue;
    // 打つ場所のすぐそばには置かない
    if (Math.hypot(x - h.tee.x, y - h.tee.y) < 22) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 9)) continue;
    out.push({ x, y, s: 0.8 + rnd() * 0.6, kind: rnd() < 0.55 ? 0 : 1 });
  }
  decoCache.set(hi, out);
  return out;
}
