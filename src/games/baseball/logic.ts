import type { GameMode } from '../../types';

/**
 * ホームラン対決のルール部分(ホスト・各端末の両方で使う計算)
 * 座標の「ゾーン単位」: ストライクゾーンの中心が (0,0)、端が ±1。y は下向きが正。
 */

export type PitchType = 'fast' | 'curve' | 'fork' | 'slow';

export const PITCH_TYPES: PitchType[] = ['fast', 'curve', 'fork', 'slow'];

export const PITCH_INFO: Record<PitchType, { name: string; icon: string; base: number; range: number; bx: number; by: number; kmh: [number, number] }> = {
  // base/range: 届くまでの時間(ms)。速いスワイプほど短い。bx/by: 終盤の変化量(ゾーン単位)
  fast: { name: 'ストレート', icon: '⚡', base: 560, range: 300, bx: 0, by: -0.12, kmh: [128, 158] },
  curve: { name: 'カーブ', icon: '↪', base: 820, range: 260, bx: 1.0, by: 0.3, kmh: [98, 122] },
  fork: { name: 'フォーク', icon: '⤵', base: 680, range: 260, bx: 0, by: 1.05, kmh: [115, 142] },
  slow: { name: 'スロー', icon: '🐢', base: 1080, range: 240, bx: -0.15, by: 0.4, kmh: [78, 98] },
};

/** コース: 0〜8 がストライクゾーン3×3(左上から)、9 高め 10 低め 11 左 12 右(ボール球) */
export const ZONES: [number, number][] = [
  [-0.67, -0.67],
  [0, -0.67],
  [0.67, -0.67],
  [-0.67, 0],
  [0, 0],
  [0.67, 0],
  [-0.67, 0.67],
  [0, 0.67],
  [0.67, 0.67],
  [0, -1.62],
  [0, 1.62],
  [-1.68, 0],
  [1.68, 0],
];

export const inZone = (x: number, y: number) => Math.abs(x) <= 1.08 && Math.abs(y) <= 1.08;

export interface Pitch {
  n: number;
  type: PitchType;
  /** ホームベース上で通過する位置(ゾーン単位) */
  x: number;
  y: number;
  power: number;
  /** ゲージの結果 */
  tier: Tier;
  /** リリースからベース到達までの時間(ms) */
  flight: number;
  kmh: number;
  strike: boolean;
  auto: boolean;
}

/** 投球モーションの時間(受け取ってからボールが手を離れるまで) */
export const WINDUP = 700;

export type Res = 'hr' | 'hit' | 'out' | 'foul' | 'miss' | 'take';
export type Kind = 'hr' | 'hit' | 'out' | 'foul' | 'whiff' | 'k' | 'strike' | 'ball' | 'walk' | 'free';

export interface Last {
  n: number;
  kind: Kind;
  dir: number;
  runs: number;
  call: string;
  /** スイングしたときのミートゾーンの位置(観戦表示用) */
  meet?: { x: number; y: number };
}

export type Phase = 'aim' | 'flight' | 'result' | 'change' | 'end' | 'done';

export interface S {
  players: string[];
  mode: GameMode;
  /** game: 通常の試合 / derby: ホームラン競争 */
  stage: 'game' | 'derby';
  phase: Phase;
  startAt: number;
  until: number;
  inning: number;
  /** 0: players[0] が攻撃 / 1: players[1] が攻撃 */
  half: number;
  balls: number;
  strikes: number;
  outs: number;
  runners: boolean[];
  /** イニングごとの得点 */
  runs: Record<string, number[]>;
  halfPitches: number;
  halfRuns: number;
  derby: { per: number; done: Record<string, number>; hr: Record<string, number>; hits: Record<string, number>; free: Record<string, number> };
  hrTotal: Record<string, number>;
  /** 続けてタイムアウトした回数 */
  idle: Record<string, number>;
  n: number;
  pitch: Pitch | null;
  last: Last | null;
  next: 'pitch' | 'half' | 'done';
  /** 交代時などの表示用コード */
  note: string;
}

export type A = { k: 'pitch'; type: PitchType; zone: number; acc: number } | { k: 'bat'; n: number; res: Res; dir: number; mx?: number; my?: number };

export const INNINGS = 2;
export const AIM_MS = 12000;
export const CHANGE_MS = 2800;
export const END_MS = 2600;
export const MERCY = 5;
export const MAX_HALF_PITCHES = 20;
/** 前回タイムアウトした人の待ち時間(放置されても早く進むように) */
export const AIM_IDLE_MS = 4000;
export const FREE_BALLS = 3;
export const PARTY_PER = 5;
export const TIE_PER = 3;
/** バッターが振らずに結果が届かなかったときの待ち時間 */
export const BAT_GRACE = 2500;

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const batterOf = (s: S) => s.players[s.half] ?? s.players[0];
export const pitcherOf = (s: S) => s.players[1 - s.half] ?? s.players[1];
export const totalRuns = (s: S, id: string) => (s.runs[id] ?? []).reduce((a, b) => a + b, 0);

/** バットの当たる範囲(ミートゾーン)の半径(ゾーン単位)。中心ほど芯 */
export const MEET_RX = 0.6;
export const MEET_RY = 0.5;
/** ミートゾーンを動かせる範囲(ストライクゾーンの少し外まで) */
export const MEET_LIMIT = 1.45;

/** 芯でとらえやすさ(1=ふつう。小さいほど芯が狭い)。速球ほど・変化球ほど・ボール球ほど難しい */
export function sweetFactor(p: Pitch): number {
  let f = p.type === 'fast' ? 1 - 0.35 * p.power : p.type === 'slow' ? 1.05 : p.type === 'curve' ? 0.8 : 0.75;
  if (!p.strike) f *= 0.75;
  return f;
}

/**
 * 当たり判定(バッター端末で使う)
 * dt: ベース到達からのずれ(ms、負=早い) / dx,dy: ミートゾーン中心から見たボールの位置(ゾーン単位)
 * 芯+ジャストタイミング=ホームラン → 少しずれ=ヒット → さらにずれ=アウト/ファウル → 範囲外=空振り
 */
export function judgeSwing(dt: number, dx: number, dy: number, p: Pitch, rnd: () => number = Math.random): { res: Res; dir: number } {
  const d = Math.hypot(dx / MEET_RX, dy / MEET_RY); // 0=芯 1=範囲のふち
  const adt = Math.abs(dt);
  const f = sweetFactor(p);
  const dir = clamp(-dt / 140 + dx * 0.3, -1, 1);
  const side = dt < 0 ? -1 : 1;
  if (d > 1.2 || adt > 210) return { res: 'miss', dir: 0 };
  if (d <= 0.45 * f && adt <= 60 * f) return { res: 'hr', dir };
  if (d <= 0.7 && adt <= 100) return { res: rnd() < 0.85 ? 'hit' : 'out', dir };
  if (d <= 0.95 && adt <= 150) return rnd() < 0.55 ? { res: 'out', dir } : { res: 'foul', dir: side };
  return { res: 'foul', dir: side };
}

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;

/* ---------- 投球ゲージ ---------- */

export type Tier = 'perfect' | 'good' | 'ok' | 'wild';

/**
 * タイミングゲージの設定(球種ごと)
 * sweet: スイートスポットの半幅(ゲージ全体を1として) / period: マーカーが端から端まで動く時間(ms)
 * ストレートは速く狭い(決まれば最速)、スローはゆっくり広い
 */
export const GAUGE: Record<PitchType, { sweet: number; period: number }> = {
  fast: { sweet: 0.045, period: 620 },
  curve: { sweet: 0.06, period: 760 },
  fork: { sweet: 0.055, period: 700 },
  slow: { sweet: 0.09, period: 1000 },
};

/** ゲージ開始から ms 後のマーカー位置(0〜1を往復) */
export function gaugePos(type: PitchType, ms: number): number {
  const per = GAUGE[type].period;
  const k = ((ms % (per * 2)) + per * 2) % (per * 2);
  return k < per ? k / per : 2 - k / per;
}

/** マーカー位置 → 精度(1=ぴったり、0=端) */
export function gaugeAcc(type: PitchType, pos: number): number {
  const sw = GAUGE[type].sweet;
  const d = Math.abs(pos - 0.5);
  if (d <= sw) return 1;
  return clamp(1 - (d - sw) / (0.5 - sw), 0, 1);
}

export function tierOf(acc: number): Tier {
  if (acc >= 1) return 'perfect';
  if (acc >= 0.7) return 'good';
  if (acc >= 0.4) return 'ok';
  return 'wild';
}

export const TIER_LABEL: Record<Tier, string> = { perfect: 'PERFECT!', good: 'GOOD!', ok: 'まあまあ', wild: 'すっぽ抜け…' };

/** 時間切れの自動投球の精度(「まあまあ」相当) */
export const AUTO_ACC = 0.5;

/** 投球を作る(ホストで計算)。acc: ゲージの精度。ぴったりほど速く、コースどおりに行く */
export function makePitch(n: number, type: PitchType, zone: number, acc: number, auto: boolean): Pitch {
  const info = PITCH_INFO[type] ?? PITCH_INFO.fast;
  const z = ZONES[zone] ?? ZONES[4];
  const a = clamp(acc, 0, 1);
  const tier = tierOf(a);
  let x: number;
  let y: number;
  let power: number;
  if (tier === 'wild') {
    // すっぽ抜け: 大きく外れたボール球で、球も遅い
    const wild = pickOne<[number, number]>([
      [0, -2.1],
      [-2.1, -0.6],
      [2.1, -0.6],
      [-1.9, 1.9],
      [1.9, 1.9],
    ]);
    x = wild[0] + gauss() * 0.15;
    y = wild[1] + gauss() * 0.15;
    power = 0.1;
  } else {
    const sc = 0.04 + 0.9 * Math.pow(1 - a, 1.5);
    x = z[0] + gauss() * sc;
    y = z[1] + gauss() * sc * 0.9;
    power = Math.pow(a, 1.3);
  }
  x = clamp(x, -2.3, 2.3);
  y = clamp(y, -2.3, 2.3);
  return {
    n,
    type,
    x,
    y,
    power,
    tier,
    flight: Math.round(info.base + info.range * (1 - power)),
    kmh: Math.round(info.kmh[0] + (info.kmh[1] - info.kmh[0]) * power),
    strike: inZone(x, y),
    auto,
  };
}

/* ---------- 実況 ---------- */

const pickOne = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function callFor(kind: Kind, runs: number, derby: boolean): string {
  switch (kind) {
    case 'hr':
      return pickOne(['打ったー! 大きい大きい… 入ったー!! ホームラン!!', 'カキーン!! 文句なし、スタンドへ一直線!', '完璧にとらえた! 場外へ消えたー!!']);
    case 'hit':
      return derby ? 'うまく打ち返した! ヒット!' : pickOne(['きれいに抜けた! ヒット! ランナーは1つ進む', 'しぶとく転がして… ヒット!']) + (runs ? ` ${runs}点入った!` : '');
    case 'out':
      return pickOne(['打ち上げた… がっちりキャッチ! アウト!', 'ボテボテのゴロ… アウト!', '鋭い当たり! でも正面… アウト!']);
    case 'foul':
      return pickOne(['ファウル! タイミングがずれた', 'ファウル! おしい!', 'バットに当てた! ファウル!']);
    case 'whiff':
      return pickOne(['空振り! ストライク!', 'ブン! 空を切った!']);
    case 'k':
      return pickOne(['ズバーン!! 三振!', '手が出ない! 三振!!', '決まったー! 三振!']);
    case 'strike':
      return '見逃し! ストライク!';
    case 'ball':
      return 'ボール! よく見た';
    case 'walk':
      return runs ? 'フォアボール! 押し出しで1点!' : 'フォアボール! 一塁へ';
    case 'free':
      return 'ボール! この球はノーカウント';
  }
}

export const KIND_LABEL: Record<Kind, string> = {
  hr: 'ホームラン!!',
  hit: 'ヒット!',
  out: 'アウト',
  foul: 'ファウル',
  whiff: '空振り!',
  k: '三振!!',
  strike: 'ストライク!',
  ball: 'ボール',
  walk: 'フォアボール',
  free: 'ボール',
};

/* ---------- 進行(ホスト) ---------- */

export function initState(players: string[], mode: GameMode, now: number, countdown: number): S {
  const zero = () => Object.fromEntries(players.map((p) => [p, 0]));
  const s: S = {
    players,
    mode,
    stage: mode === 'party' ? 'derby' : 'game',
    phase: 'aim',
    startAt: now + countdown,
    until: now + countdown + AIM_MS,
    inning: 0,
    half: 0,
    balls: 0,
    strikes: 0,
    outs: 0,
    runners: [false, false, false],
    runs: Object.fromEntries(players.map((p) => [p, Array(INNINGS).fill(0)])),
    halfPitches: 0,
    halfRuns: 0,
    derby: { per: PARTY_PER, done: zero(), hr: zero(), hits: zero(), free: zero() },
    hrTotal: zero(),
    idle: zero(),
    n: 0,
    pitch: null,
    last: null,
    next: 'pitch',
    note: mode === 'party' ? 'derbyStart' : '',
  };
  return s;
}

function startAim(s: S, now: number) {
  s.phase = 'aim';
  s.pitch = null;
  s.until = now + ((s.idle[pitcherOf(s)] ?? 0) > 0 ? AIM_IDLE_MS : AIM_MS);
}

export function throwPitch(s: S, type: PitchType, zone: number, acc: number, now: number, auto: boolean) {
  s.n += 1;
  s.pitch = makePitch(s.n, type, zone, acc, auto);
  s.phase = 'flight';
  s.until = now + WINDUP + s.pitch.flight + BAT_GRACE;
}

export function autoPitch(s: S, now: number) {
  const zone = Math.random() < 0.7 ? Math.floor(Math.random() * 9) : 9 + Math.floor(Math.random() * 4);
  throwPitch(s, pickOne(PITCH_TYPES), zone, AUTO_ACC, now, true);
}

const RESULT_MS: Record<Kind, number> = { hr: 4200, hit: 3000, out: 2700, foul: 2300, whiff: 2100, k: 2700, strike: 2000, ball: 1900, walk: 2500, free: 2000 };

export function applyResult(s: S, res: Res, dir: number, now: number) {
  const p = s.pitch!;
  const b = batterOf(s);
  let kind: Kind;
  let runs = 0;
  if (s.stage === 'derby') {
    const d = s.derby;
    if (res === 'take' && !p.strike && d.free[b] < FREE_BALLS) {
      kind = 'free';
      d.free[b] += 1;
    } else {
      kind = res === 'take' ? (p.strike ? 'strike' : 'ball') : res === 'miss' ? 'whiff' : res;
      d.done[b] += 1;
    }
    if (kind === 'hr') {
      d.hr[b] += 1;
      s.hrTotal[b] += 1;
    }
    if (kind === 'hit') d.hits[b] += 1;
    if (d.done[b] >= d.per) {
      if (s.half === 0) s.next = 'half';
      else s.next = 'done';
    } else s.next = 'pitch';
    // 後攻がもう逆転できない/すでに勝ち越したら打ち切り
    if (s.half === 1) {
      const a = s.players[0];
      const left = d.per - d.done[b];
      if (d.hr[b] > d.hr[a] || d.hr[b] + left < d.hr[a]) s.next = 'done';
    }
  } else {
    s.halfPitches += 1;
    let paEnd = false;
    const strikeOne = () => {
      s.strikes += 1;
      if (s.strikes >= 3) {
        s.outs += 1;
        paEnd = true;
        return true;
      }
      return false;
    };
    if (res === 'miss' || (res === 'take' && p.strike)) {
      kind = strikeOne() ? 'k' : res === 'miss' ? 'whiff' : 'strike';
    } else if (res === 'take') {
      s.balls += 1;
      if (s.balls >= 4) {
        kind = 'walk';
        paEnd = true;
        const r = s.runners;
        if (r[0]) {
          if (r[1]) {
            if (r[2]) runs += 1;
            r[2] = true;
          }
          r[1] = true;
        }
        r[0] = true;
      } else kind = 'ball';
    } else if (res === 'foul') {
      kind = 'foul';
      if (s.strikes < 2) s.strikes += 1;
    } else if (res === 'out') {
      kind = 'out';
      s.outs += 1;
      paEnd = true;
    } else if (res === 'hit') {
      kind = 'hit';
      paEnd = true;
      const r = s.runners;
      if (r[2]) runs += 1;
      s.runners = [true, r[0], r[1]];
    } else {
      kind = 'hr';
      paEnd = true;
      runs = 1 + s.runners.filter(Boolean).length;
      s.runners = [false, false, false];
      s.hrTotal[b] += 1;
    }
    if (paEnd) {
      s.balls = 0;
      s.strikes = 0;
    }
    if (runs) {
      s.runs[b][Math.min(s.inning, INNINGS - 1)] += runs;
      s.halfRuns += runs;
    }
    const [p0, p1] = s.players;
    if (s.half === 1 && s.inning === INNINGS - 1 && totalRuns(s, p1) > totalRuns(s, p0)) {
      s.next = 'done';
      s.note = 'sayonara';
    } else if (s.outs >= 3 || s.halfRuns >= MERCY || s.halfPitches >= MAX_HALF_PITCHES) {
      s.next = 'half';
      s.note = s.outs >= 3 ? '3out' : s.halfRuns >= MERCY ? 'mercy' : 'limit';
    } else s.next = 'pitch';
  }
  s.last = { n: p.n, kind, dir: clamp(dir || 0, -1, 1), runs, call: callFor(kind, runs, s.stage === 'derby') };
  s.phase = 'result';
  s.until = now + RESULT_MS[kind];
}

function finish(s: S, now: number) {
  s.phase = 'end';
  s.until = now + END_MS;
}

export function advance(s: S, now: number) {
  if (s.next === 'pitch') return startAim(s, now);
  if (s.next === 'done') return finish(s, now);
  // 攻守交代
  if (s.stage === 'derby') {
    s.half = 1;
    s.note = 'derbyNext';
  } else {
    s.outs = 0;
    s.balls = 0;
    s.strikes = 0;
    s.runners = [false, false, false];
    s.halfPitches = 0;
    s.halfRuns = 0;
    const [p0, p1] = s.players;
    if (s.half === 0) {
      if (s.inning === INNINGS - 1 && totalRuns(s, p1) > totalRuns(s, p0)) return finish(s, now);
      s.half = 1;
    } else {
      if (s.inning + 1 >= INNINGS) {
        // 最終回の裏が終わった: 決着していれば終わり(表示は「◯回裏」のまま)
        if (totalRuns(s, p0) !== totalRuns(s, p1)) return finish(s, now);
        // 同点ならホームラン競争
        s.half = 0;
        s.stage = 'derby';
        s.derby.per = TIE_PER;
        s.note = 'derbyStart';
      } else {
        s.inning += 1;
        s.half = 0;
      }
    }
  }
  s.phase = 'change';
  s.pitch = null;
  s.until = now + CHANGE_MS;
}

export function tickState(s: S, now: number): boolean {
  if (s.phase === 'done') return false;
  if (now < s.startAt) return false;
  if (s.phase === 'aim' && now > s.until) {
    const p = pitcherOf(s);
    s.idle[p] = (s.idle[p] ?? 0) + 1;
    autoPitch(s, now);
    return true;
  }
  if (s.phase === 'flight' && now > s.until) {
    const b = batterOf(s);
    s.idle[b] = (s.idle[b] ?? 0) + 1;
    applyResult(s, 'take', 0, now);
    return true;
  }
  if (s.phase === 'result' && now > s.until) {
    advance(s, now);
    return true;
  }
  if (s.phase === 'change' && now > s.until) {
    startAim(s, now);
    return true;
  }
  if (s.phase === 'end' && now > s.until) {
    s.phase = 'done';
    return true;
  }
  return false;
}

export function actionState(s: S, a: A, from: string, now: number): boolean {
  if (!a || typeof a !== 'object') return false;
  if (a.k === 'pitch') {
    if (s.phase !== 'aim' || now < s.startAt || from !== pitcherOf(s)) return false;
    const type = PITCH_TYPES.includes(a.type) ? a.type : 'fast';
    const zone = Number.isInteger(a.zone) && a.zone >= 0 && a.zone < ZONES.length ? a.zone : 4;
    s.idle[from] = 0;
    throwPitch(s, type, zone, Number.isFinite(Number(a.acc)) ? clamp(Number(a.acc), 0, 1) : AUTO_ACC, now, false);
    return true;
  }
  if (a.k === 'bat') {
    if (s.phase !== 'flight' || !s.pitch || a.n !== s.pitch.n || from !== batterOf(s)) return false;
    const res: Res = (['hr', 'hit', 'out', 'foul', 'miss', 'take'] as Res[]).includes(a.res) ? a.res : 'take';
    s.idle[from] = 0;
    applyResult(s, res, Number(a.dir) || 0, now);
    if (res !== 'take' && s.last && Number.isFinite(a.mx) && Number.isFinite(a.my)) s.last.meet = { x: clamp(Number(a.mx), -2, 2), y: clamp(Number(a.my), -2, 2) };
    return true;
  }
  return false;
}

/** 順位: 通常版は得点 → (同点なら)ホームラン競争のHR数 → ヒット数。パーティー版はHR数 → ヒット数 */
export function rankingOf(s: S): string[][] | null {
  if (s.phase !== 'done') return null;
  const [a, b] = s.players;
  if (!b) return [[a]];
  const keys = (id: string) => (s.mode === 'full' ? [totalRuns(s, id), s.derby.hr[id] ?? 0, s.derby.hits[id] ?? 0] : [s.derby.hr[id] ?? 0, s.derby.hits[id] ?? 0]);
  const ka = keys(a);
  const kb = keys(b);
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] > kb[i]) return [[a], [b]];
    if (kb[i] > ka[i]) return [[b], [a]];
  }
  return [[a, b]];
}
