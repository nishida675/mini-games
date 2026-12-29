import { type Hole, type Surf, surfAt } from './course';

/**
 * ボールの物理(各端末で計算する)。単位はヤード・秒。
 */

export type ClubId = 'driver' | 'iron' | 'wedge' | 'putter';

export interface Club {
  id: ClubId;
  name: string;
  short: string;
  /** 平らな場所・無風・フルパワーでの飛距離(キャリー) */
  carry: number;
  /** 打ち出し角(度) */
  loft: number;
  /** 曲がりやすさ */
  curve: number;
}

export const CLUBS: Record<ClubId, Club> = {
  driver: { id: 'driver', name: 'ドライバー', short: '1W', carry: 225, loft: 13, curve: 1 },
  iron: { id: 'iron', name: 'アイアン', short: '7I', carry: 155, loft: 24, curve: 0.8 },
  wedge: { id: 'wedge', name: 'ウェッジ', short: 'PW', carry: 90, loft: 45, curve: 0.55 },
  putter: { id: 'putter', name: 'パター', short: 'PT', carry: 0, loft: 0, curve: 0 },
};
export const CLUB_ORDER: ClubId[] = ['driver', 'iron', 'wedge', 'putter'];

export const G = 20;

/** 地面の種類ごとの性質 */
const SURF: Record<Surf, { decel: number; keep: number; bounce: number; power: number }> = {
  tee: { decel: 14, keep: 0.28, bounce: 0.3, power: 1 },
  fair: { decel: 14, keep: 0.28, bounce: 0.3, power: 1 },
  rough: { decel: 34, keep: 0.12, bounce: 0.15, power: 0.82 },
  bunker: { decel: 90, keep: 0.03, bounce: 0.02, power: 0.6 },
  green: { decel: 4.2, keep: 0.22, bounce: 0.25, power: 1 },
  water: { decel: 999, keep: 0, bounce: 0, power: 1 },
  ob: { decel: 30, keep: 0.12, bounce: 0.15, power: 1 },
};
export const GREEN_DECEL = SURF.green.decel;

/** その場所から打つときの飛距離の倍率(ラフ・バンカーは飛びにくい) */
export const liePower = (s: Surf, club: ClubId) => (club === 'wedge' && s === 'bunker' ? 0.85 : club === 'putter' ? 1 : SURF[s].power);

/** ピンまでの距離とライからクラブを選ぶ */
export function autoClub(dist: number, lie: Surf, onGreenish: boolean): ClubId {
  if (lie === 'green' || (onGreenish && dist < 18 && lie !== 'bunker')) return 'putter';
  if (dist > 175 && (lie === 'tee' || lie === 'fair')) return 'driver';
  if (dist > 175) return 'iron';
  if (dist > 98 / (lie === 'rough' ? 0.82 : 1)) return 'iron';
  return 'wedge';
}

/** パターの最大距離(ピンまでの距離に合わせる) */
export const puttRange = (dist: number) => Math.max(5, Math.min(40, dist * 1.45 + 2));

/* ---------- ショットゲージ ---------- */

/** ゲージの位置は -IMPACT_W 〜 1。0 より左がインパクトゾーン */
export const IMPACT_W = 0.16;
/** スイートスポット(インパクトゾーンのまんなか) */
export const SWEET = -0.08;
export const GAUGE_SPEED = 0.85; // 1秒で進む量
const PUTT_SPEED = 0.7;

/** 1回目のタップまで: 0 → 1 → (止まらずに戻ってくる) */
export function gaugeUp(ms: number): { pos: number; auto: boolean } {
  const p = (ms / 1000) * GAUGE_SPEED;
  if (p <= 1) return { pos: p, auto: false };
  return { pos: 1, auto: true };
}

/** 1回目のタップの後: そこから左へ戻る(速くなる) */
export function gaugeBack(from: number, ms: number): number {
  return from - (ms / 1000) * GAUGE_SPEED * 1.15;
}

/** パターのゲージ(往復する) */
export function puttGauge(ms: number): number {
  const p = ((ms / 1000) * PUTT_SPEED) % 2;
  return p <= 1 ? p : 2 - p;
}

export type Tier = 'nice' | 'good' | 'slice' | 'hook' | 'miss';
export const TIER_LABEL: Record<Tier, string> = {
  nice: 'ナイスショット!',
  good: 'グッド!',
  slice: 'スライス…',
  hook: 'フック…',
  miss: 'ミスショット…',
};

/** 2回目のタップの位置から正確さ(-1〜1。+ はスライス = 右へ曲がる) */
export function accuracy(pos: number | null): { acc: number; tier: Tier } {
  if (pos === null) return { acc: Math.random() < 0.5 ? -1 : 1, tier: 'miss' };
  const dev = pos - SWEET; // + は早すぎ(右よりで押した)
  const ad = Math.abs(dev);
  if (ad <= 0.014) return { acc: 0, tier: 'nice' };
  const acc = Math.max(-1, Math.min(1, dev / 0.08));
  if (ad <= 0.035) return { acc: acc * 0.5, tier: 'good' };
  if (ad > 0.08) return { acc: Math.sign(dev), tier: 'miss' };
  return { acc, tier: dev > 0 ? 'slice' : 'hook' };
}

/* ---------- ボール ---------- */

export interface Wind {
  /** 吹いていく向き(rad) */
  d: number;
  /** 強さ(m) */
  s: number;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 0:止まっている 1:飛んでいる 2:転がっている */
  mode: 0 | 1 | 2;
  /** 横に曲がる加速度 */
  sx: number;
  sy: number;
  bounces: number;
  /** 飛ぶ前の位置 */
  fromX: number;
  fromY: number;
  /** 最後に通った乾いた地面(池・OBのとき戻す場所) */
  safeX: number;
  safeY: number;
  /** 結果 */
  holed: boolean;
  pen: Surf | null;
  /** 飛んだ時間 */
  t: number;
  putt: boolean;
}

export function newBall(x: number, y: number): Ball {
  return { x, y, z: 0, vx: 0, vy: 0, vz: 0, mode: 0, sx: 0, sy: 0, bounces: 0, fromX: x, fromY: y, safeX: x, safeY: y, holed: false, pen: null, t: 0, putt: false };
}

export type SimEvent = 'land' | 'bunker' | 'splash' | 'ob' | 'cup' | 'lip' | 'stop';

const CUP_R = 0.42;

/** 打つ。power 0〜1、acc -1〜1 */
export function strike(b: Ball, h: Hole, club: ClubId, heading: number, power: number, acc: number, lie: Surf) {
  b.fromX = b.x;
  b.fromY = b.y;
  b.safeX = b.x;
  b.safeY = b.y;
  b.holed = false;
  b.pen = null;
  b.bounces = 0;
  b.t = 0;
  const c = CLUBS[club];
  if (club === 'putter') {
    const dist = Math.hypot(h.pin.x - b.x, h.pin.y - b.y);
    const R = puttRange(dist) * Math.max(0.02, power);
    const decel = GREEN_DECEL;
    const v = Math.sqrt(2 * decel * R);
    const hh = heading + acc * 0.02;
    b.vx = Math.cos(hh) * v;
    b.vy = Math.sin(hh) * v;
    b.vz = 0;
    b.sx = 0;
    b.sy = 0;
    b.mode = 2;
    b.putt = true;
    return;
  }
  b.putt = false;
  const carry = c.carry * Math.max(0.05, power) * liePower(lie, club);
  const th = (c.loft * Math.PI) / 180;
  const v = Math.sqrt((carry * G) / Math.sin(2 * th));
  const hh = heading + acc * 0.045 * c.curve;
  const vh = v * Math.cos(th);
  b.vx = Math.cos(hh) * vh;
  b.vy = Math.sin(hh) * vh;
  b.vz = v * Math.sin(th);
  // スライス(+)は右へ。右 = (-sin, cos)
  const k = acc * Math.abs(acc) * 13 * c.curve + acc * 3 * c.curve;
  b.sx = -Math.sin(heading) * k;
  b.sy = Math.cos(heading) * k;
  b.mode = 1;
}

/** 1ステップ進める。イベントを返す */
export function step(b: Ball, h: Hole, wind: Wind, dt: number, emit: (e: SimEvent) => void) {
  if (b.mode === 0) return;
  b.t += dt;
  if (b.mode === 1) {
    const wa = wind.s * 0.75;
    b.vx += (Math.cos(wind.d) * wa + b.sx) * dt;
    b.vy += (Math.sin(wind.d) * wa + b.sy) * dt;
    b.vz -= G * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.z <= 0) {
      b.z = 0;
      const s = surfAt(h, b.x, b.y);
      // 直接カップイン
      if (Math.hypot(b.x - h.pin.x, b.y - h.pin.y) < CUP_R * 0.8) {
        finishCup(b, h);
        emit('cup');
        return;
      }
      if (s === 'water' || s === 'ob') {
        b.pen = s;
        b.mode = 0;
        b.vx = b.vy = b.vz = 0;
        emit(s === 'water' ? 'splash' : 'ob');
        return;
      }
      const p = SURF[s];
      b.safeX = b.x;
      b.safeY = b.y;
      b.bounces++;
      b.sx = 0;
      b.sy = 0;
      emit(s === 'bunker' ? 'bunker' : 'land');
      if (b.bounces === 1) {
        b.vx *= p.keep * 1.6;
        b.vy *= p.keep * 1.6;
        b.vz = Math.abs(b.vz) * p.bounce;
      } else {
        b.vx *= 0.75;
        b.vy *= 0.75;
        b.vz = Math.abs(b.vz) * p.bounce * 0.5;
      }
      if (b.vz < 1.2) {
        b.vz = 0;
        b.mode = 2;
      }
    }
    return;
  }
  // 転がる
  const s = surfAt(h, b.x, b.y);
  if (s === 'water' || s === 'ob') {
    b.pen = s;
    b.mode = 0;
    b.vx = b.vy = 0;
    emit(s === 'water' ? 'splash' : 'ob');
    return;
  }
  if (s !== 'bunker') {
    b.safeX = b.x;
    b.safeY = b.y;
  }
  const p = SURF[s];
  // パターはグリーンまわり(カラー)では少し重いだけ
  const decel = b.putt && (s === 'fair' || s === 'tee') ? GREEN_DECEL * 1.5 : p.decel;
  if (s === 'green') {
    b.vx += h.slope.x * dt;
    b.vy += h.slope.y * dt;
  }
  const sp = Math.hypot(b.vx, b.vy);
  const nsp = Math.max(0, sp - decel * dt);
  if (sp > 0) {
    b.vx *= nsp / sp;
    b.vy *= nsp / sp;
  }
  const ox = b.x;
  const oy = b.y;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  // カップ(通り道に近く、遅ければ入る)
  const d = segDist(ox, oy, b.x, b.y, h.pin.x, h.pin.y);
  if (d < CUP_R) {
    if (nsp < 7.5) {
      finishCup(b, h);
      emit('cup');
      return;
    }
    if (d < CUP_R * 0.5) {
      // 速すぎてカップをけられた
      b.vx *= 0.7;
      b.vy *= 0.7;
      emit('lip');
    }
  }
  if (nsp < 0.35) {
    b.vx = b.vy = 0;
    b.mode = 0;
    emit('stop');
  }
}

function finishCup(b: Ball, h: Hole) {
  b.x = h.pin.x;
  b.y = h.pin.y;
  b.z = 0;
  b.vx = b.vy = b.vz = 0;
  b.mode = 0;
  b.holed = true;
}

function segDist(ax: number, ay: number, bx: number, by: number, px: number, py: number) {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}

/** 池・OB のときに打ち直す場所(入ったところの手前) */
export function dropPoint(b: Ball, h: Hole): { x: number; y: number } {
  // 最後の乾いた地面から、飛んできた向きにさかのぼって安全な場所を探す
  let x = b.safeX;
  let y = b.safeY;
  if (b.pen === 'water' || b.pen === 'ob') {
    const dx = b.fromX - b.x;
    const dy = b.fromY - b.y;
    const L = Math.hypot(dx, dy) || 1;
    for (let d = 3; d < L; d += 1.5) {
      const px = b.x + (dx / L) * d;
      const py = b.y + (dy / L) * d;
      const s = surfAt(h, px, py);
      if (s !== 'water' && s !== 'ob') {
        const px2 = b.x + (dx / L) * Math.min(L, d + 3);
        const py2 = b.y + (dy / L) * Math.min(L, d + 3);
        const s2 = surfAt(h, px2, py2);
        if (s2 !== 'water' && s2 !== 'ob') return { x: px2, y: py2 };
        return { x: px, y: py };
      }
    }
    x = b.fromX;
    y = b.fromY;
  }
  return { x, y };
}

/** 今の場所から入るまでの予想(時間切れのときの点数に使う) */
export function estimateLeft(dist: number): number {
  if (dist <= 1) return 1;
  if (dist < 20) return 2;
  if (dist < 110) return 3;
  if (dist < 230) return 4;
  return 5;
}
