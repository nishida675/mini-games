/** Web Audio で鳴らす簡単な効果音 */
let ctx: AudioContext | null = null;

export function unlockAudio() {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* 音が出せない環境では無視 */
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.2, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur);
}

/** ノイズを短く鳴らす(銃声など) */
function noise(dur: number, vol = 0.5, lowpass = 1800, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = lowpass;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t);
}

/** スナイパー用: 左右の位置(pan -1〜1)をつけた出力先 */
function panOut(pan: number): AudioNode | null {
  if (!ctx) return null;
  if (typeof ctx.createStereoPanner !== 'function') return ctx.destination;
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  p.connect(ctx.destination);
  return p;
}

/** スナイパー用: 音程が変わる音(左右の位置つき) */
function sweep(f0: number, f1: number, dur: number, type: OscillatorType, vol: number, delay = 0, pan = 0) {
  const out = panOut(pan);
  if (!ctx || !out) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur);
}

/** スナイパー用: ノイズ(左右の位置つき) */
function panNoise(dur: number, vol: number, lowpass: number, pan: number, delay = 0) {
  const out = panOut(pan);
  if (!ctx || !out) return;
  const t = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = lowpass;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  src.connect(f).connect(g).connect(out);
  src.start(t);
}

export const sfx = {
  /* ---- かくれんぼスナイパー ---- */
  /** ペイント弾の発射「ポンッ」(pan: 聞こえる左右、vol: 遠いと小さく) */
  snShot: (pan = 0, vol = 1) => {
    sweep(520, 160, 0.12, 'sine', 0.35 * vol, 0, pan);
    panNoise(0.1, 0.45 * vol, 2200, pan);
    sweep(1400, 700, 0.06, 'triangle', 0.08 * vol, 0.02, pan);
  },
  /** 当てた「ポコン!キラキラ」 */
  snHit: () => {
    sweep(300, 900, 0.1, 'square', 0.12);
    [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.18, 'triangle', 0.12, 0.08 + i * 0.07));
  },
  /** 当てられた「ポコン→ピヨピヨ」 */
  snDizzy: () => {
    sweep(400, 200, 0.12, 'square', 0.12);
    for (let i = 0; i < 4; i++) {
      sweep(1800, 2400, 0.08, 'sine', 0.08, 0.25 + i * 0.22);
      sweep(1800, 2400, 0.08, 'sine', 0.08, 0.36 + i * 0.22);
    }
  },
  /** スコープをのぞく「キラッ」 */
  snGlint: () => {
    tone(2637, 0.12, 'sine', 0.06);
    tone(3520, 0.2, 'sine', 0.05, 0.06);
  },
  /** 壁にペイントがつく「ベチャ」 */
  snSplat: (pan = 0) => {
    panNoise(0.18, 0.4, 700, pan);
    sweep(220, 90, 0.15, 'sine', 0.15, 0, pan);
  },
  /** 遠くでだれかに当たった「ポコッ」 */
  snPop: (pan = 0) => sweep(500, 1100, 0.08, 'triangle', 0.08, 0, pan),
  /** いどうの足音「タタタッ」 */
  snMove: () => {
    for (let i = 0; i < 5; i++) noise(0.05, 0.25, 900, i * 0.12);
  },
  /** 弾をこめる「カチャ」 */
  snReload: () => {
    tone(1200, 0.03, 'square', 0.05);
    tone(800, 0.04, 'square', 0.05, 0.07);
  },
  bang: () => {
    noise(0.35, 0.9, 2500);
    tone(90, 0.25, 'sine', 0.5);
  },
  ricochet: () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(2400, t);
    o.frequency.exponentialRampToValueAtTime(700, t + 0.35);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.35);
  },
  whistle: () => {
    tone(1200, 0.18, 'sine', 0.06);
    tone(900, 0.3, 'sine', 0.06, 0.2);
  },
  tap: () => tone(660, 0.05, 'square', 0.08),
  count: () => tone(520, 0.12, 'sine', 0.2),
  go: () => tone(880, 0.3, 'square', 0.2),
  good: () => {
    tone(660, 0.1, 'triangle', 0.2);
    tone(990, 0.2, 'triangle', 0.2, 0.1);
  },
  bad: () => tone(160, 0.3, 'sawtooth', 0.15),
  coin: () => {
    tone(988, 0.08, 'square', 0.12);
    tone(1319, 0.25, 'square', 0.12, 0.08);
  },
  dice: () => tone(300 + Math.random() * 200, 0.04, 'triangle', 0.1),
  fanfare: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.2, i * 0.12));
  },
  /* ---- PK戦 ---- */
  /** ボールを蹴る「ドスッ」 */
  kick: () => {
    noise(0.12, 0.8, 900);
    tone(110, 0.15, 'sine', 0.45);
  },
  /** ゴールの歓声(だんだん大きくなって消える) */
  cheer: () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const dur = 2.2;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1100;
    f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.25);
    g.gain.setValueAtTime(0.5, t + 1.0);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t);
    [523, 659, 784, 1047].forEach((fr, i) => tone(fr, 0.2, 'triangle', 0.12, 0.15 + i * 0.09));
  },
  /** キーパーがはじく「バシッ」 */
  save: () => {
    noise(0.18, 0.8, 1500);
    tone(330, 0.12, 'square', 0.12, 0.05);
    tone(660, 0.25, 'triangle', 0.18, 0.15);
    tone(880, 0.3, 'triangle', 0.18, 0.3);
  },
  /** ポストに当たる「カーン」 */
  post: () => {
    tone(1480, 0.5, 'triangle', 0.2);
    tone(2220, 0.35, 'sine', 0.1);
    tone(160, 0.4, 'sawtooth', 0.08, 0.35);
  },
  /** 外れたときの「あ〜」 */
  aww: () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.8);
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.8);
  },
  /* ---- ホームラン対決 ---- */
  /** バットの快音「カキーン」 */
  bbHit: () => {
    noise(0.06, 0.7, 6000);
    tone(1760, 0.35, 'triangle', 0.22);
    tone(2640, 0.25, 'sine', 0.12);
    tone(3520, 0.15, 'sine', 0.06);
  },
  /** ミットに収まる「ズバーン」 */
  bbMitt: () => {
    noise(0.28, 0.95, 900);
    tone(70, 0.3, 'sine', 0.55);
    tone(140, 0.12, 'square', 0.08);
  },
  /** 空を切るスイング音 */
  bbSwing: () => {
    noise(0.22, 0.35, 1400);
  },
  /** 投球の風切り音 */
  bbThrow: () => {
    noise(0.15, 0.25, 3000);
  },
  /** 観客の歓声 */
  bbCheer: () => {
    noise(1.6, 0.35, 1100);
    noise(1.2, 0.25, 2400, 0.15);
  },
  /** 花火のポン */
  bbPop: (delay = 0) => {
    noise(0.4, 0.5, 1500, delay);
    tone(220, 0.2, 'sine', 0.25, delay);
  },
  /* ---- カートレース ---- */
  /** エンジン音(鳴らしっぱなし)。set(0〜1.5) で回転数、stop() で止める */
  rcEngine: (): { set: (v: number) => void; stop: () => void } | null => {
    if (!ctx) return null;
    const c = ctx;
    const o = c.createOscillator();
    const o2 = c.createOscillator();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    o.type = 'sawtooth';
    o2.type = 'square';
    o.frequency.value = 55;
    o2.frequency.value = 27.5;
    f.type = 'lowpass';
    f.frequency.value = 500;
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.05, c.currentTime + 0.4);
    o.connect(f);
    o2.connect(f);
    f.connect(g).connect(c.destination);
    o.start();
    o2.start();
    let stopped = false;
    return {
      set: (v: number) => {
        if (stopped) return;
        const fr = 50 + Math.max(0, v) * 95;
        o.frequency.setTargetAtTime(fr, c.currentTime, 0.08);
        o2.frequency.setTargetAtTime(fr / 2, c.currentTime, 0.08);
        f.frequency.setTargetAtTime(380 + v * 700, c.currentTime, 0.1);
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        g.gain.setTargetAtTime(0.0001, c.currentTime, 0.1);
        o.stop(c.currentTime + 0.5);
        o2.stop(c.currentTime + 0.5);
      },
    };
  },
  /** カプセルを割る「パリン」 */
  rcBox: () => {
    tone(1568, 0.08, 'triangle', 0.12);
    tone(2093, 0.12, 'triangle', 0.1, 0.05);
    noise(0.08, 0.2, 5000);
  },
  /** アイテムのルーレット */
  rcRoll: () => tone(700 + Math.random() * 500, 0.04, 'square', 0.05),
  /** アイテムが決まった */
  rcItem: () => {
    tone(784, 0.08, 'square', 0.1);
    tone(1175, 0.18, 'square', 0.1, 0.08);
  },
  /** ダッシュ「シュゴーッ」 */
  rcBoost: () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.35);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.45);
    noise(0.4, 0.3, 2500);
  },
  /** ドリフトが溜まった「チャキッ」 */
  rcCharge: (level: number) => tone(level >= 2 ? 1320 : 990, 0.1, 'triangle', 0.12),
  /** どんぐりを投げる */
  rcThrow: () => {
    noise(0.15, 0.3, 3500);
    tone(500, 0.1, 'triangle', 0.1);
  },
  /** はちみつを置く「ぽとっ」 */
  rcDrop: () => {
    tone(300, 0.12, 'sine', 0.2);
    tone(180, 0.15, 'sine', 0.15, 0.06);
  },
  /** ぶつけられた「ポコン→くるくる」 */
  rcHit: () => {
    tone(220, 0.15, 'square', 0.15);
    [700, 600, 500, 400, 300].forEach((f, i) => tone(f, 0.08, 'triangle', 0.08, 0.1 + i * 0.09));
  },
  /** はちみつにはまった「ベチャ」 */
  rcSplat: () => {
    noise(0.25, 0.6, 600);
    tone(120, 0.3, 'sine', 0.25);
  },
  /** バリアを張る */
  rcShield: () => {
    [523, 784, 1047].forEach((f, i) => tone(f, 0.25, 'sine', 0.1, i * 0.05));
  },
  /** バリアが割れる「パチン」 */
  rcPop: () => {
    noise(0.06, 0.5, 6000);
    tone(1800, 0.06, 'sine', 0.1);
  },
  /** 柵やカートにぶつかる「ゴツン」 */
  rcBump: () => {
    noise(0.1, 0.5, 700);
    tone(90, 0.12, 'sine', 0.3);
  },
  /** 周回(ファイナルラップは高め) */
  rcLap: (final = false) => {
    const base = final ? [659, 784, 988, 1319] : [523, 659];
    base.forEach((f, i) => tone(f, 0.15, 'square', 0.1, i * 0.1));
  },
  /** ゴール */
  rcGoal: () => {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.5 : 0.14, 'square', 0.12, i * 0.11));
  },
  /** にんじんを取った「シャキーン」 */
  rcCarrot: () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(900, t);
    o.frequency.exponentialRampToValueAtTime(2600, t + 0.12);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.2);
    tone(2637, 0.35, 'sine', 0.08, 0.1);
    tone(3520, 0.3, 'sine', 0.05, 0.14);
    noise(0.12, 0.15, 7000, 0.05);
  },
  /** スリップ「キュルキュル〜」 */
  rcSlip: () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(1300, t);
    o.frequency.exponentialRampToValueAtTime(500, t + 0.8);
    lfo.frequency.value = 14;
    lg.gain.value = 180;
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.85);
    lfo.stop(t + 0.85);
    noise(0.15, 0.5, 900);
  },
  /** ゴルフ: ショット「カキーン」(good が true だと気持ちいい音) */
  gfShot: (good = true) => {
    noise(0.08, 0.6, good ? 6000 : 2500);
    tone(good ? 1568 : 880, good ? 0.25 : 0.12, 'triangle', 0.14);
    if (good) tone(2349, 0.2, 'sine', 0.06, 0.02);
  },
  /** ゴルフ: スイングの「ヒュッ」 */
  gfSwing: () => noise(0.18, 0.25, 1200),
  /** ゴルフ: パットの「コツン」 */
  gfPutt: () => {
    tone(980, 0.06, 'sine', 0.18);
    noise(0.03, 0.2, 3000);
  },
  /** ゴルフ: 地面に落ちた「トッ」 */
  gfLand: (sand = false) => {
    if (sand) noise(0.25, 0.35, 900);
    else {
      tone(140, 0.1, 'sine', 0.2);
      noise(0.05, 0.15, 1500);
    }
  },
  /** ゴルフ: 池ポチャ */
  gfSplash: () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(900, t);
    o.frequency.exponentialRampToValueAtTime(200, t + 0.25);
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.3);
    noise(0.5, 0.4, 2200, 0.02);
  },
  /** ゴルフ: カップイン「カラン♪」 */
  gfCup: () => {
    tone(1200, 0.08, 'square', 0.08);
    tone(900, 0.1, 'square', 0.06, 0.08);
    [784, 988, 1175, 1568].forEach((f, i) => tone(f, i === 3 ? 0.5 : 0.14, 'triangle', 0.13, 0.25 + i * 0.1));
  },
  /** ゴルフ: 拍手 */
  gfClap: (n = 14) => {
    for (let i = 0; i < n; i++) noise(0.05, 0.25 + Math.random() * 0.2, 3000 + Math.random() * 2000, i * 0.07 + Math.random() * 0.05);
  },
  /** ゴルフ: 残念「ポワワン」 */
  gfOops: () => {
    tone(392, 0.2, 'triangle', 0.12);
    tone(330, 0.2, 'triangle', 0.12, 0.18);
    tone(262, 0.4, 'triangle', 0.12, 0.36);
  },
};

export function vibrate(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* iOS などは非対応 */
  }
}
