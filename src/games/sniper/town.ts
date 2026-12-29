/**
 * かくれんぼスナイパーの街「ぽかぽか町」。
 * 円い広場を10面の建物がぐるりと囲む。建物の壁は広場の内側を向いているので、
 * 広場の中から見ると壁同士が重なって見えることはない(描く順番を気にしなくてよい)。
 * 座標: x 右、z 上(地図で見たとき)、y 高さ(m)。
 */

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export const N_WALL = 10;
/** 広場の中心から壁までの距離 */
export const R = 28;
export const HALF = R * Math.tan(Math.PI / N_WALL);
/** 顔の半径(当たり判定は少し大きめ) */
export const HEAD_R = 0.7;
export const HIT_R = 1.0;

export function wallBasis(k: number) {
  const a = (k * 2 * Math.PI) / N_WALL;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { a, cx: R * c, cz: R * s, tx: -s, tz: c, nx: -c, nz: -s };
}

/** 壁 k の上の点。u は壁にそった位置、inset は広場の方へ出す量(負なら壁の奥=屋根の上) */
export function wallPt(k: number, u: number, y: number, inset = 0): V3 {
  const b = wallBasis(k);
  return { x: b.cx + b.tx * u + b.nx * inset, y, z: b.cz + b.tz * u + b.nz * inset };
}

export interface Building {
  k: number;
  u0: number;
  u1: number;
  h: number;
  color: string;
  roof: 'flat' | 'gable';
}

const H = HALF;
const B = (k: number, u0: number, u1: number, h: number, color: string, roof: 'flat' | 'gable'): Building => ({ k, u0, u1, h, color, roof });

export const BUILDINGS: Building[] = [
  B(0, -H, -0.6, 12, '#f6b8a0', 'gable'),
  B(0, -0.6, H, 9, '#ffe3a3', 'flat'),
  B(1, -H, 1.5, 8, '#b9e0c8', 'flat'),
  B(1, 1.5, H, 10, '#cfc3f0', 'flat'),
  B(2, -H, 2, 11, '#a9d4f0', 'flat'),
  B(2, 2, H, 7, '#ffd0dc', 'gable'),
  B(3, -H, -1.3, 9, '#f2c89a', 'flat'),
  B(3, 1.3, H, 10, '#c7e8a8', 'gable'),
  B(4, -H, -1, 8, '#ffc2a8', 'gable'),
  B(4, -1, H, 16, '#e3d9c6', 'flat'),
  B(5, -H, 1, 10, '#ffe9b8', 'flat'),
  B(5, 1, H, 8, '#b8d8f8', 'gable'),
  B(6, -H, 0.5, 9, '#f8c0c8', 'flat'),
  B(6, 0.5, H, 11, '#d8efb0', 'gable'),
  B(7, -H, -2, 9, '#c8d8f0', 'gable'),
  B(7, -2, H, 12, '#f5d29a', 'flat'),
  B(8, -H, 0, 10, '#e8c8f0', 'flat'),
  B(8, 0, H, 13, '#b0e0d8', 'flat'),
  B(9, -H, 1, 7, '#ffd8b0', 'gable'),
  B(9, 1, H, 9, '#c0c8e8', 'flat'),
];

/** 路地(壁3のまんなか) */
export const ALLEY = { k: 3, u0: -1.3, u1: 1.3, h: 9 };

export interface Win {
  u: number;
  y0: number;
  floor: number;
  col: number;
}

/** 建物の窓(2階より上)。1階はお店の入口 */
export function windowsOf(b: Building): Win[] {
  const out: Win[] = [];
  for (let f = 0; ; f++) {
    const y0 = 3.6 + 3 * f;
    if (y0 + 1.6 > b.h - 0.9) break;
    for (let c = 0; ; c++) {
      const u = b.u0 + 1.6 + c * 2.6;
      if (u + 0.65 > b.u1 - 0.9) break;
      out.push({ u, y0, floor: f, col: c });
    }
  }
  return out;
}

function winSpot(bi: number, floor: number, col: number): V3 {
  const b = BUILDINGS[bi];
  const w = windowsOf(b).find((x) => x.floor === floor && x.col === col) ?? windowsOf(b)[0];
  return wallPt(b.k, w.u, w.y0 + 0.8, 0.25);
}

/** 屋根の上の小物(えんとつ・タンク・看板) */
export interface Prop {
  kind: 'chimney' | 'tank' | 'sign';
  k: number;
  u: number;
  y0: number;
  w: number;
  h: number;
  inset: number;
  color: string;
}

export const PROPS: Prop[] = [
  { kind: 'chimney', k: 2, u: -4, y0: 11, w: 1.4, h: 2.4, inset: -1.5, color: '#c0674a' },
  { kind: 'chimney', k: 0, u: -6.5, y0: 12, w: 1.1, h: 2.2, inset: -1.2, color: '#a86b5a' },
  { kind: 'sign', k: 5, u: -3.2, y0: 3.6, w: 2.8, h: 1.8, inset: 1.0, color: '#ff7a59' },
  { kind: 'tank', k: 7, u: 2, y0: 12, w: 2.6, h: 2.8, inset: -2, color: '#7fb8d8' },
  { kind: 'chimney', k: 9, u: 5, y0: 9, w: 1.3, h: 2.2, inset: -1.0, color: '#b5654c' },
  { kind: 'sign', k: 8, u: -4, y0: 4, w: 2.4, h: 1.5, inset: 0.9, color: '#5bb5f0' },
];

/** 広場の置き物(いつもこちらを向いた絵で描く) */
export interface Thing {
  kind: 'tree' | 'kiosk' | 'booth' | 'fountain' | 'lamp' | 'bench';
  x: number;
  z: number;
}

const polar = (ang: number, r: number) => ({ x: r * Math.cos(ang), z: r * Math.sin(ang) });

export const THINGS: Thing[] = [
  { kind: 'fountain', x: 0, z: 0 },
  { kind: 'tree', ...polar(0.55, 14) },
  { kind: 'tree', ...polar(3.7, 15) },
  { kind: 'tree', ...polar(1.45, 19) },
  { kind: 'tree', ...polar(4.6, 19) },
  { kind: 'kiosk', ...polar(2.25, 13) },
  { kind: 'booth', ...polar(5.35, 13) },
  { kind: 'lamp', ...polar(1.0, 9) },
  { kind: 'lamp', ...polar(2.9, 9) },
  { kind: 'lamp', ...polar(4.2, 9) },
  { kind: 'lamp', ...polar(5.9, 9) },
  { kind: 'bench', ...polar(3.25, 8) },
  { kind: 'bench', ...polar(0.1, 8) },
];

export interface Spot {
  name: string;
  /** 顔の中心 */
  pos: V3;
  /** 壁の隠れ場所なら壁番号、広場なら null */
  wall: number | null;
}

const T = (i: number) => THINGS[i];

export const SPOTS: Spot[] = [
  { name: 'ピンクの家の窓', pos: winSpot(0, 1, 1), wall: 0 },
  { name: 'むらさきビルの屋上', pos: wallPt(1, 5.3, 10.5, 0.5), wall: 1 },
  { name: 'えんとつのかげ', pos: wallPt(2, -2.9, 11.9, -1.4), wall: 2 },
  { name: 'うら路地', pos: wallPt(3, 0, 1.5, 0.3), wall: 3 },
  { name: 'のっぽビルの窓', pos: winSpot(9, 3, 2), wall: 4 },
  { name: 'かんばんのうら', pos: wallPt(5, -1.4, 4.7, 1.15), wall: 5 },
  { name: 'ピンクのお店の窓', pos: winSpot(12, 0, 1), wall: 6 },
  { name: '水タンクのかげ', pos: wallPt(7, 3.7, 13.2, -1.9), wall: 7 },
  { name: 'みどりビルの窓', pos: winSpot(17, 2, 1), wall: 8 },
  { name: 'あおい家のえんとつ', pos: wallPt(9, 6.3, 10.1, -1.0), wall: 9 },
  { name: '大きな木の上', pos: { x: T(1).x, y: 3.7, z: T(1).z }, wall: null },
  { name: 'もりもりの木', pos: { x: T(2).x, y: 3.7, z: T(2).z }, wall: null },
  { name: 'やたいの屋根', pos: { x: T(5).x, y: 3.0, z: T(5).z }, wall: null },
  { name: 'でんわボックス', pos: { x: T(6).x, y: 3.0, z: T(6).z }, wall: null },
];

/** 自分がその隠れ場所にいるとき、真正面(広場の中心)の向き */
export function homeYaw(i: number): number {
  const p = SPOTS[i].pos;
  return Math.atan2(-p.z, -p.x);
}

export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** 壁の隠れ場所では見回せる角度に限りがある */
export const YAW_LIMIT = 1.45;
export const PITCH_MIN = -0.6;
export const PITCH_MAX = 0.35;

export function clampView(spot: number, yaw: number, pitch: number): [number, number] {
  let y = yaw;
  if (SPOTS[spot]?.wall !== null) {
    const h = homeYaw(spot);
    const d = angDiff(yaw, h);
    y = h + Math.max(-YAW_LIMIT, Math.min(YAW_LIMIT, d));
  }
  return [y, Math.max(PITCH_MIN, Math.min(PITCH_MAX, pitch))];
}

/** 狙った向き(yaw, pitch)から見た点 p のずれ(m)と奥行き */
export function aimError(from: V3, yaw: number, pitch: number, p: V3): { err: number; depth: number } {
  const dx = p.x - from.x;
  const dz = p.z - from.z;
  const zc = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  const xc = dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const ey = p.y - from.y - zc * Math.tan(pitch);
  return { err: Math.hypot(xc, ey), depth: zc };
}

/** 弾が当たる場所(壁か地面)。空に飛んでいったら null */
export function rayHit(from: V3, yaw: number, pitch: number): V3 | null {
  const fx = Math.cos(yaw);
  const fz = Math.sin(yaw);
  const slope = Math.tan(pitch);
  let best = Infinity;
  // 壁(建物の高さまで)
  for (let k = 0; k < N_WALL; k++) {
    const b = wallBasis(k);
    // 壁の面: (p - c)·n = 0
    const denom = fx * b.nx + fz * b.nz;
    if (denom >= -1e-6) continue; // 外向きに進むときだけ当たる
    const t = ((b.cx - from.x) * b.nx + (b.cz - from.z) * b.nz) / denom;
    if (t <= 0.3 || t >= best) continue;
    const x = from.x + fx * t;
    const z = from.z + fz * t;
    const u = (x - b.cx) * b.tx + (z - b.cz) * b.tz;
    if (Math.abs(u) > HALF + 0.01) continue;
    const y = from.y + slope * t;
    if (y < 0) continue;
    const bd = BUILDINGS.find((q) => q.k === k && u >= q.u0 && u <= q.u1);
    const top = bd ? bd.h + (bd.roof === 'gable' ? 2.4 * (1 - Math.abs((u - (bd.u0 + bd.u1) / 2) / ((bd.u1 - bd.u0) / 2))) : 0) : ALLEY.h;
    if (y > top) continue;
    best = t;
  }
  // 地面
  if (slope < 0) {
    const t = -from.y / slope;
    if (t > 0.3 && t < best) best = t;
  }
  if (!Number.isFinite(best)) return null;
  return { x: from.x + fx * best, y: Math.max(0.05, from.y + slope * best), z: from.z + fz * best };
}
