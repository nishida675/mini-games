import { ALLEY, BUILDINGS, HEAD_R, N_WALL, PROPS, R, SPOTS, THINGS, type Building, type Prop, type Thing, type V3, wallBasis, wallPt, windowsOf } from './town';

/** 1人称視点の街を Canvas 2D に描く(壁は平面、広場の物や顔はいつもこちらを向いた絵) */

export interface Cam {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** 焦点距離(px)。スコープ中は大きくなる */
  f: number;
  /** 画面の中心 */
  cx: number;
  cy: number;
  /** この壁は描かない(自分がいる壁) */
  skipWall: number | null;
  /** この位置の置き物は描かない(自分がいる木など) */
  skipNear: V3 | null;
}

export interface FaceDraw {
  id: string;
  pos: V3;
  mood: 'normal' | 'dizzy';
  scope: boolean;
  color: string;
  name: string | null;
  animal: string;
}

export interface ShotDraw {
  from: V3;
  to: V3;
  /** 撃ってからの経過(ms) */
  age: number;
  color: string;
  hit: boolean;
  mine: boolean;
}

export interface SplatDraw {
  x: number;
  y: number;
  z: number;
  color: string;
  i: number;
}

export interface Scene {
  t: number;
  faces: FaceDraw[];
  shots: ShotDraw[];
  splats: SplatDraw[];
  img: (id: string, mood: 'normal' | 'sad') => HTMLImageElement | null;
}

const NEAR = 0.25;
export const FLY_MS = 260;

/* ---------- 色 ---------- */

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shade(c: string, k: number): string {
  const [r, g, b] = hex(c);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

/** 壁ごとの明るさ(日の当たり方) */
const SUN = { x: 0.6, z: 0.8 };
const LIGHT = Array.from({ length: N_WALL }, (_, k) => {
  const b = wallBasis(k);
  return (b.nx * SUN.x + b.nz * SUN.z) * 0.12;
});

const ROOF = ['#c9564a', '#7a5ca8', '#d07a3a', '#4f8f6a', '#b84f6e'];

/* ---------- 投影 ---------- */

class Proj {
  c: number;
  s: number;
  tp: number;
  constructor(public cam: Cam) {
    this.c = Math.cos(cam.yaw);
    this.s = Math.sin(cam.yaw);
    this.tp = Math.tan(cam.pitch);
  }
  /** カメラ座標 [右, 上, 奥] */
  toCam(p: V3): [number, number, number] {
    const dx = p.x - this.cam.x;
    const dz = p.z - this.cam.z;
    return [dx * this.s - dz * this.c, p.y - this.cam.y, dx * this.c + dz * this.s];
  }
  sx(xc: number, zc: number) {
    return this.cam.cx + (this.cam.f * xc) / zc;
  }
  sy(yc: number, zc: number) {
    return this.cam.cy - this.cam.f * (yc / zc - this.tp);
  }
  /** 点を画面へ。後ろなら null。[x, y, 1m あたりの px] */
  pt(p: V3): [number, number, number] | null {
    const [x, y, z] = this.toCam(p);
    if (z < NEAR * 2) return null;
    return [this.sx(x, z), this.sy(y, z), this.cam.f / z];
  }
}

/** 3D の多角形を描く(手前で切り取る) */
function poly(ctx: CanvasRenderingContext2D, P: Proj, pts: V3[], fill: string, stroke?: string, lw = 1) {
  const cs = pts.map((p) => P.toCam(p));
  const out: [number, number, number][] = [];
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i];
    const b = cs[(i + 1) % cs.length];
    const ain = a[2] >= NEAR;
    const bin = b[2] >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
    }
  }
  if (out.length < 3) return;
  ctx.beginPath();
  for (let i = 0; i < out.length; i++) {
    const [x, y, z] = out[i];
    const X = P.sx(x, z);
    const Y = P.sy(y, z);
    if (i === 0) ctx.moveTo(X, Y);
    else ctx.lineTo(X, Y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** 壁 k の上の長方形 */
function wrect(ctx: CanvasRenderingContext2D, P: Proj, k: number, u0: number, u1: number, y0: number, y1: number, inset: number, fill: string, stroke?: string) {
  poly(ctx, P, [wallPt(k, u0, y0, inset), wallPt(k, u1, y0, inset), wallPt(k, u1, y1, inset), wallPt(k, u0, y1, inset)], fill, stroke);
}

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) % 1000;
}

/* ---------- 建物 ---------- */

function drawBuilding(ctx: CanvasRenderingContext2D, P: Proj, b: Building, bi: number) {
  const k = b.k;
  const light = LIGHT[k];
  const base = shade(b.color, light);
  wrect(ctx, P, k, b.u0, b.u1, 0, b.h, 0, base, 'rgba(90,60,40,0.35)');
  if (b.roof === 'gable') {
    const mid = (b.u0 + b.u1) / 2;
    const rc = ROOF[bi % ROOF.length];
    poly(ctx, P, [wallPt(k, b.u0 - 0.3, b.h, 0.02), wallPt(k, b.u1 + 0.3, b.h, 0.02), wallPt(k, mid, b.h + 2.4, 0.02)], shade(rc, light), shade(rc, -0.3), 1.5);
    poly(ctx, P, [wallPt(k, mid - 0.6, b.h + 0.6, 0.03), wallPt(k, mid + 0.6, b.h + 0.6, 0.03), wallPt(k, mid, b.h + 1.4, 0.03)], 'rgba(255,255,255,0.55)');
  } else {
    wrect(ctx, P, k, b.u0, b.u1, b.h - 0.45, b.h, 0.02, shade(b.color, light - 0.25));
  }
  // 1階のお店
  const mid = (b.u0 + b.u1) / 2;
  const aw = ROOF[(bi + 2) % ROOF.length];
  wrect(ctx, P, k, b.u0 + 0.6, b.u1 - 0.6, 0, 0.5, 0.01, shade(b.color, light - 0.18));
  wrect(ctx, P, k, mid - 0.7, mid + 0.7, 0, 2.3, 0.02, '#6b4a33', '#3a2418');
  wrect(ctx, P, k, b.u0 + 1.0, mid - 1.3, 0.8, 2.3, 0.02, '#bfe6ff', '#fff');
  wrect(ctx, P, k, mid + 1.3, b.u1 - 1.0, 0.8, 2.3, 0.02, '#bfe6ff', '#fff');
  // 日よけ(ストライプ)
  const n = Math.max(2, Math.round((b.u1 - b.u0 - 1.2) / 1.1));
  const w = (b.u1 - b.u0 - 1.2) / n;
  for (let i = 0; i < n; i++) {
    const u0 = b.u0 + 0.6 + i * w;
    poly(ctx, P, [wallPt(k, u0, 3.0, 0.02), wallPt(k, u0 + w, 3.0, 0.02), wallPt(k, u0 + w, 2.5, 1.1), wallPt(k, u0, 2.5, 1.1)], i % 2 ? '#fff' : shade(aw, light));
  }
  // 窓
  for (const wd of windowsOf(b)) {
    const hv = hash(bi, wd.floor * 10 + wd.col);
    const u0 = wd.u - 0.65;
    const u1 = wd.u + 0.65;
    wrect(ctx, P, k, u0 - 0.12, u1 + 0.12, wd.y0 - 0.12, wd.y0 + 1.72, 0.02, '#fffaf0');
    wrect(ctx, P, k, u0, u1, wd.y0, wd.y0 + 1.6, 0.03, hv % 3 === 0 ? '#5d7c9a' : '#8fc3e6');
    const style = hv % 4;
    if (style === 0) {
      // カーテン
      wrect(ctx, P, k, u0, u0 + 0.4, wd.y0, wd.y0 + 1.6, 0.04, '#ff9fb2');
      wrect(ctx, P, k, u1 - 0.4, u1, wd.y0, wd.y0 + 1.6, 0.04, '#ff9fb2');
    } else if (style === 1) {
      wrect(ctx, P, k, u0, u1, wd.y0 + 0.9, wd.y0 + 1.6, 0.04, '#f6e7b6');
    } else if (style === 2) {
      // 花のプランター
      wrect(ctx, P, k, u0 - 0.15, u1 + 0.15, wd.y0 - 0.35, wd.y0 + 0.05, 0.25, '#a0663d');
      wrect(ctx, P, k, u0 - 0.1, u1 + 0.1, wd.y0 + 0.05, wd.y0 + 0.3, 0.25, hv % 8 < 4 ? '#ff6f91' : '#ffd23f');
    }
    wrect(ctx, P, k, wd.u - 0.04, wd.u + 0.04, wd.y0, wd.y0 + 1.6, 0.05, '#fffaf0');
  }
}

function drawProp(ctx: CanvasRenderingContext2D, P: Proj, p: Prop) {
  const l = LIGHT[p.k];
  const u0 = p.u - p.w / 2;
  const u1 = p.u + p.w / 2;
  if (p.kind === 'chimney') {
    wrect(ctx, P, p.k, u0, u1, p.y0 - 0.5, p.y0 + p.h, p.inset, shade(p.color, l), shade(p.color, -0.35));
    wrect(ctx, P, p.k, u0 - 0.15, u1 + 0.15, p.y0 + p.h - 0.35, p.y0 + p.h, p.inset + 0.01, shade(p.color, l - 0.25));
    for (let i = 1; i < 4; i++) wrect(ctx, P, p.k, u0, u1, p.y0 + i * 0.6 - 0.03, p.y0 + i * 0.6 + 0.03, p.inset + 0.01, 'rgba(255,255,255,0.35)');
  } else if (p.kind === 'tank') {
    wrect(ctx, P, p.k, u0 + 0.2, u0 + 0.4, p.y0 - 0.5, p.y0 + 0.9, p.inset, '#5a6a7a');
    wrect(ctx, P, p.k, u1 - 0.4, u1 - 0.2, p.y0 - 0.5, p.y0 + 0.9, p.inset, '#5a6a7a');
    wrect(ctx, P, p.k, u0, u1, p.y0 + 0.8, p.y0 + p.h, p.inset + 0.01, shade(p.color, l), shade(p.color, -0.35));
    poly(ctx, P, [wallPt(p.k, u0, p.y0 + p.h, p.inset + 0.01), wallPt(p.k, u1, p.y0 + p.h, p.inset + 0.01), wallPt(p.k, p.u, p.y0 + p.h + 0.8, p.inset + 0.01)], shade(p.color, l - 0.2));
    wrect(ctx, P, p.k, u0, u1, p.y0 + 1.6, p.y0 + 1.75, p.inset + 0.02, 'rgba(255,255,255,0.5)');
  } else {
    // 看板(壁から腕で出ている)
    wrect(ctx, P, p.k, p.u - 0.08, p.u + 0.08, p.y0 + p.h, p.y0 + p.h + 0.15, 0.02, '#555');
    poly(ctx, P, [wallPt(p.k, p.u - 0.05, p.y0 + p.h + 0.1, 0.02), wallPt(p.k, p.u + 0.05, p.y0 + p.h + 0.1, p.inset), wallPt(p.k, p.u + 0.05, p.y0 + p.h + 0.2, p.inset), wallPt(p.k, p.u - 0.05, p.y0 + p.h + 0.2, 0.02)], '#555');
    wrect(ctx, P, p.k, u0, u1, p.y0, p.y0 + p.h, p.inset, '#fff', shade(p.color, -0.3));
    wrect(ctx, P, p.k, u0 + 0.15, u1 - 0.15, p.y0 + 0.15, p.y0 + p.h - 0.15, p.inset + 0.01, p.color);
    const c = P.pt(wallPt(p.k, p.u, p.y0 + p.h / 2, p.inset + 0.02));
    if (c && c[2] * p.h > 10) {
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(c[2] * p.h * 0.45)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.k === 5 ? 'パン' : 'カフェ', c[0], c[1]);
    }
  }
}

/* ---------- 広場の物(こちらを向いた絵) ---------- */

function circ(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawThing(ctx: CanvasRenderingContext2D, P: Proj, th: Thing) {
  const g = P.pt({ x: th.x, y: 0, z: th.z });
  if (!g) return;
  const [x, y, s] = g;
  // 上下の位置は高さごとに計算する(見下ろしたときも足元がずれないように)
  const Y = (h: number) => {
    const q = P.pt({ x: th.x, y: h, z: th.z });
    return q ? q[1] : y - h * s;
  };
  const rect = (w: number, h0: number, h1: number, fill: string, dx = 0) => {
    ctx.fillStyle = fill;
    const top = Y(h1);
    ctx.fillRect(x + (dx - w / 2) * s, top, w * s, Y(h0) - top);
  };
  // 影
  ctx.fillStyle = 'rgba(80,60,40,0.18)';
  ctx.beginPath();
  ctx.ellipse(x, y, (th.kind === 'fountain' ? 3.4 : 1.4) * s, Math.max(1, 0.35 * s), 0, 0, Math.PI * 2);
  ctx.fill();
  switch (th.kind) {
    case 'tree': {
      rect(0.6, 0, 2.6, '#8a5a33');
      circ(ctx, x - 1.4 * s, Y(2.9), 1.5 * s, '#4f9e45');
      circ(ctx, x + 1.4 * s, Y(2.9), 1.5 * s, '#4f9e45');
      circ(ctx, x, Y(3.7), 2.2 * s, '#5fb553');
      circ(ctx, x - 0.7 * s, Y(4.3), 1.0 * s, '#79c96a');
      circ(ctx, x + 0.9 * s, Y(3.4), 0.25 * s, '#ff6f61');
      circ(ctx, x - 1.1 * s, Y(3.0), 0.25 * s, '#ff6f61');
      break;
    }
    case 'kiosk': {
      rect(0.15, 0, 2.6, '#8a5a33', -1.5);
      rect(0.15, 0, 2.6, '#8a5a33', 1.5);
      rect(3.0, 0, 1.2, '#fff4d6');
      rect(3.0, 1.0, 1.2, '#ff8a5c');
      for (let i = 0; i < 6; i++) rect(0.6, 2.2, 2.7, i % 2 ? '#fff' : '#ff6f91', -1.5 + i * 0.6);
      ctx.beginPath();
      ctx.moveTo(x - 1.8 * s, Y(2.2));
      for (let i = 0; i <= 6; i++) ctx.lineTo(x + (-1.8 + i * 0.6) * s, Y(i % 2 ? 2.05 : 2.2));
      ctx.lineTo(x + 1.8 * s, Y(2.2));
      ctx.fillStyle = '#ff6f91';
      ctx.fill();
      break;
    }
    case 'booth': {
      rect(1.3, 0, 2.6, '#e94b4b');
      rect(1.0, 0.25, 2.3, '#cdefff');
      rect(1.4, 2.5, 2.75, '#c33a3a');
      rect(0.5, 1.3, 1.7, '#e94b4b');
      break;
    }
    case 'fountain': {
      const top = P.pt({ x: th.x, y: 0.8, z: th.z });
      const elev = top ? Math.max(0.12, Math.min(1, Math.abs(P.cam.y - 0.8) / Math.hypot(P.cam.x - th.x, P.cam.z - th.z, 0.01))) : 0.3;
      rect(6, 0, 0.8, '#d8d0c4');
      ctx.fillStyle = '#7fd0f5';
      ctx.beginPath();
      ctx.ellipse(x, Y(0.8), 2.8 * s, Math.max(1, 2.8 * s * elev), 0, 0, Math.PI * 2);
      ctx.fill();
      rect(0.5, 0.8, 1.8, '#c9c0b4');
      circ(ctx, x, Y(2.1), 0.5 * s, '#bfe9ff');
      ctx.strokeStyle = '#bfe9ff';
      ctx.lineWidth = Math.max(1, 0.15 * s);
      ctx.beginPath();
      ctx.moveTo(x, Y(2.2));
      ctx.quadraticCurveTo(x - 1.5 * s, Y(2.8), x - 2.3 * s, Y(0.9));
      ctx.moveTo(x, Y(2.2));
      ctx.quadraticCurveTo(x + 1.5 * s, Y(2.8), x + 2.3 * s, Y(0.9));
      ctx.stroke();
      break;
    }
    case 'lamp': {
      rect(0.14, 0, 3.2, '#4a4a5a');
      circ(ctx, x, Y(3.4), 0.35 * s, '#fff3b0');
      break;
    }
    case 'bench': {
      rect(0.12, 0, 0.45, '#5a4a3a', -0.8);
      rect(0.12, 0, 0.45, '#5a4a3a', 0.8);
      rect(2.0, 0.45, 0.6, '#c98a4b');
      rect(2.0, 0.75, 0.9, '#c98a4b');
      break;
    }
  }
}

/* ---------- 顔・弾・ペイント ---------- */

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, pts = 5, inner = 0.45) {
  ctx.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / pts;
    const rr = i % 2 ? r * inner : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Avatar の 100×100 の中の顔(頭の円は中心 (50,58) 半径 36) */
const FACE_UNITS = 100 / 36;

function drawFace(ctx: CanvasRenderingContext2D, P: Proj, fd: FaceDraw, sc: Scene) {
  const q = P.pt(fd.pos);
  if (!q) return;
  const [x, y, s] = q;
  const sz = HEAD_R * FACE_UNITS * s;
  const x0 = x - sz * 0.5;
  const y0 = y - sz * 0.58;
  const u = sz / 100;
  // スコープ(おもちゃの望遠鏡)
  if (fd.scope) {
    ctx.fillStyle = '#ffb02e';
    ctx.fillRect(x + 0.15 * s, y - 0.12 * s, 0.75 * s, 0.32 * s);
    circ(ctx, x + 0.95 * s, y + 0.04 * s, 0.22 * s, '#3fa7e0');
  }
  const img = sc.img(fd.id, fd.mood === 'dizzy' ? 'sad' : 'normal');
  if (img && img.complete && img.naturalWidth > 0) ctx.drawImage(img, x0, y0, sz, sz);
  else circ(ctx, x, y, HEAD_R * s, fd.color);
  if (fd.mood === 'dizzy') {
    // 目がぐるぐる
    const eyes = fd.animal === 'frog' ? [[30, 27], [70, 27]] : [[36, 54], [64, 54]];
    for (const [ex, ey] of eyes) {
      circ(ctx, x0 + ex * u, y0 + ey * u, 8 * u, '#fff');
      ctx.strokeStyle = '#3a2a20';
      ctx.lineWidth = Math.max(0.6, 2 * u);
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 5; a += 0.4) {
        const r = (a / (Math.PI * 5)) * 7 * u;
        const aa = a + sc.t * 0.012;
        ctx.lineTo(x0 + ex * u + Math.cos(aa) * r, y0 + ey * u + Math.sin(aa) * r);
      }
      ctx.stroke();
    }
    // 頭の上で星がぐるぐる
    for (let i = 0; i < 3; i++) {
      const a = sc.t * 0.006 + (i * Math.PI * 2) / 3;
      star(ctx, x + Math.cos(a) * sz * 0.38, y0 + sz * 0.1 + Math.sin(a) * sz * 0.1, Math.max(2, sz * 0.12), '#ffd23f');
    }
  }
  if (fd.name) {
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeText(fd.name, x, y + sz * 0.45 + 2);
    ctx.fillStyle = '#3a2a20';
    ctx.fillText(fd.name, x, y + sz * 0.45 + 2);
  }
}

/** スコープのレンズがキラッと光る(遠くても見えるように最低の大きさがある) */
function drawGlint(ctx: CanvasRenderingContext2D, P: Proj, fd: FaceDraw, t: number) {
  const q = P.pt(fd.pos);
  if (!q) return;
  const [x, y, s] = q;
  const lx = x + 0.95 * s;
  const ly = y + 0.04 * s;
  const ph = Math.sin(t * 0.011 + fd.pos.x);
  const r = Math.max(11, 0.9 * s) * (0.85 + 0.35 * ph);
  ctx.save();
  const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, r * 1.6);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(255,230,90,0.7)');
  g.addColorStop(1, 'rgba(255,200,40,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(lx, ly, r * 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,150,0,0.95)';
  ctx.lineWidth = 2;
  star(ctx, lx, ly, r * 1.7, '#fffbe0', 4, 0.16);
  ctx.stroke();
  star(ctx, lx, ly, r * 0.75, '#ffffff', 4, 0.3);
  ctx.restore();
}

function drawSplat(ctx: CanvasRenderingContext2D, P: Proj, sp: SplatDraw) {
  const q = P.pt(sp);
  if (!q) return;
  const [x, y, s] = q;
  const r = Math.max(4, 1.0 * s);
  circ(ctx, x, y, r, sp.color);
  for (let i = 0; i < 6; i++) {
    const a = (hash(sp.i, i) / 1000) * Math.PI * 2;
    const d = r * (1 + (hash(i, sp.i) % 5) / 10);
    circ(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.3, sp.color);
  }
  ctx.fillStyle = sp.color;
  ctx.fillRect(x - r * 0.15, y, r * 0.3, r * 1.6);
  circ(ctx, x - r * 0.3, y - r * 0.3, r * 0.25, 'rgba(255,255,255,0.5)');
}

function drawShot(ctx: CanvasRenderingContext2D, P: Proj, sh: ShotDraw) {
  // 撃った場所でポンッとペイントのけむり(だれが撃ったかのヒント)
  if (!sh.mine && sh.age < 500) {
    const q = P.pt(sh.from);
    if (q) {
      const k = sh.age / 500;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      const r = Math.max(6, 0.9 * q[2]) * (0.6 + k);
      circ(ctx, q[0] + r * 0.4, q[1] - r * 0.2, r, '#fff');
      circ(ctx, q[0] - r * 0.5, q[1], r * 0.7, sh.color);
      circ(ctx, q[0] + r * 0.1, q[1] - r * 0.6, r * 0.6, '#fff');
      ctx.restore();
    }
  }
  if (sh.age < FLY_MS) {
    const k = sh.age / FLY_MS;
    const p = { x: sh.from.x + (sh.to.x - sh.from.x) * k, y: sh.from.y + (sh.to.y - sh.from.y) * k + Math.sin(k * Math.PI) * 0.4, z: sh.from.z + (sh.to.z - sh.from.z) * k };
    const q = P.pt(p);
    if (q) {
      const r = Math.max(2.5, 0.18 * q[2]);
      circ(ctx, q[0], q[1], r, sh.color);
      circ(ctx, q[0] - r * 0.3, q[1] - r * 0.3, r * 0.35, 'rgba(255,255,255,0.8)');
    }
  } else if (sh.hit && sh.age < FLY_MS + 700) {
    // 当たったところに「ポンッ」
    const q = P.pt(sh.to);
    if (q) {
      const k = (sh.age - FLY_MS) / 700;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      const r = Math.max(10, 1.2 * q[2]) * (0.7 + k * 0.8);
      star(ctx, q[0], q[1], r, sh.color, 8, 0.55);
      star(ctx, q[0], q[1], r * 0.55, '#fff', 8, 0.55);
      ctx.restore();
    }
  }
}

/* ---------- 全体 ---------- */

const CLOUDS = [
  [0.3, 0.22, 1.0],
  [1.4, 0.3, 0.8],
  [2.5, 0.2, 1.2],
  [3.6, 0.28, 0.9],
  [4.7, 0.18, 1.1],
  [5.6, 0.32, 0.7],
];

export function drawScene(ctx: CanvasRenderingContext2D, W: number, Hh: number, cam: Cam, sc: Scene) {
  const P = new Proj(cam);
  const horizon = cam.cy + cam.f * P.tp;
  // 空
  const sky = ctx.createLinearGradient(0, horizon - cam.f, 0, horizon);
  sky.addColorStop(0, '#7cc8f5');
  sky.addColorStop(1, '#d9f1ff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, Math.max(0, horizon));
  for (const [a, el, sz] of CLOUDS) {
    let d = a - cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > 1.3) continue;
    const x = cam.cx - cam.f * Math.tan(d);
    const y = cam.cy - cam.f * (Math.tan(el) - P.tp);
    const r = cam.f * 0.06 * sz;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.ellipse(x, y, r * 2.2, r * 0.8, 0, 0, Math.PI * 2);
    ctx.ellipse(x - r * 0.8, y - r * 0.4, r, r * 0.8, 0, 0, Math.PI * 2);
    ctx.ellipse(x + r * 0.6, y - r * 0.6, r * 1.1, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // 地面(道路)
  ctx.fillStyle = '#d9c9a8';
  ctx.fillRect(0, Math.max(0, horizon), W, Hh - Math.max(0, horizon));
  // 広場の石だたみ
  const ring = (r: number) => Array.from({ length: 40 }, (_, i) => ({ x: r * Math.cos((i / 40) * Math.PI * 2), y: 0, z: r * Math.sin((i / 40) * Math.PI * 2) }));
  poly(ctx, P, ring(R - 6.5), '#efe2c6', '#c9b48e', 2);
  poly(ctx, P, ring(11), '#f6ead2', '#d8c49c', 1.5);
  poly(ctx, P, ring(5), '#e9dcc0');

  // 建物の壁(広場の内側から見ると重ならないので順番は気にしない)
  BUILDINGS.forEach((b, bi) => {
    if (b.k === cam.skipWall) return;
    drawBuilding(ctx, P, b, bi);
  });
  if (ALLEY.k !== cam.skipWall) {
    wrect(ctx, P, ALLEY.k, ALLEY.u0, ALLEY.u1, 0, ALLEY.h, -0.2, '#5a4b5e');
    wrect(ctx, P, ALLEY.k, ALLEY.u0 + 0.3, ALLEY.u1 - 0.3, 0, ALLEY.h - 1, -0.25, '#3d3242');
    wrect(ctx, P, ALLEY.k, ALLEY.u0 + 0.2, ALLEY.u0 + 0.9, 0, 0.9, -0.1, '#6aa0c8');
  }
  for (const p of PROPS) if (p.k !== cam.skipWall) drawProp(ctx, P, p);

  // こちらを向いた物を遠い順に
  type Item = { z: number; draw: () => void };
  const items: Item[] = [];
  const depth = (p: { x: number; z: number }) => (p.x - cam.x) * P.c + (p.z - cam.z) * P.s;
  for (const th of THINGS) {
    if (cam.skipNear && Math.hypot(th.x - cam.skipNear.x, th.z - cam.skipNear.z) < 1) continue;
    items.push({ z: depth(th), draw: () => drawThing(ctx, P, th) });
  }
  for (const sp of sc.splats) items.push({ z: depth(sp) - 0.05, draw: () => drawSplat(ctx, P, sp) });
  for (const fd of sc.faces) items.push({ z: depth(fd.pos) - 0.3, draw: () => drawFace(ctx, P, fd, sc) });
  items.sort((a, b) => b.z - a.z);
  for (const it of items) if (it.z > NEAR) it.draw();

  for (const sh of sc.shots) drawShot(ctx, P, sh);
  for (const fd of sc.faces) if (fd.scope) drawGlint(ctx, P, fd, sc.t);
}

/** 右上の小さな地図(北が上)。自分の場所と見ている向き */
export function drawMinimap(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, mySpot: number | null, yaw: number, color: string) {
  const k = r / (R + 4);
  const X = (wx: number) => x + wx * k;
  const Y = (wz: number) => y - wz * k;
  ctx.save();
  circ(ctx, x, y, r, 'rgba(255,250,240,0.92)');
  ctx.strokeStyle = '#3a2a20';
  ctx.lineWidth = 2;
  ctx.stroke();
  circ(ctx, x, y, (R - 6.5) * k, '#efe2c6');
  ctx.lineCap = 'round';
  for (const b of BUILDINGS) {
    const a = wallPt(b.k, b.u0 + 0.3, 0, -1.2);
    const c = wallPt(b.k, b.u1 - 0.3, 0, -1.2);
    ctx.strokeStyle = b.color;
    ctx.lineWidth = Math.max(3, 2.4 * k);
    ctx.beginPath();
    ctx.moveTo(X(a.x), Y(a.z));
    ctx.lineTo(X(c.x), Y(c.z));
    ctx.stroke();
  }
  for (const th of THINGS) {
    if (th.kind === 'tree') circ(ctx, X(th.x), Y(th.z), 3, '#5fb553');
    else if (th.kind === 'fountain') circ(ctx, X(0), Y(0), 3, '#7fd0f5');
    else if (th.kind === 'kiosk') circ(ctx, X(th.x), Y(th.z), 2.5, '#ff6f91');
    else if (th.kind === 'booth') circ(ctx, X(th.x), Y(th.z), 2.5, '#e94b4b');
  }
  SPOTS.forEach((s) => circ(ctx, X(s.pos.x), Y(s.pos.z), 1.6, 'rgba(58,42,32,0.45)'));
  if (mySpot !== null) {
    const p = SPOTS[mySpot].pos;
    const px = X(p.x);
    const py = Y(p.z);
    ctx.fillStyle = 'rgba(255,210,63,0.55)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, r * 0.7, -yaw - 0.5, -yaw + 0.5);
    ctx.closePath();
    ctx.fill();
    circ(ctx, px, py, 5, color);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}
