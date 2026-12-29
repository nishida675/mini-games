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

export const sfx = {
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
};

export function vibrate(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* iOS などは非対応 */
  }
}
