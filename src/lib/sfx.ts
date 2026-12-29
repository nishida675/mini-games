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

export const sfx = {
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
