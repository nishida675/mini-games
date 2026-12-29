import { mulberry32 } from '../../lib/rng';
import { HOLES, type Surf, decosOf, surfAt } from './course';

/**
 * 擬似3D描画。地面は低解像度のバッファに Mode7 風に描いて引き伸ばし、
 * 木・旗・ボールは本番解像度のキャンバスに遠近で描く。
 */

const GW = 180;
const FAR = 900;
const HOR = 0.3;

const col = (r: number, g: number, b: number) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const OB1 = col(78, 140, 64);
const OB2 = col(72, 132, 60);
const HAZE = col(204, 228, 240);

/* ---------- 地面テクスチャ(ホールごとに一度だけ作る) ---------- */

interface Tex {
  data: Uint32Array;
  w: number;
  h: number;
  ox: number;
  oy: number;
  inv: number;
}
const texCache = new Map<number, Tex>();
const T = 0.5;

function surfColor(s: Surf, x: number, y: number, n: number): [number, number, number] {
  switch (s) {
    case 'fair':
    case 'tee': {
      const st = Math.floor(y / 7) & 1;
      return st ? [142, 208, 104] : [128, 196, 92];
    }
    case 'green': {
      const st = (Math.floor(x / 2.5) + Math.floor(y / 2.5)) & 1;
      return st ? [160, 226, 120] : [150, 218, 110];
    }
    case 'rough':
      return [100 + n, 160 + n, 74 + n];
    case 'bunker':
      return [238 + n * 0.5, 220 + n * 0.5, 166 + n * 0.5];
    case 'water':
      return [70, 160 + n * 0.6, 222];
    case 'ob':
    default:
      return [80 + n, 140 + n, 64 + n];
  }
}

function getTex(hi: number): Tex {
  const c = texCache.get(hi);
  if (c) return c;
  const h = HOLES[hi];
  const m = 30;
  const ox = h.bounds.x0 - m;
  const oy = h.bounds.y0 - m;
  const w = Math.ceil((h.bounds.x1 - h.bounds.x0 + 2 * m) / T);
  const hh = Math.ceil((h.bounds.y1 - h.bounds.y0 + 2 * m) / T);
  const data = new Uint32Array(w * hh);
  const rnd = mulberry32(5 + hi);
  const surfs: Surf[] = new Array(w * hh);
  for (let j = 0; j < hh; j++) {
    for (let i = 0; i < w; i++) surfs[j * w + i] = surfAt(h, ox + (i + 0.5) * T, oy + (j + 0.5) * T);
  }
  for (let j = 0; j < hh; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const s = surfs[k];
      const x = ox + (i + 0.5) * T;
      const y = oy + (j + 0.5) * T;
      const n = (rnd() - 0.5) * 10;
      let [r, g, b] = surfColor(s, x, y, n);
      // ふちどり
      if (s === 'bunker' || s === 'water' || s === 'green') {
        let edge = false;
        for (const [di, dj] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= w || jj >= hh) continue;
          if (surfs[jj * w + ii] !== s) edge = true;
        }
        if (edge) {
          if (s === 'bunker') [r, g, b] = [214, 190, 128];
          else if (s === 'water') [r, g, b] = [150, 210, 240];
          else [r, g, b] = [120, 196, 88];
        }
      }
      // 水面のきらめき
      if (s === 'water' && ((i * 7 + j * 13) % 97 === 0 || (i * 5 + j * 3) % 131 === 0)) [r, g, b] = [220, 244, 255];
      data[k] = col(Math.max(0, Math.min(255, r)) | 0, Math.max(0, Math.min(255, g)) | 0, Math.max(0, Math.min(255, b)) | 0);
    }
  }
  const t: Tex = { data, w, h: hh, ox, oy, inv: 1 / T };
  texCache.set(hi, t);
  return t;
}

/* ---------- 描画データ ---------- */

export interface Cam {
  x: number;
  y: number;
  h: number;
  /** 高さ */
  z: number;
}

export interface BallView {
  x: number;
  y: number;
  z: number;
  color: string;
  me: boolean;
  name?: string;
  img?: HTMLImageElement | null;
  n?: number;
  hideName?: boolean;
}

export interface Frame {
  t: number;
  hole: number;
  cam: Cam;
  balls: BallView[];
  /** 自分のボールの軌跡 */
  trail: { x: number; y: number; z: number }[];
  /** 狙いのライン(地面の点) */
  aim: { x: number; y: number }[] | null;
  /** 落下予想地点 */
  ring: { x: number; y: number; r: number } | null;
  /** グリーンの傾斜を見せる */
  slope: boolean;
  /** ミニマップ用 */
  mini: { dots: { x: number; y: number; color: string; me: boolean }[]; aim: { x: number; y: number }[] | null; ring: { x: number; y: number } | null };
}

/* ---------- 描画本体 ---------- */

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private ground = document.createElement('canvas');
  private gctx: CanvasRenderingContext2D;
  private img!: ImageData;
  private buf!: Uint32Array;
  private gh = 0;
  private hor = 0;
  private f = GW * 0.95;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private sM = 1;
  private pano = document.createElement('canvas');
  private sky!: CanvasGradient;
  private fog!: CanvasGradient;
  private mini = document.createElement('canvas');
  private miniHole = -1;
  private miniScale = 1;
  private miniW = 0;
  private miniH = 0;
  /** 自分のボールの画面上の位置(CSS px)と1ヤードの大きさ */
  ballScreen: { x: number; y: number; u: number } | null = null;
  private lastCam: Cam = { x: 0, y: 0, h: 0, z: 5 };

  /** 直前のフレームのカメラで、地面の点を画面(CSS px)に写す */
  proj(x: number, y: number): { x: number; y: number; u: number } | null {
    const cam = this.lastCam;
    const fx = Math.cos(cam.h);
    const fy = Math.sin(cam.h);
    const dx = x - cam.x;
    const dy = y - cam.y;
    const z = dx * fx + dy * fy;
    if (z < 0.6) return null;
    const lat = -dx * fy + dy * fx;
    const k = this.f / z;
    const m = this.sM / this.dpr;
    return { x: (GW / 2 + lat * k) * m, y: (this.hor + cam.z * k) * m, u: k * m };
  }

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.gctx = this.ground.getContext('2d')!;
  }

  resize(cssW: number, cssH: number) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.W = Math.max(1, Math.round(cssW * this.dpr));
    this.H = Math.max(1, Math.round(cssH * this.dpr));
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.gh = Math.max(40, Math.round((GW * cssH) / cssW));
    this.hor = Math.round(this.gh * HOR);
    this.ground.width = GW;
    this.ground.height = this.gh;
    this.img = this.gctx.createImageData(GW, this.gh);
    this.buf = new Uint32Array(this.img.data.buffer);
    this.sM = this.W / GW;
    const horM = this.hor * this.sM;
    const c = this.ctx;
    this.sky = c.createLinearGradient(0, 0, 0, horM);
    this.sky.addColorStop(0, '#5bb8f0');
    this.sky.addColorStop(1, '#d4ecfa');
    this.fog = c.createLinearGradient(0, horM, 0, horM + this.H * 0.06);
    this.fog.addColorStop(0, 'rgba(204,228,240,1)');
    this.fog.addColorStop(1, 'rgba(204,228,240,0)');
    this.buildPano();
    this.miniHole = -1;
  }

  /** 360度の背景(雲・山・丘) */
  private buildPano() {
    const P = Math.round(2 * Math.PI * this.f * this.sM);
    const horM = Math.round(this.hor * this.sM);
    const c = this.pano;
    c.width = P;
    c.height = horM + 4;
    const g = c.getContext('2d')!;
    const rnd = mulberry32(11);
    g.fillStyle = 'rgba(255,255,255,0.92)';
    for (let k = 0; k < 12; k++) {
      const x = rnd() * P;
      const y = horM * (0.1 + rnd() * 0.35);
      const s = horM * (0.05 + rnd() * 0.05);
      for (let j = 0; j < 4; j++) {
        for (const dx of [0, -P, P]) {
          g.beginPath();
          g.ellipse(x + dx + (j - 1.5) * s * 1.1, y + (j % 2 ? -s * 0.3 : 0), s * 1.1, s * 0.75, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    const ridge = (fn: (th: number) => number, fill: string | CanvasGradient) => {
      g.beginPath();
      g.moveTo(0, horM + 4);
      for (let x = 0; x <= P; x += 4) g.lineTo(x, horM - fn((x / P) * Math.PI * 2) * horM);
      g.lineTo(P, horM + 4);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    const far = (th: number) => 0.32 + 0.12 * Math.sin(2 * th + 0.4) + 0.06 * Math.sin(9 * th + 2) + 0.03 * Math.sin(17 * th);
    const mg = g.createLinearGradient(0, horM * 0.3, 0, horM);
    mg.addColorStop(0, '#7e9fcf');
    mg.addColorStop(1, '#b7cbe8');
    ridge(far, mg);
    const mid = (th: number) => 0.16 + 0.06 * Math.sin(4 * th + 1.3) + 0.03 * Math.sin(10 * th + 0.2);
    ridge(mid, '#6fa86a');
    const near = (th: number) => 0.07 + 0.03 * Math.sin(6 * th + 2.5) + 0.02 * Math.sin(15 * th + 1);
    ridge(near, '#4f9150');
    g.fillStyle = '#3d7d43';
    for (let x = 0; x < P; x += 6 + rnd() * 10) {
      const y = horM - near((x / P) * Math.PI * 2) * horM;
      const r = horM * (0.018 + rnd() * 0.022);
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }

  private buildMini(hi: number) {
    const h = HOLES[hi];
    const d = this.dpr;
    const maxW = 92 * d;
    const maxH = 120 * d;
    const pad = 6 * d;
    const b = h.bounds;
    const bw = b.x1 - b.x0;
    const bh = b.y1 - b.y0;
    this.miniScale = Math.min((maxW - 2 * pad) / bw, (maxH - 2 * pad) / bh);
    this.miniW = Math.ceil(bw * this.miniScale + 2 * pad);
    this.miniH = Math.ceil(bh * this.miniScale + 2 * pad);
    const c = this.mini;
    c.width = this.miniW;
    c.height = this.miniH;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, this.miniW, this.miniH);
    g.fillStyle = 'rgba(20,40,30,0.55)';
    roundRect(g, 0, 0, this.miniW, this.miniH, 10 * d);
    g.fill();
    const im = g.getImageData(0, 0, this.miniW, this.miniH);
    const px = new Uint32Array(im.data.buffer);
    const colors: Record<Surf, number> = {
      ob: 0,
      rough: col(96, 156, 72),
      fair: col(140, 206, 100),
      tee: col(140, 206, 100),
      green: col(176, 236, 136),
      bunker: col(240, 222, 160),
      water: col(70, 160, 222),
    };
    for (let j = Math.floor(pad); j < this.miniH - pad; j++) {
      for (let i = Math.floor(pad); i < this.miniW - pad; i++) {
        const wx = b.x0 + (i - pad) / this.miniScale;
        const wy = b.y0 + (j - pad) / this.miniScale;
        const cc = colors[surfAt(h, wx, wy)];
        if (cc) px[j * this.miniW + i] = cc;
      }
    }
    g.putImageData(im, 0, 0);
    this.miniHole = hi;
  }

  private miniPos(hi: number, x: number, y: number) {
    const pad = 6 * this.dpr;
    const b = HOLES[hi].bounds;
    return { x: pad + (x - b.x0) * this.miniScale, y: pad + (y - b.y0) * this.miniScale };
  }

  /** Mode7 風に地面を描く */
  private drawGround(cam: Cam, tex: Tex) {
    const { buf, gh, hor, f } = this;
    const fx = Math.cos(cam.h);
    const fy = Math.sin(cam.h);
    const rx = -fy;
    const ry = fx;
    const td = tex.data;
    const tw = tex.w;
    const th = tex.h;
    const inv = tex.inv;
    const inv24 = 1 / 24;
    for (let y = hor + 1; y < gh; y++) {
      const z = (cam.z * f) / (y - hor);
      let o = y * GW;
      if (z > FAR) {
        for (let x = 0; x < GW; x++) buf[o++] = HAZE;
        continue;
      }
      const k = z / f;
      let wx = cam.x + fx * z - rx * k * (GW / 2);
      let wy = cam.y + fy * z - ry * k * (GW / 2);
      const sx = rx * k;
      const sy = ry * k;
      for (let x = 0; x < GW; x++) {
        const tx = ((wx - tex.ox) * inv) | 0;
        const ty = ((wy - tex.oy) * inv) | 0;
        let c: number;
        if (tx >= 0 && ty >= 0 && tx < tw && ty < th) c = td[ty * tw + tx];
        else c = ((((wx * inv24 + 4096) | 0) ^ ((wy * inv24 + 4096) | 0)) & 1) === 0 ? OB1 : OB2;
        buf[o++] = c;
        wx += sx;
        wy += sy;
      }
    }
    this.gctx.putImageData(this.img, 0, 0);
  }

  frame(fr: Frame) {
    const c = this.ctx;
    const { W, H, sM, f } = this;
    const hole = HOLES[fr.hole];
    const tex = getTex(fr.hole);
    if (this.miniHole !== fr.hole) this.buildMini(fr.hole);
    const horM = this.hor * sM;
    const cam = fr.cam;
    this.lastCam = { ...cam };
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = this.sky;
    c.fillRect(0, 0, W, horM + 2);
    const P = this.pano.width;
    let off = (W / 2 - cam.h * f * sM) % P;
    if (off > 0) off -= P;
    for (let x = off; x < W; x += P) c.drawImage(this.pano, Math.round(x), 0);
    this.drawGround(cam, tex);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.ground, 0, 0, W, H);
    c.fillStyle = this.fog;
    c.fillRect(0, horM, W, H * 0.06);

    const fx = Math.cos(cam.h);
    const fy = Math.sin(cam.h);
    const project = (x: number, y: number, hgt = 0) => {
      const dx = x - cam.x;
      const dy = y - cam.y;
      const z = dx * fx + dy * fy;
      if (z < 0.6 || z > FAR) return null;
      const lat = -dx * fy + dy * fx;
      const k = f / z;
      const sx = (GW / 2 + lat * k) * sM;
      return { sx, sy: (this.hor + (cam.z - hgt) * k) * sM, gy: (this.hor + cam.z * k) * sM, u: k * sM, z };
    };

    // 地面の上の印(狙いのライン・傾斜)
    if (fr.slope) this.drawSlope(c, hole, fr.t, project, cam);
    if (fr.aim) {
      for (let i = 0; i < fr.aim.length; i++) {
        const p = project(fr.aim[i].x, fr.aim[i].y);
        if (!p) continue;
        const r = Math.max(1.5 * this.dpr, Math.min(6 * this.dpr, 0.22 * p.u));
        c.fillStyle = `rgba(255,255,255,${0.9 - (i / fr.aim.length) * 0.3})`;
        c.beginPath();
        c.ellipse(p.sx, p.gy, r, r * Math.min(1, (cam.z / p.z) * 1.5 + 0.25), 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    if (fr.ring) {
      const p = project(fr.ring.x, fr.ring.y);
      if (p) {
        const rx = fr.ring.r * p.u;
        const ry = Math.max(2, rx * Math.min(1, cam.z / p.z + 0.08));
        c.lineWidth = 2.5 * this.dpr;
        c.strokeStyle = '#ffe14d';
        c.beginPath();
        c.ellipse(p.sx, p.gy, rx, ry, 0, 0, Math.PI * 2);
        c.stroke();
        c.strokeStyle = 'rgba(255,225,77,0.5)';
        c.beginPath();
        c.ellipse(p.sx, p.gy, rx * 0.5, ry * 0.5, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }

    // スプライト(遠い順)
    const list: { z: number; d: () => void }[] = [];
    for (const d of decosOf(fr.hole)) {
      const p = project(d.x, d.y);
      if (!p || p.z > 600 || p.z < 7 || p.sx < -W * 0.5 || p.sx > W * 1.5) continue;
      // カメラのすぐ前の木はうすくする(ボールが見えるように)
      const al = Math.min(1, (p.z - 7) / 14);
      list.push({
        z: p.z,
        d: () => {
          c.globalAlpha = al;
          drawTree(c, p.sx, p.gy, p.u * d.s, d.kind);
          c.globalAlpha = 1;
        },
      });
    }
    // ピン
    const pp = project(hole.pin.x, hole.pin.y);
    if (pp) {
      list.push({
        z: pp.z,
        d: () => {
          drawPin(c, pp.sx, pp.gy, pp.u, fr.t, this.dpr, cam.z / pp.z);
        },
      });
    }
    // ボール
    let mine: { x: number; y: number; u: number } | null = null;
    for (const b of fr.balls) {
      const p = project(b.x, b.y, b.z);
      if (!p) continue;
      if (b.me) mine = { x: p.sx / this.dpr, y: p.gy / this.dpr, u: p.u / this.dpr };
      list.push({
        z: p.z - (b.me ? 0.05 : 0),
        d: () => {
          const r = Math.max((b.me ? 2.6 : 2.2) * this.dpr, 0.17 * p.u);
          // 影
          c.fillStyle = 'rgba(0,0,0,0.28)';
          c.beginPath();
          c.ellipse(p.sx, p.gy, r * 1.1, r * 0.45, 0, 0, Math.PI * 2);
          c.fill();
          c.globalAlpha = b.me ? 1 : 0.6;
          c.fillStyle = '#fff';
          c.beginPath();
          c.arc(p.sx, p.sy - r * 0.8, r, 0, Math.PI * 2);
          c.fill();
          c.lineWidth = Math.max(1, r * (b.me ? 0.18 : 0.35));
          c.strokeStyle = b.me ? 'rgba(0,0,0,0.35)' : b.color;
          c.stroke();
          c.globalAlpha = 1;
          if (!b.me && b.name && !b.hideName) {
            const size = Math.max(10, Math.min(14, p.u * 0.9)) * this.dpr;
            drawName(c, p.sx, p.sy - r * 2 - size * 1.2, b.name + (b.n ? ` ${b.n}打` : ''), b.color, size, b.img ?? null);
          }
        },
      });
    }
    list.sort((a, b) => b.z - a.z);
    for (const it of list) it.d();

    // 軌跡
    if (fr.trail.length > 1) {
      c.lineCap = 'round';
      for (let i = 1; i < fr.trail.length; i++) {
        const a = project(fr.trail[i - 1].x, fr.trail[i - 1].y, fr.trail[i - 1].z);
        const b = project(fr.trail[i].x, fr.trail[i].y, fr.trail[i].z);
        if (!a || !b) continue;
        c.strokeStyle = `rgba(255,255,255,${(i / fr.trail.length) * 0.7})`;
        c.lineWidth = Math.max(1.5 * this.dpr, Math.min(5 * this.dpr, 0.12 * b.u));
        c.beginPath();
        c.moveTo(a.sx, a.sy);
        c.lineTo(b.sx, b.sy);
        c.stroke();
      }
    }

    // ピンの目印(遠くても見えるように)
    if (pp && pp.z > 25) {
      const y = Math.max(16 * this.dpr, pp.gy - Math.max(3 * pp.u, 0) - 26 * this.dpr);
      const x = Math.max(30 * this.dpr, Math.min(W - 30 * this.dpr, pp.sx));
      const bob = Math.sin(fr.t * 5) * 3 * this.dpr;
      c.fillStyle = '#ff4b6e';
      c.beginPath();
      c.moveTo(x, y + 14 * this.dpr + bob);
      c.lineTo(x - 7 * this.dpr, y + 4 * this.dpr + bob);
      c.lineTo(x + 7 * this.dpr, y + 4 * this.dpr + bob);
      c.closePath();
      c.fill();
      c.font = `bold ${12 * this.dpr}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const me = fr.balls.find((b) => b.me);
      const s = `${Math.round(me ? Math.hypot(hole.pin.x - me.x, hole.pin.y - me.y) : pp.z)}y`;
      const w = c.measureText(s).width + 12 * this.dpr;
      c.fillStyle = 'rgba(20,30,40,0.7)';
      roundRect(c, x - w / 2, y - 9 * this.dpr + bob, w, 16 * this.dpr, 8 * this.dpr);
      c.fill();
      c.fillStyle = '#fff';
      c.fillText(s, x, y - 0.5 * this.dpr + bob);
    }
    this.ballScreen = mine;
    this.drawMini(fr);
  }

  private drawSlope(c: CanvasRenderingContext2D, hole: (typeof HOLES)[number], t: number, project: (x: number, y: number, h?: number) => { sx: number; gy: number; u: number; z: number } | null, cam: Cam) {
    const g = hole.green;
    const sl = hole.slope;
    const m = Math.hypot(sl.x, sl.y) || 1;
    const ux = sl.x / m;
    const uy = sl.y / m;
    const step = 2.2;
    const flow = (t * 0.8) % 1;
    c.lineCap = 'round';
    for (let gx = -g.rx; gx <= g.rx; gx += step) {
      for (let gy = -g.ry; gy <= g.ry; gy += step) {
        if ((gx * gx) / (g.rx * g.rx) + (gy * gy) / (g.ry * g.ry) > 0.85) continue;
        const x0 = g.x + gx + ux * (flow - 0.5) * step;
        const y0 = g.y + gy + uy * (flow - 0.5) * step;
        const a = project(x0, y0);
        const b = project(x0 + ux * 0.9, y0 + uy * 0.9);
        if (!a || !b || a.z > 60) continue;
        const alpha = Math.min(0.85, Math.sin(flow * Math.PI) * 0.9) * Math.min(1, 30 / a.z);
        c.strokeStyle = `rgba(255,255,255,${alpha})`;
        c.lineWidth = Math.max(1.2 * this.dpr, Math.min(4 * this.dpr, 0.08 * a.u));
        c.beginPath();
        c.moveTo(a.sx, a.gy);
        c.lineTo(b.sx, b.gy);
        // 矢じり
        const dx = b.sx - a.sx;
        const dy = b.gy - a.gy;
        const L = Math.hypot(dx, dy) || 1;
        const hs = Math.min(L * 0.45, 8 * this.dpr);
        c.moveTo(b.sx, b.gy);
        c.lineTo(b.sx - (dx / L) * hs - (dy / L) * hs * 0.6, b.gy - (dy / L) * hs + (dx / L) * hs * 0.6);
        c.moveTo(b.sx, b.gy);
        c.lineTo(b.sx - (dx / L) * hs + (dy / L) * hs * 0.6, b.gy - (dy / L) * hs - (dx / L) * hs * 0.6);
        c.stroke();
      }
    }
    void cam;
  }

  private drawMini(fr: Frame) {
    const c = this.ctx;
    const d = this.dpr;
    const mx = this.W - this.miniW - 8 * d;
    const my = 54 * d;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.mini, mx, my);
    const hole = HOLES[fr.hole];
    const P = (x: number, y: number) => {
      const q = this.miniPos(fr.hole, x, y);
      return { x: mx + q.x, y: my + q.y };
    };
    // 狙い
    if (fr.mini.aim && fr.mini.aim.length > 1) {
      c.strokeStyle = 'rgba(255,255,255,0.9)';
      c.lineWidth = 1.5 * d;
      c.setLineDash([3 * d, 3 * d]);
      c.beginPath();
      const a0 = P(fr.mini.aim[0].x, fr.mini.aim[0].y);
      c.moveTo(a0.x, a0.y);
      for (const a of fr.mini.aim) {
        const q = P(a.x, a.y);
        c.lineTo(q.x, q.y);
      }
      c.stroke();
      c.setLineDash([]);
    }
    if (fr.mini.ring) {
      const q = P(fr.mini.ring.x, fr.mini.ring.y);
      c.strokeStyle = '#ffe14d';
      c.lineWidth = 2 * d;
      c.beginPath();
      c.arc(q.x, q.y, 4 * d, 0, Math.PI * 2);
      c.stroke();
    }
    // ピン
    const pq = P(hole.pin.x, hole.pin.y);
    c.strokeStyle = '#fff';
    c.lineWidth = 1.5 * d;
    c.beginPath();
    c.moveTo(pq.x, pq.y);
    c.lineTo(pq.x, pq.y - 10 * d);
    c.stroke();
    c.fillStyle = '#ff4b6e';
    c.beginPath();
    c.moveTo(pq.x, pq.y - 10 * d);
    c.lineTo(pq.x + 7 * d, pq.y - 7.5 * d);
    c.lineTo(pq.x, pq.y - 5 * d);
    c.closePath();
    c.fill();
    const sorted = [...fr.mini.dots].sort((a, b) => Number(a.me) - Number(b.me));
    for (const p of sorted) {
      const q = P(p.x, p.y);
      c.beginPath();
      c.arc(q.x, q.y, (p.me ? 4.5 : 3.5) * d, 0, Math.PI * 2);
      c.fillStyle = p.color;
      c.fill();
      c.lineWidth = (p.me ? 2 : 1.2) * d;
      c.strokeStyle = p.me ? '#fff' : 'rgba(0,0,0,0.6)';
      c.stroke();
    }
  }
}

/* ---------- 部品 ---------- */

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawName(c: CanvasRenderingContext2D, x: number, y: number, name: string, color: string, size: number, img: HTMLImageElement | null) {
  c.font = `bold ${size}px sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const iw = img ? size * 1.4 : 0;
  const w = c.measureText(name).width + size + iw;
  c.fillStyle = 'rgba(255,255,255,0.85)';
  roundRect(c, x - w / 2, y - size * 0.8, w, size * 1.6, size * 0.7);
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.5, size / 6);
  c.stroke();
  if (img && img.complete && img.naturalWidth > 0) c.drawImage(img, x - w / 2 + size * 0.3, y - size * 0.7, size * 1.4, size * 1.4);
  c.fillStyle = '#3a2a20';
  c.fillText(name, x + iw / 2, y + 1);
}

function drawTree(c: CanvasRenderingContext2D, x: number, y: number, u: number, kind: number) {
  if (u < 0.04) return;
  c.fillStyle = 'rgba(0,0,0,0.2)';
  c.beginPath();
  c.ellipse(x, y, 4 * u, 1.2 * u, 0, 0, Math.PI * 2);
  c.fill();
  if (kind === 0) {
    c.fillStyle = '#7d5232';
    c.fillRect(x - 0.6 * u, y - 5 * u, 1.2 * u, 5 * u);
    c.fillStyle = '#2f7f3c';
    c.beginPath();
    c.arc(x, y - 8.5 * u, 4.6 * u, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#46a24f';
    c.beginPath();
    c.arc(x - 1.5 * u, y - 10 * u, 2.6 * u, 0, Math.PI * 2);
    c.fill();
  } else {
    c.fillStyle = '#6e4628';
    c.fillRect(x - 0.6 * u, y - 3 * u, 1.2 * u, 3 * u);
    for (let i = 0; i < 3; i++) {
      const by = y - (2.5 + i * 3.6) * u;
      const w = (4.6 - i * 1.2) * u;
      c.fillStyle = i % 2 ? '#2c7646' : '#21623a';
      c.beginPath();
      c.moveTo(x - w, by);
      c.lineTo(x, by - 6 * u);
      c.lineTo(x + w, by);
      c.closePath();
      c.fill();
    }
  }
}

function drawPin(c: CanvasRenderingContext2D, x: number, y: number, u: number, t: number, dpr: number, flat: number) {
  // カップ
  const cr = Math.max(1.2 * dpr, 0.34 * u);
  c.fillStyle = '#26331f';
  c.beginPath();
  c.ellipse(x, y, cr, Math.max(0.8 * dpr, cr * Math.min(1, flat + 0.15)), 0, 0, Math.PI * 2);
  c.fill();
  // ポール
  const hgt = Math.max(14 * dpr, 2.6 * u);
  const lw = Math.max(1.2 * dpr, 0.05 * u);
  c.strokeStyle = '#f4f4f4';
  c.lineWidth = lw;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x, y - hgt);
  c.stroke();
  // 旗(ひらひら)
  const fw = hgt * 0.42;
  const fh = hgt * 0.26;
  const wv = Math.sin(t * 6) * fh * 0.18;
  c.fillStyle = '#ff4b6e';
  c.beginPath();
  c.moveTo(x, y - hgt);
  c.quadraticCurveTo(x + fw * 0.5, y - hgt + wv, x + fw, y - hgt + fh * 0.5 + wv);
  c.quadraticCurveTo(x + fw * 0.5, y - hgt + fh + wv, x, y - hgt + fh);
  c.closePath();
  c.fill();
}
