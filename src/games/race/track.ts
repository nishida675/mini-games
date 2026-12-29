import { mulberry32 } from '../../lib/rng';

/**
 * コース「こもれびサーキット」(オリジナル)。
 * 制御点を Catmull-Rom でなめらかにつないだ周回コース。座標の単位は「m っぽい何か」で、y は下向き。
 */

/** 路面の半分の幅 */
export const HW = 38;
/** 縁石の幅 */
export const CURB = 6;
/** 縁石の外の砂地(ここまで走れるが遅い) */
export const SAND = 36;
/** これより外には出られない(柵) */
export const WALL = HW + CURB + SAND;

const RAW: [number, number][] = [
  [150, 760],
  [150, 420],
  [190, 220],
  [330, 110],
  [500, 140],
  [570, 290],
  [540, 450],
  [620, 560],
  [790, 540],
  [870, 380],
  [920, 200],
  [1080, 130],
  [1230, 220],
  [1250, 420],
  [1130, 560],
  [1180, 720],
  [1120, 900],
  [920, 960],
  [720, 880],
  [540, 960],
  [330, 1000],
  [190, 930],
];
const SCALE = 1.45;

function buildCenterline() {
  const P = RAW.map(([x, y]) => [x * SCALE, y * SCALE]);
  const n = P.length;
  const dense: [number, number][] = [];
  const SUB = 24;
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n];
    const p1 = P[i];
    const p2 = P[(i + 1) % n];
    const p3 = P[(i + 2) % n];
    for (let j = 0; j < SUB; j++) {
      const t = j / SUB;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  // 累積距離
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[dense.length];
  // 等間隔に取り直す
  const N = 640;
  const xs = new Float32Array(N);
  const ys = new Float32Array(N);
  let k = 0;
  for (let i = 0; i < N; i++) {
    const s = (i / N) * total;
    while (cum[k + 1] < s) k++;
    const a = dense[k];
    const b = dense[(k + 1) % dense.length];
    const t = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
    xs[i] = a[0] + (b[0] - a[0]) * t;
    ys[i] = a[1] + (b[1] - a[1]) * t;
  }
  const tx = new Float32Array(N);
  const ty = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N;
    const b = (i + 1) % N;
    const dx = xs[b] - xs[a];
    const dy = ys[b] - ys[a];
    const l = Math.hypot(dx, dy) || 1;
    tx[i] = dx / l;
    ty[i] = dy / l;
  }
  return { N, L: total, xs, ys, tx, ty };
}

export const TRACK = buildCenterline();
export const N = TRACK.N;
/** 1周の長さ */
export const L = TRACK.L;
const SEG = L / N;

export interface Proj {
  /** 一番近い中心線の点 */
  i: number;
  /** コースに沿った距離(0〜L) */
  s: number;
  /** 中心線からの横ずれ(右が正) */
  lat: number;
}

/** 位置をコース座標にする。hint は前回の i(わからなければ -1) */
export function project(x: number, y: number, hint = -1): Proj {
  const { xs, ys, tx, ty } = TRACK;
  let best = -1;
  let bd = Infinity;
  const scan = (from: number, to: number) => {
    for (let j = from; j <= to; j++) {
      const i = ((j % N) + N) % N;
      const dx = x - xs[i];
      const dy = y - ys[i];
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
  };
  if (hint >= 0) scan(hint - 24, hint + 24);
  if (best < 0 || bd > 120 * 120) scan(0, N - 1);
  const i = best;
  const dx = x - xs[i];
  const dy = y - ys[i];
  let s = i * SEG + dx * tx[i] + dy * ty[i];
  s = ((s % L) + L) % L;
  // 右向きの法線 = (-ty, tx)
  const lat = -dx * ty[i] + dy * tx[i];
  return { i, s, lat };
}

/** コース距離 s・横ずれ lat の位置と向き */
export function pointAt(s: number, lat = 0): { x: number; y: number; h: number } {
  const { xs, ys, tx, ty } = TRACK;
  const f = (((s % L) + L) % L) / SEG;
  const i = Math.floor(f) % N;
  const j = (i + 1) % N;
  const t = f - Math.floor(f);
  const cx = xs[i] + (xs[j] - xs[i]) * t;
  const cy = ys[i] + (ys[j] - ys[i]) * t;
  const ux = tx[i] + (tx[j] - tx[i]) * t;
  const uy = ty[i] + (ty[j] - ty[i]) * t;
  return { x: cx - uy * lat, y: cy + ux * lat, h: Math.atan2(uy, ux) };
}

/* ---------- コース上の物 ---------- */

export interface Box {
  x: number;
  y: number;
  /** 番号(取ったあとローカルで一時的に消すため) */
  n: number;
}
/** アイテムカプセル(3つ並び × 4か所) */
export const BOXES: Box[] = [];
[0.2, 0.43, 0.63, 0.86].forEach((f, k) => {
  [-24, 0, 24].forEach((lat, j) => {
    const p = pointAt(f * L, lat);
    BOXES.push({ x: p.x, y: p.y, n: k * 3 + j });
  });
});

/** コースに落ちているにんじん(取るとダッシュ)。列ごとに少しずつ横にずらして並べる */
export const CARROTS: Box[] = [];
[
  [0.05, -16, 4],
  [0.1, 16, 3],
  [0.29, 14, 4],
  [0.37, -18, 3],
  [0.51, -14, 4],
  [0.58, 0, 3],
  [0.72, 12, 4],
  [0.79, -16, 3],
  [0.93, 18, 4],
].forEach(([f, lat, cnt], k) => {
  for (let j = 0; j < cnt; j++) {
    const p = pointAt(f * L + j * 16, lat + Math.sin(j * 1.3) * 5);
    CARROTS.push({ x: p.x, y: p.y, n: 100 + k * 10 + j });
  }
});

/** 木・岩などの飾り(柵の外) */
export interface Deco {
  x: number;
  y: number;
  kind: 0 | 1 | 2;
  size: number;
}
export const DECOS: Deco[] = (() => {
  const rnd = mulberry32(20260101);
  const out: Deco[] = [];
  for (let k = 0; k < 400 && out.length < 120; k++) {
    const s = rnd() * L;
    const side = rnd() < 0.5 ? -1 : 1;
    const lat = side * (WALL + 22 + rnd() * 170);
    const p = pointAt(s, lat);
    const pr = project(p.x, p.y);
    if (Math.abs(pr.lat) < WALL + 18) continue;
    if (out.some((d) => Math.abs(d.x - p.x) < 26 && Math.abs(d.y - p.y) < 26)) continue;
    const r = rnd();
    out.push({ x: p.x, y: p.y, kind: r < 0.62 ? 0 : r < 0.85 ? 1 : 2, size: 0.8 + rnd() * 0.5 });
  }
  return out;
})();

/** 外枠(テクスチャやミニマップ用) */
export const BOUNDS = (() => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < N; i++) {
    x0 = Math.min(x0, TRACK.xs[i]);
    y0 = Math.min(y0, TRACK.ys[i]);
    x1 = Math.max(x1, TRACK.xs[i]);
    y1 = Math.max(y1, TRACK.ys[i]);
  }
  return { x0, y0, x1, y1 };
})();

/** スタート位置(グリッド)。並び順 k(0〜) */
export function gridPos(k: number): { x: number; y: number; h: number; s: number } {
  const s = -22 - k * 20;
  const lat = k % 2 === 0 ? -11 : 11;
  const p = pointAt(L + s, lat);
  return { ...p, s };
}
