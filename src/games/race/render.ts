import { mulberry32 } from '../../lib/rng';
import { BOUNDS, CURB, DECOS, HW, N, TRACK, WALL, pointAt } from './track';

/**
 * 擬似3D描画。路面は低解像度のバッファに Mode7 風に描いて引き伸ばし、
 * 木・カート・アイテムは本番解像度のキャンバスに遠近で拡大縮小して描く。
 */

/** 路面バッファの横幅(px)。軽さのために小さく */
const GW = 160;
const CAM_H = 19;
/** カメラはカートのこれだけ後ろ */
export const CAM_D = 30;
const FAR = 1100;
const KART_W = 12;

const col = (r: number, g: number, b: number) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const GRASS1 = col(122, 192, 88);
const GRASS2 = col(108, 180, 78);
const HAZE = col(206, 230, 246);

/* ---------- 路面テクスチャ(コースを一度だけ描いておく) ---------- */

interface Tex {
  data: Uint32Array;
  w: number;
  h: number;
  ox: number;
  oy: number;
  inv: number;
}
let texCache: Tex | null = null;

function trackPath(): Path2D {
  const p = new Path2D();
  p.moveTo(TRACK.xs[0], TRACK.ys[0]);
  for (let i = 1; i < N; i++) p.lineTo(TRACK.xs[i], TRACK.ys[i]);
  p.closePath();
  return p;
}

function getTex(): Tex {
  if (texCache) return texCache;
  const T = 1.25;
  const m = WALL + 30;
  const ox = BOUNDS.x0 - m;
  const oy = BOUNDS.y0 - m;
  const w = Math.ceil((BOUNDS.x1 - BOUNDS.x0 + 2 * m) / T);
  const h = Math.ceil((BOUNDS.y1 - BOUNDS.y0 + 2 * m) / T);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.setTransform(1 / T, 0, 0, 1 / T, -ox / T, -oy / T);
  const path = trackPath();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const stroke = (color: string, width: number, dash?: number[]) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.setLineDash(dash ?? []);
    g.stroke(path);
  };
  stroke('#8a5f38', 2 * (WALL + 5));
  stroke('#f4e3b0', 2 * (WALL + 1.5));
  stroke('#ead08f', 2 * WALL - 2);
  stroke('#d8463a', 2 * (HW + CURB));
  stroke('#ffffff', 2 * (HW + CURB), [9, 9]);
  stroke('#70747f', 2 * HW);
  stroke('rgba(255,255,255,0.7)', 1.8, [14, 22]);
  g.setLineDash([]);

  // スタートライン(白黒の市松)
  const st = pointAt(0, 0);
  g.save();
  g.translate(st.x, st.y);
  g.rotate(st.h);
  const sq = 5.5;
  for (let j = 0; j * sq < 2 * HW; j++) {
    for (let i = 0; i < 2; i++) {
      g.fillStyle = (i + j) % 2 ? '#222' : '#fff';
      g.fillRect(-sq + i * sq, -HW + j * sq, sq, Math.min(sq, 2 * HW - j * sq));
    }
  }
  g.restore();

  const img = g.getImageData(0, 0, w, h);
  // 細かいざらつき(スピード感が出る)
  const d = img.data;
  const rnd = mulberry32(42);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    d[i + 3] = 255;
    const n = (rnd() - 0.5) * 7;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  texCache = { data: new Uint32Array(d.buffer), w, h, ox, oy, inv: 1 / T };
  return texCache;
}

/* ---------- 描画データ ---------- */

export interface KartView {
  x: number;
  y: number;
  color: string;
  img: HTMLImageElement | null;
  /** ハンドルの傾き(-1〜1) */
  lean: number;
  /** スピンの角度(rad) */
  spin: number;
  boost: boolean;
  shield: boolean;
  /** ドリフトの火花 0:なし 1:青 2:オレンジ */
  sparks: number;
  offroad: boolean;
  v: number;
  me: boolean;
  name: string;
}

export interface Hud {
  rank: number;
  n: number;
  lap: number;
  laps: number;
  /** 残り時間(ms) */
  left: number;
  /** カウントダウンの数字(0なら出さない) */
  count: number;
  go: boolean;
  msg: string | null;
  sub: string | null;
  steerL: boolean;
  steerR: boolean;
  watching: string | null;
  dots: { x: number; y: number; color: string; me: boolean }[];
}

export interface Frame {
  t: number;
  cam: { x: number; y: number; h: number };
  karts: KartView[];
  boxes: { x: number; y: number; n: number }[];
  carrots: { x: number; y: number; n: number }[];
  traps: { x: number; y: number }[];
  acorns: { x: number; y: number; hgt: number }[];
  speedFx: number;
  hud: Hud;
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
  private f = GW * 0.8;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private sM = 1;
  private pano = document.createElement('canvas');
  private sky!: CanvasGradient;
  private fog!: CanvasGradient;
  private mini = document.createElement('canvas');
  private miniScale = 1;
  private miniW = 0;
  private miniH = 0;
  private tex = getTex();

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
    this.hor = Math.round(this.gh * 0.3);
    this.ground.width = GW;
    this.ground.height = this.gh;
    this.img = this.gctx.createImageData(GW, this.gh);
    this.buf = new Uint32Array(this.img.data.buffer);
    this.sM = this.W / GW;
    const horM = this.hor * this.sM;
    const c = this.ctx;
    this.sky = c.createLinearGradient(0, 0, 0, horM);
    this.sky.addColorStop(0, '#4fb0ee');
    this.sky.addColorStop(1, '#d6eefc');
    this.fog = c.createLinearGradient(0, horM, 0, horM + this.H * 0.12);
    this.fog.addColorStop(0, 'rgba(206,230,246,1)');
    this.fog.addColorStop(1, 'rgba(206,230,246,0)');
    this.buildPano();
    this.buildMini();
  }

  /** 360度の背景(空の雲・山・丘)。向きに合わせて横にずらして描く */
  private buildPano() {
    const P = Math.round(2 * Math.PI * this.f * this.sM);
    const horM = Math.round(this.hor * this.sM);
    const c = this.pano;
    c.width = P;
    c.height = horM + 4;
    const g = c.getContext('2d')!;
    const rnd = mulberry32(7);
    // 雲
    g.fillStyle = 'rgba(255,255,255,0.9)';
    for (let k = 0; k < 14; k++) {
      const x = rnd() * P;
      const y = horM * (0.12 + rnd() * 0.35);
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
    const far = (th: number) => 0.3 + 0.1 * Math.sin(3 * th + 1) + 0.07 * Math.sin(7 * th + 2) + 0.04 * Math.sin(13 * th);
    const mg = g.createLinearGradient(0, horM * 0.4, 0, horM);
    mg.addColorStop(0, '#8ea6d4');
    mg.addColorStop(1, '#b9cbe6');
    ridge(far, mg);
    // 山の雪
    g.save();
    g.beginPath();
    g.moveTo(0, horM);
    for (let x = 0; x <= P; x += 4) g.lineTo(x, horM - far((x / P) * Math.PI * 2) * horM);
    g.lineTo(P, horM);
    g.closePath();
    g.clip();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(0, 0, P, horM * 0.6);
    g.restore();
    const near = (th: number) => 0.1 + 0.05 * Math.sin(5 * th + 0.5) + 0.03 * Math.sin(11 * th + 3);
    ridge(near, '#5aa45a');
    // 丘の上の木
    g.fillStyle = '#3f8a47';
    for (let x = 0; x < P; x += 10 + rnd() * 14) {
      const y = horM - near((x / P) * Math.PI * 2) * horM;
      const r = horM * (0.02 + rnd() * 0.02);
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }

  private buildMini() {
    const maxW = 104 * this.dpr;
    const maxH = 92 * this.dpr;
    const pad = 8 * this.dpr;
    const bw = BOUNDS.x1 - BOUNDS.x0;
    const bh = BOUNDS.y1 - BOUNDS.y0;
    this.miniScale = Math.min((maxW - 2 * pad) / bw, (maxH - 2 * pad) / bh);
    this.miniW = Math.ceil(bw * this.miniScale + 2 * pad);
    this.miniH = Math.ceil(bh * this.miniScale + 2 * pad);
    const c = this.mini;
    c.width = this.miniW;
    c.height = this.miniH;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(30,50,40,0.45)';
    roundRect(g, 0, 0, this.miniW, this.miniH, 12 * this.dpr);
    g.fill();
    g.setTransform(this.miniScale, 0, 0, this.miniScale, pad - BOUNDS.x0 * this.miniScale, pad - BOUNDS.y0 * this.miniScale);
    const p = trackPath();
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 7 * this.dpr / this.miniScale;
    g.stroke(p);
    g.strokeStyle = '#70747f';
    g.lineWidth = 4 * this.dpr / this.miniScale;
    g.stroke(p);
    const st = pointAt(0, 0);
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(st.x, st.y, 4 * this.dpr / this.miniScale, 0, Math.PI * 2);
    g.fill();
  }

  private miniPos(x: number, y: number) {
    const pad = 8 * this.dpr;
    return { x: pad + (x - BOUNDS.x0) * this.miniScale, y: pad + (y - BOUNDS.y0) * this.miniScale };
  }

  /** Mode7 風に路面を描く */
  private drawGround(cam: { x: number; y: number; h: number }) {
    const { buf, gh, hor, f, tex } = this;
    const fx = Math.cos(cam.h);
    const fy = Math.sin(cam.h);
    const rx = -fy;
    const ry = fx;
    const td = tex.data;
    const tw = tex.w;
    const th = tex.h;
    const inv = tex.inv;
    const inv48 = 1 / 48;
    for (let y = hor + 1; y < gh; y++) {
      const z = (CAM_H * f) / (y - hor);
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
        let c = 0;
        if (tx >= 0 && ty >= 0 && tx < tw && ty < th) c = td[ty * tw + tx];
        if (c === 0) c = ((((wx * inv48 + 4096) | 0) ^ ((wy * inv48 + 4096) | 0)) & 1) === 0 ? GRASS1 : GRASS2;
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
    const horM = this.hor * sM;
    c.setTransform(1, 0, 0, 1, 0, 0);
    // 空と背景
    c.fillStyle = this.sky;
    c.fillRect(0, 0, W, horM + 2);
    const P = this.pano.width;
    let off = (W / 2 - fr.cam.h * f * sM) % P;
    if (off > 0) off -= P;
    for (let x = off; x < W; x += P) c.drawImage(this.pano, Math.round(x), 0);
    // 路面
    this.drawGround(fr.cam);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.ground, 0, 0, W, H);
    c.fillStyle = this.fog;
    c.fillRect(0, horM, W, H * 0.12);

    // スプライト(遠い順)
    const cam = fr.cam;
    const fx = Math.cos(cam.h);
    const fy = Math.sin(cam.h);
    const project = (x: number, y: number) => {
      const dx = x - cam.x;
      const dy = y - cam.y;
      const z = dx * fx + dy * fy;
      if (z < 4 || z > FAR) return null;
      const lat = -dx * fy + dy * fx;
      const k = f / z;
      const sx = (GW / 2 + lat * k) * sM;
      if (sx < -W * 0.6 || sx > W * 1.6) return null;
      return { sx, sy: (this.hor + CAM_H * k) * sM, u: k * sM, z };
    };
    const list: { z: number; d: () => void }[] = [];
    for (const d of DECOS) {
      const p = project(d.x, d.y);
      if (!p || p.z > 750) continue;
      list.push({ z: p.z, d: () => drawDeco(c, p.sx, p.sy, p.u * d.size, d.kind) });
    }
    for (const b of fr.boxes) {
      const p = project(b.x, b.y);
      if (!p || p.z > 700) continue;
      list.push({ z: p.z, d: () => drawBox(c, p.sx, p.sy, p.u, fr.t, b.n) });
    }
    for (const k of fr.carrots) {
      const p = project(k.x, k.y);
      if (!p || p.z > 650) continue;
      list.push({ z: p.z, d: () => drawCarrot(c, p.sx, p.sy, p.u, fr.t, k.n) });
    }
    for (const t of fr.traps) {
      const p = project(t.x, t.y);
      if (!p || p.z > 600) continue;
      list.push({ z: p.z + 2, d: () => drawHoney(c, p.sx, p.sy, p.u, Math.min(0.6, Math.max(0.12, CAM_H / p.z))) });
    }
    for (const a of fr.acorns) {
      const p = project(a.x, a.y);
      if (!p) continue;
      list.push({ z: p.z - 1, d: () => drawAcorn(c, p.sx, p.sy - a.hgt * p.u, p.u, fr.t) });
    }
    for (const k of fr.karts) {
      const p = project(k.x, k.y);
      if (!p || p.z > 900) continue;
      list.push({
        z: p.z - (k.me ? 0.5 : 0),
        d: () => {
          drawKart(c, p.sx, p.sy, (KART_W * p.u) / 100, k, fr.t);
          if (!k.me && p.u > 0.35 * sM) drawName(c, p.sx, p.sy - KART_W * 1.05 * p.u, k.name, k.color, Math.max(10, Math.min(15, p.u * 3)) * this.dpr);
        },
      });
    }
    list.sort((a, b) => b.z - a.z);
    for (const it of list) it.d();

    // スピード感(ダッシュ中の集中線)
    if (fr.speedFx > 0) {
      c.strokeStyle = `rgba(255,255,255,${0.5 * fr.speedFx})`;
      c.lineWidth = 2 * this.dpr;
      const cx = W / 2;
      const cy = horM + H * 0.08;
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        const r0 = W * (0.45 + Math.random() * 0.2);
        const r1 = r0 + W * 0.25;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.8);
        c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.8);
        c.stroke();
      }
    }
    this.drawHud(fr.hud);
  }

  private drawHud(h: Hud) {
    const c = this.ctx;
    const d = this.dpr;
    const W = this.W / d;
    const H = this.H / d;
    c.setTransform(d, 0, 0, d, 0, 0);
    // 順位
    if (h.rank > 0) {
      const color = h.rank === 1 ? '#ffd23f' : h.rank === 2 ? '#e3e9f0' : h.rank === 3 ? '#f0a36a' : '#ffffff';
      outlineText(c, String(h.rank), 14, 52, 50, color, 'left');
      outlineText(c, `位 /${h.n}`, 14 + (String(h.rank).length * 30), 50, 17, '#fff', 'left');
    }
    // 周回
    pill(c, 14, 62, 86, 26);
    c.fillStyle = '#fff';
    c.font = `bold 15px sans-serif`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(`LAP ${h.lap}/${h.laps}`, 24, 75.5);
    // 残り時間
    const sec = Math.max(0, Math.ceil(h.left / 1000));
    const ts = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    pill(c, W / 2 - 40, 10, 80, 30);
    c.fillStyle = sec <= 10 ? '#ff6b6b' : '#fff';
    c.font = `bold 18px sans-serif`;
    c.textAlign = 'center';
    c.fillText(`⏱ ${ts}`, W / 2, 26);
    // ミニマップ
    const mx = W - this.miniW / d - 10;
    const my = 10;
    c.drawImage(this.mini, mx, my, this.miniW / d, this.miniH / d);
    const sorted = [...h.dots].sort((a, b) => Number(a.me) - Number(b.me));
    for (const p of sorted) {
      const q = this.miniPos(p.x, p.y);
      c.beginPath();
      c.arc(mx + q.x / d, my + q.y / d, p.me ? 5.5 : 4, 0, Math.PI * 2);
      c.fillStyle = p.color;
      c.fill();
      c.lineWidth = p.me ? 2.5 : 1.5;
      c.strokeStyle = p.me ? '#fff' : 'rgba(0,0,0,0.6)';
      c.stroke();
    }
    if (h.watching) {
      pill(c, W / 2 - 90, 46, 180, 26);
      c.fillStyle = '#fff';
      c.font = 'bold 14px sans-serif';
      c.textAlign = 'center';
      c.fillText(`👀 ${h.watching} を観戦中`, W / 2, 59.5);
    }
    // ハンドルの目印
    const arrow = (x: number, on: boolean, dir: number) => {
      c.beginPath();
      c.arc(x, H - 50, 30, 0, Math.PI * 2);
      c.fillStyle = on ? 'rgba(255,210,63,0.75)' : 'rgba(255,255,255,0.22)';
      c.fill();
      c.beginPath();
      c.moveTo(x + dir * 11, H - 50);
      c.lineTo(x - dir * 7, H - 63);
      c.lineTo(x - dir * 7, H - 37);
      c.closePath();
      c.fillStyle = on ? '#3a2a20' : 'rgba(255,255,255,0.8)';
      c.fill();
    };
    if (!h.watching) {
      arrow(44, h.steerL, -1);
      arrow(W - 44, h.steerR, 1);
    }
    // メッセージ
    if (h.msg) {
      outlineText(c, h.msg, W / 2, H * 0.24, h.msg.length > 8 ? 30 : 40, '#ffd23f', 'center');
      if (h.sub) outlineText(c, h.sub, W / 2, H * 0.24 + 34, 18, '#fff', 'center');
    }
    if (h.count > 0) outlineText(c, String(h.count), W / 2, H * 0.42, 110, '#ff8a3d', 'center');
    else if (h.go) outlineText(c, 'GO!!', W / 2, H * 0.42, 90, '#4cd964', 'center');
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

function pill(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  c.fillStyle = 'rgba(20,30,40,0.55)';
  roundRect(c, x, y, w, h, h / 2);
  c.fill();
}

function outlineText(c: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign) {
  c.font = `900 ${size}px sans-serif`;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.lineJoin = 'round';
  c.lineWidth = Math.max(3, size / 7);
  c.strokeStyle = '#3a2a20';
  c.strokeText(s, x, y);
  c.fillStyle = color;
  c.fillText(s, x, y);
}

function drawName(c: CanvasRenderingContext2D, x: number, y: number, name: string, color: string, size: number) {
  c.font = `bold ${size}px sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const w = c.measureText(name).width + size;
  c.fillStyle = 'rgba(255,255,255,0.9)';
  roundRect(c, x - w / 2, y - size * 0.75, w, size * 1.5, size * 0.6);
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.5, size / 6);
  c.stroke();
  c.fillStyle = '#3a2a20';
  c.fillText(name, x, y + 1);
}

function shadow(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  c.fillStyle = 'rgba(0,0,0,0.22)';
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
}

function drawDeco(c: CanvasRenderingContext2D, x: number, y: number, u: number, kind: number) {
  if (u < 0.05) return;
  if (kind === 0) {
    shadow(c, x, y, 12 * u, 3 * u);
    c.fillStyle = '#8a5a33';
    c.fillRect(x - 2.5 * u, y - 14 * u, 5 * u, 14 * u);
    c.fillStyle = '#2f8a3e';
    c.beginPath();
    c.arc(x, y - 24 * u, 12 * u, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#4caf50';
    c.beginPath();
    c.arc(x - 4 * u, y - 28 * u, 6.5 * u, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 1) {
    shadow(c, x, y, 9 * u, 2.5 * u);
    c.fillStyle = '#7a4f2c';
    c.fillRect(x - 2 * u, y - 8 * u, 4 * u, 8 * u);
    for (let i = 0; i < 3; i++) {
      const by = y - (6 + i * 10) * u;
      const w = (12 - i * 3) * u;
      c.fillStyle = i % 2 ? '#2f7d48' : '#24683c';
      c.beginPath();
      c.moveTo(x - w, by);
      c.lineTo(x, by - 16 * u);
      c.lineTo(x + w, by);
      c.closePath();
      c.fill();
    }
  } else {
    shadow(c, x, y, 10 * u, 2.5 * u);
    c.fillStyle = '#3f9b48';
    c.beginPath();
    c.ellipse(x, y - 4 * u, 10 * u, 6 * u, 0, Math.PI, 0);
    c.fill();
    c.fillStyle = '#ff8fb8';
    for (const [dx, dy] of [
      [-5, -5],
      [1, -8],
      [6, -4],
    ]) {
      c.beginPath();
      c.arc(x + dx * u, y + dy * u, 1.6 * u, 0, Math.PI * 2);
      c.fill();
    }
  }
}

/** アイテムカプセル(上半分が色の変わるガラス玉) */
function drawBox(c: CanvasRenderingContext2D, x: number, y: number, u: number, t: number, n: number) {
  const r = 5.5 * u;
  const cy = y - (8 + Math.sin(t * 3 + n) * 1.5) * u;
  shadow(c, x, y, r * 0.9, r * 0.25);
  const hue = (t * 100 + n * 40) % 360;
  c.save();
  c.beginPath();
  c.arc(x, cy, r, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = `hsl(${hue},85%,62%)`;
  c.fillRect(x - r, cy - r, 2 * r, r);
  c.fillStyle = '#fdfdfd';
  c.fillRect(x - r, cy, 2 * r, r);
  c.fillStyle = 'rgba(0,0,0,0.12)';
  c.fillRect(x - r, cy - r * 0.08, 2 * r, r * 0.16);
  c.restore();
  c.lineWidth = Math.max(1, u * 0.7);
  c.strokeStyle = 'rgba(60,40,30,0.8)';
  c.beginPath();
  c.arc(x, cy, r, 0, Math.PI * 2);
  c.stroke();
  // キラッ
  c.fillStyle = '#fff';
  const s = r * 0.45;
  const sx = x - r * 0.35;
  const sy = cy - r * 0.4;
  c.beginPath();
  c.moveTo(sx, sy - s);
  c.quadraticCurveTo(sx, sy, sx + s, sy);
  c.quadraticCurveTo(sx, sy, sx, sy + s);
  c.quadraticCurveTo(sx, sy, sx - s, sy);
  c.quadraticCurveTo(sx, sy, sx, sy - s);
  c.fill();
}

/** コースに立っているにんじん */
function drawCarrot(c: CanvasRenderingContext2D, x: number, y: number, u: number, t: number, n: number) {
  const bob = (2 + Math.sin(t * 4 + n) * 1.2) * u;
  shadow(c, x, y, 4.5 * u, 1.3 * u);
  c.save();
  c.translate(x, y - bob);
  c.rotate(Math.sin(t * 3 + n) * 0.12);
  // 葉っぱ
  c.fillStyle = '#3fa34d';
  for (const a of [-0.5, 0, 0.5]) {
    c.save();
    c.translate(0, -13 * u);
    c.rotate(a);
    c.beginPath();
    c.ellipse(0, -3.5 * u, 1.5 * u, 4 * u, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  // 本体
  c.beginPath();
  c.moveTo(-3.6 * u, -12.5 * u);
  c.quadraticCurveTo(0, -14.5 * u, 3.6 * u, -12.5 * u);
  c.lineTo(0.6 * u, 0);
  c.quadraticCurveTo(0, 0.8 * u, -0.6 * u, 0);
  c.closePath();
  c.fillStyle = '#ff8a1f';
  c.fill();
  c.lineWidth = Math.max(1, 0.6 * u);
  c.strokeStyle = '#c45a00';
  c.stroke();
  c.beginPath();
  c.moveTo(-2.2 * u, -9 * u);
  c.lineTo(-0.6 * u, -8.6 * u);
  c.moveTo(1.8 * u, -5.5 * u);
  c.lineTo(0.3 * u, -5.2 * u);
  c.stroke();
  // キラッ
  if (Math.sin(t * 5 + n * 2) > 0.6) {
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(-1.6 * u, -11 * u, 0.9 * u, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function drawHoney(c: CanvasRenderingContext2D, x: number, y: number, u: number, flat: number) {
  const rx = 9 * u;
  const ry = rx * flat;
  c.fillStyle = '#c97a06';
  c.beginPath();
  c.ellipse(x, y, rx * 1.05, ry * 1.1, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#f5a623';
  c.beginPath();
  c.ellipse(x, y - ry * 0.08, rx * 0.95, ry, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(255,240,170,0.85)';
  c.beginPath();
  c.ellipse(x - rx * 0.35, y - ry * 0.35, rx * 0.3, ry * 0.25, 0, 0, Math.PI * 2);
  c.fill();
}

function drawAcorn(c: CanvasRenderingContext2D, x: number, y: number, u: number, t: number) {
  const r = 3.6 * u;
  c.save();
  c.translate(x, y);
  c.rotate(t * 12);
  c.fillStyle = '#b8742f';
  c.beginPath();
  c.ellipse(0, r * 0.2, r * 0.85, r, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#6b4423';
  c.beginPath();
  c.ellipse(0, -r * 0.4, r, r * 0.55, 0, Math.PI, 0);
  c.fill();
  c.fillRect(-r * 0.12, -r * 1.2, r * 0.24, r * 0.4);
  c.restore();
}

function darken(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * k);
  const g = Math.round(((n >> 8) & 255) * k);
  const b = Math.round((n & 255) * k);
  return `rgb(${r},${g},${b})`;
}

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  roundRect(c, x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
}

/** カートを後ろから見た絵。s は「カート幅100」あたりの px */
function drawKart(c: CanvasRenderingContext2D, x: number, y: number, s: number, k: KartView, t: number) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  shadow(c, 0, -2, 60, 11);
  const bounce = k.offroad ? Math.abs(Math.sin(t * 30)) * 3 : Math.sin(t * 18) * 0.6;
  c.translate(0, -bounce);
  if (k.spin) {
    c.translate(0, -40);
    c.rotate(k.spin);
    c.translate(0, 40);
  }
  c.rotate(k.lean * 0.07);
  const dark = darken(k.color, 0.7);
  // 前輪(奥にちょっと見える)
  rr(c, -52, -56, 16, 18, 4, '#2b2b2b');
  rr(c, 36, -56, 16, 18, 4, '#2b2b2b');
  // 車体
  c.beginPath();
  c.moveTo(-46, -12);
  c.lineTo(-38, -48);
  c.quadraticCurveTo(0, -60, 38, -48);
  c.lineTo(46, -12);
  c.closePath();
  c.fillStyle = k.color;
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = dark;
  c.stroke();
  // ライン
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.fillRect(-40, -34, 80, 5);
  // バンパー
  rr(c, -48, -19, 96, 13, 6, '#3b3b46');
  // マフラー
  for (const px of [-17, 17]) {
    c.fillStyle = '#a0a6ad';
    c.beginPath();
    c.arc(px, -17, 5.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#333';
    c.beginPath();
    c.arc(px, -17, 3, 0, Math.PI * 2);
    c.fill();
  }
  // シート
  rr(c, -22, -70, 44, 28, 9, dark);
  // 体
  c.fillStyle = k.color;
  c.beginPath();
  c.ellipse(k.lean * 2, -66, 21, 13, 0, Math.PI, 0);
  c.fill();
  // 頭
  if (k.img && k.img.complete && k.img.naturalWidth > 0) c.drawImage(k.img, -29 + k.lean * 5, -122, 58, 58);
  else {
    c.fillStyle = k.color;
    c.beginPath();
    c.arc(k.lean * 5, -92, 24, 0, Math.PI * 2);
    c.fill();
  }
  // 後輪
  const tread = (t * Math.max(0, k.v) * 0.4) % 8;
  for (const wx of [-62, 38]) {
    rr(c, wx, -38, 24, 36, 7, '#222');
    c.strokeStyle = '#444';
    c.lineWidth = 2;
    for (let yy = -36 + tread; yy < -4; yy += 8) {
      c.beginPath();
      c.moveTo(wx + 3, yy);
      c.lineTo(wx + 21, yy);
      c.stroke();
    }
  }
  // ダッシュの炎
  if (k.boost) {
    for (const px of [-17, 17]) {
      const fl = 8 + Math.random() * 6;
      c.fillStyle = 'rgba(255,120,40,0.9)';
      c.beginPath();
      c.ellipse(px, -12, fl * 0.8, fl, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(255,240,150,0.95)';
      c.beginPath();
      c.ellipse(px, -14, fl * 0.4, fl * 0.55, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
  // 砂ぼこり
  if (k.offroad && k.v > 20) {
    c.fillStyle = 'rgba(200,170,110,0.7)';
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      c.beginPath();
      c.arc(side * (50 + Math.random() * 20), -4 - Math.random() * 18, 4 + Math.random() * 5, 0, Math.PI * 2);
      c.fill();
    }
  }
  // ドリフトの火花
  if (k.sparks) {
    c.strokeStyle = k.sparks === 2 ? '#ffa726' : '#5ad1ff';
    c.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1;
      const bx = side * 50;
      const a = -Math.PI / 2 + side * (0.4 + Math.random() * 1.0);
      const len = 8 + Math.random() * 14;
      c.beginPath();
      c.moveTo(bx, -2);
      c.lineTo(bx + Math.cos(a) * len, -2 + Math.sin(a) * len);
      c.stroke();
    }
  }
  // バリア
  if (k.shield) {
    c.fillStyle = 'rgba(170,225,255,0.22)';
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, -60, 74, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(255,190,240,0.7)';
    c.beginPath();
    c.arc(0, -60, 64, Math.PI * 1.1, Math.PI * 1.45);
    c.stroke();
  }
  c.restore();
}
