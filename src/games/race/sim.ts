import { BOXES, CARROTS, CURB, HW, L, WALL, gridPos, pointAt, project } from './track';

/** 各端末で動かす自分のカートの物理とアイテム */

export type ItemId = 'carrot' | 'carrot3' | 'acorn' | 'honey' | 'bubble';

export const ITEM_NAME: Record<ItemId, string> = {
  carrot: 'ロケットにんじん',
  carrot3: 'にんじん×3',
  acorn: 'ねらいどんぐり',
  honey: 'ねばねばはちみつ',
  bubble: 'シャボンバリア',
};

export const MAXV = 150;
const OFFV = 62;
const BOOSTV = 215;
const ACC = 95;
const TURN = 1.85;

export type SimEvent = 'carrot' | 'slip' | 'boost' | 'box' | 'item' | 'roll' | 'hit' | 'splat' | 'shield' | 'pop' | 'bump' | 'wall' | 'lap' | 'final' | 'goal' | 'drift1' | 'drift2' | 'throw' | 'trap';

export interface RivalPos {
  id: string;
  x: number;
  y: number;
  v: number;
  p: number;
}

/** 体当たりのクールダウン(同じ相手には数秒あける) */
export const BUMP_CD = 2500;

export class Kart {
  x: number;
  y: number;
  h: number;
  v = 0;
  steer = 0;
  progress: number;
  hint = -1;
  lat = 0;
  offroad = false;
  boostUntil = 0;
  spinUntil = 0;
  slowUntil = 0;
  shieldUntil = 0;
  /** ドリフトの溜め(秒) */
  drift = 0;
  driftDir = 0;
  item: ItemId | null = null;
  count = 0;
  rollUntil = 0;
  rollItem: ItemId | null = null;
  finished = false;
  frozen = false;
  boxHidden: Record<number, number> = {};
  done = new Set<number>();
  lastWall = 0;
  laps: number;
  /** このフレームで自分がぶつけた相手(強く弾いたら hard) */
  bumps: { id: string; hard: boolean }[] = [];
  bumpCd: Record<string, number> = {};
  constructor(gridIndex: number, laps: number) {
    const g = gridPos(gridIndex);
    this.x = g.x;
    this.y = g.y;
    this.h = g.h;
    this.progress = g.s;
    this.laps = laps;
    this.hint = project(g.x, g.y).i;
  }

  get lap() {
    return Math.max(1, Math.min(this.laps, Math.floor(this.progress / L) + 1));
  }

  flags(t: number) {
    return (t < this.shieldUntil ? 1 : 0) | (t < this.boostUntil ? 2 : 0) | (t < this.spinUntil ? 4 : 0);
  }

  /**
   * 1フレーム進める。input: -1〜1 のハンドル。auto なら中心線を自動で走る(ゴール後など)
   */
  step(dt: number, input: number, t: number, auto: boolean, rivals: RivalPos[], emit: (e: SimEvent) => void) {
    if (this.frozen) {
      this.v *= Math.exp(-2.5 * dt);
    }
    const spin = t < this.spinUntil;
    const pr0 = project(this.x, this.y, this.hint);
    if (auto) {
      const target = pointAt(pr0.s + 55, 0);
      let d = Math.atan2(target.y - this.y, target.x - this.x) - this.h;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      input = Math.max(-1, Math.min(1, d * 2.5));
    }
    const ds = input - this.steer;
    this.steer += Math.max(-dt * 6, Math.min(dt * 6, ds));
    if (Math.abs(input) < 0.05 && Math.abs(this.steer) < 0.05) this.steer = 0;

    // 最高速
    this.offroad = Math.abs(pr0.lat) > HW + CURB;
    let max = this.offroad ? OFFV : MAXV;
    const boosting = t < this.boostUntil;
    if (boosting) max = this.offroad ? MAXV : BOOSTV;
    if (t < this.slowUntil) max *= 0.45;
    if (this.frozen) max = 0;
    if (spin) this.v *= Math.exp(-2.2 * dt);
    else if (this.v < max) this.v = Math.min(max, this.v + (boosting ? ACC * 3 : ACC) * dt);
    else this.v = Math.max(max, this.v - (this.v - max) * 2.2 * dt - 4 * dt);

    // ドリフト(大きく曲がり続けると溜まって、離すとダッシュ)
    const hard = !auto && !spin && Math.abs(this.steer) > 0.8 && this.v > MAXV * 0.7 && !this.offroad;
    const dir = Math.sign(this.steer);
    if (hard && (this.driftDir === 0 || this.driftDir === dir)) {
      const before = this.drift;
      this.drift += dt;
      this.driftDir = dir;
      if (before < 0.7 && this.drift >= 0.7) emit('drift1');
      if (before < 1.5 && this.drift >= 1.5) emit('drift2');
    } else if (this.drift > 0) {
      if (this.drift >= 1.5) this.boost(t, 1000, emit);
      else if (this.drift >= 0.7) this.boost(t, 500, emit);
      this.drift = 0;
      this.driftDir = 0;
    }

    const steerEff = spin ? 0 : this.steer;
    const grip = Math.min(1, this.v / 45);
    this.h += steerEff * TURN * grip * (this.drift > 0 ? 1.2 : 1) * dt;

    this.x += Math.cos(this.h) * this.v * dt;
    this.y += Math.sin(this.h) * this.v * dt;

    // ほかのカートとぶつかる(速いほう・ダッシュ中のほうが相手をスリップさせる)
    this.bumps = [];
    for (const r of rivals) {
      const dx = this.x - r.x;
      const dy = this.y - r.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01 && d < 10) {
        const push = (10 - d) * 0.6;
        this.x += (dx / d) * push;
        this.y += (dy / d) * push;
        if (spin || this.finished || this.frozen) continue;
        const boostingNow = t < this.boostUntil;
        const iAmBumper = boostingNow || this.v > r.v + 6 || (Math.abs(this.v - r.v) <= 6 && this.progress < r.p);
        if (iAmBumper && (this.bumpCd[r.id] ?? 0) <= t) {
          this.bumpCd[r.id] = t + BUMP_CD;
          this.bumps.push({ id: r.id, hard: boostingNow });
          this.v *= boostingNow ? 0.95 : 0.85;
          emit('bump');
        } else if (t - this.lastWall > 400) {
          this.lastWall = t;
          this.v *= 0.97;
        }
      }
    }

    let pr = project(this.x, this.y, pr0.i);
    // 柵
    if (Math.abs(pr.lat) > WALL) {
      const p = pointAt(pr.s, Math.sign(pr.lat) * (WALL - 0.5));
      this.x = p.x;
      this.y = p.y;
      let d = p.h - this.h;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.h += d * 0.25;
      if (t - this.lastWall > 300) {
        this.v *= 0.72;
        emit('wall');
      }
      this.lastWall = t;
      pr = project(this.x, this.y, pr.i);
    }
    this.hint = pr.i;
    this.lat = pr.lat;

    // 進み具合(周回をつないで連続にする)
    const before = this.progress;
    const prevS = ((before % L) + L) % L;
    let delta = pr.s - prevS;
    if (delta < -L / 2) delta += L;
    if (delta > L / 2) delta -= L;
    this.progress += delta;
    const lapBefore = Math.floor(before / L);
    const lapNow = Math.floor(this.progress / L);
    if (!this.finished && lapNow > lapBefore && lapNow >= 1 && lapNow * L > this.maxLapProgress) {
      this.maxLapProgress = lapNow * L;
      if (lapNow >= this.laps) {
        this.finished = true;
        emit('goal');
      } else if (lapNow === this.laps - 1) emit('final');
      else emit('lap');
    }

  }

  maxLapProgress = 0;

  boost(t: number, ms: number, emit: (e: SimEvent) => void) {
    this.boostUntil = Math.max(this.boostUntil, t + ms);
    this.v = Math.max(this.v, MAXV * 1.05);
    emit('boost');
  }

  /** アイテムカプセル・にんじんとの当たり判定 */
  checkBoxes(t: number, rank: number, n: number, emit: (e: SimEvent) => void) {
    for (const b of CARROTS) {
      if ((this.boxHidden[b.n] ?? 0) > t) continue;
      const dx = b.x - this.x;
      const dy = b.y - this.y;
      if (dx * dx + dy * dy < 11 * 11) {
        this.boxHidden[b.n] = t + 3500;
        emit('carrot');
        this.boost(t, 1100, () => {});
      }
    }
    for (const b of BOXES) {
      if ((this.boxHidden[b.n] ?? 0) > t) continue;
      const dx = b.x - this.x;
      const dy = b.y - this.y;
      if (dx * dx + dy * dy < 13 * 13) {
        this.boxHidden[b.n] = t + 2500;
        emit('box');
        if (!this.item && !this.rollItem) {
          this.rollItem = rollItem(rank, n);
          this.rollUntil = t + 1100;
        }
      }
    }
    if (this.rollItem && t >= this.rollUntil) {
      this.item = this.rollItem;
      this.count = this.item === 'carrot3' ? 3 : 1;
      this.rollItem = null;
      emit('item');
    }
  }

  /** 攻撃を受ける(バリアがあれば消えるだけ)。当たったら true */
  takeHit(t: number, kind: 'acorn' | 'honey' | 'bump' | 'bumpHard', emit: (e: SimEvent) => void): boolean {
    if (t < this.shieldUntil) {
      this.shieldUntil = 0;
      emit('pop');
      return false;
    }
    if (kind === 'acorn') {
      this.spinUntil = t + 1100;
      this.v *= 0.4;
      emit('hit');
    } else if (kind === 'bump' || kind === 'bumpHard') {
      // スリップしてくるくる(ハンドルが効かない)
      const hard = kind === 'bumpHard';
      this.spinUntil = Math.max(this.spinUntil, t + (hard ? 1300 : 900));
      this.v *= hard ? 0.3 : 0.5;
      emit('slip');
    } else {
      this.slowUntil = t + 1400;
      this.spinUntil = t + 500;
      this.v *= 0.5;
      emit('splat');
    }
    this.drift = 0;
    this.driftDir = 0;
    return true;
  }

  /** アイテムを使う。外に知らせることがあれば返す */
  useItem(t: number, emit: (e: SimEvent) => void): 'throw' | { x: number; y: number } | null {
    const it = this.item;
    if (!it || this.frozen) return null;
    this.count--;
    if (this.count <= 0) {
      this.item = null;
      this.count = 0;
    }
    switch (it) {
      case 'carrot':
      case 'carrot3':
        this.boost(t, 1300, emit);
        return null;
      case 'bubble':
        this.shieldUntil = t + 9000;
        emit('shield');
        return null;
      case 'acorn':
        emit('throw');
        return 'throw';
      case 'honey':
        emit('trap');
        return { x: this.x - Math.cos(this.h) * 15, y: this.y - Math.sin(this.h) * 15 };
    }
  }
}

/** 順位が下ほどいいアイテムが出やすい */
export function rollItem(rank: number, n: number, rnd: () => number = Math.random): ItemId {
  const q = n <= 1 ? 0 : (rank - 1) / (n - 1); // 0=1位 1=最下位
  const w: [ItemId, number][] = [
    ['carrot', 18 + 12 * q],
    ['carrot3', 2 + 38 * q],
    ['acorn', rank === 1 ? 6 : 30],
    ['honey', 36 - 30 * q],
    ['bubble', 26 - 14 * q],
  ];
  const sum = w.reduce((a, [, x]) => a + x, 0);
  let r = rnd() * sum;
  for (const [id, x] of w) {
    r -= x;
    if (r < 0) return id;
  }
  return 'carrot';
}
