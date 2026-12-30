import { gauss, lv, rand } from '../cpuUtil';
import type { CpuCtx } from '../types';
import { capOf, nearGreen, surfAt, type Hole } from './course';
import { holeOf, type A, type S } from './logic';
import { autoClub, dropPoint, newBall, step, strike, type Ball, type ClubId, type Wind } from './sim';

/** 1球を最後まで転がす(結果の位置と、かかった時間) */
function play(h: Hole, wind: Wind, x: number, y: number, club: ClubId, heading: number, power: number, acc: number): Ball {
  const b = newBall(x, y);
  strike(b, h, club, heading, power, acc, surfAt(h, x, y));
  for (let i = 0; i < 4000 && b.mode !== 0; i++) step(b, h, wind, 0.01, () => {});
  b.mode = 0;
  return b;
}

function score(h: Hole, b: Ball): number {
  if (b.holed) return -10;
  if (b.pen) return 500;
  const d = Math.hypot(h.pin.x - b.x, h.pin.y - b.y);
  const s = surfAt(h, b.x, b.y);
  return d + (s === 'bunker' ? 15 : s === 'rough' ? 6 : 0);
}

/**
 * ゴルフの CPU。いくつかの向き・強さを頭の中で試して一番よさそうなショットを選び、
 * 強さに応じたブレを足して実際に打つ。結果はボールが止まるころに送る。
 */
export function golfCpu({ s, me, now, level, mem }: CpuCtx<S>): A | null {
  if (s.done || s.phase !== 'play' || now < s.startAt || now >= s.endAt) return null;
  const ball = s.balls[me];
  if (!ball || ball.st !== 0) return null;
  const key = `${s.hi}:${ball.k}`;
  if (mem.key !== key) {
    mem.key = key;
    mem.plan = null;
    mem.thinkUntil = now + rand(2200, 4200);
  }
  if (mem.plan) {
    if (now < mem.plan.at) return null;
    const a = mem.plan.a;
    mem.plan = null;
    mem.thinkUntil = Infinity;
    return a;
  }
  if (now < mem.thinkUntil) return null;

  const h = holeOf(s);
  const wind = s.winds[s.hi];
  const lie = surfAt(h, ball.x, ball.y);
  const dist = Math.hypot(h.pin.x - ball.x, h.pin.y - ball.y);
  const base = Math.atan2(h.pin.y - ball.y, h.pin.x - ball.x);
  const club = autoClub(dist, lie, nearGreen(h, ball.x, ball.y));
  const putt = club === 'putter';

  // 候補を試す
  let best = { sc: Infinity, club, heading: base, power: 1 };
  const clubs: ClubId[] = putt ? ['putter'] : club === 'driver' ? ['driver', 'iron'] : club === 'iron' ? ['iron', 'wedge'] : ['wedge'];
  for (const c of clubs) {
    const hs = putt ? 13 : 13;
    const span = putt ? 0.12 : 0.6;
    const powers = putt ? Array.from({ length: 20 }, (_, i) => 0.3 + i * 0.037) : [0.45, 0.55, 0.65, 0.75, 0.85, 0.95, 1];
    for (let i = 0; i < hs; i++) {
      const hd = base - span + (2 * span * i) / (hs - 1);
      for (const pw of powers) {
        const sc = score(h, play(h, wind, ball.x, ball.y, c, hd, pw, 0)) + Math.abs(hd - base) * 3;
        if (sc < best.sc) best = { sc, club: c, heading: hd, power: pw };
      }
    }
  }

  // 実際のショット(ブレ込み)
  const heading = best.heading + gauss() * (putt ? lv(level, [0.075, 0.05, 0.028]) : lv(level, [0.07, 0.045, 0.025]));
  const power = Math.max(0.05, Math.min(1, best.power * (1 + gauss() * (putt ? lv(level, [0.22, 0.14, 0.08]) : lv(level, [0.12, 0.075, 0.04])))));
  let acc = putt ? 0 : Math.max(-1, Math.min(1, gauss() * lv(level, [0.5, 0.32, 0.16])));
  if (!putt && lie === 'bunker') acc += (Math.random() - 0.5) * 0.3;
  else if (!putt && lie === 'rough') acc += (Math.random() - 0.5) * 0.12;
  const b = play(h, wind, ball.x, ball.y, best.club, heading, power, acc);

  // 止まったあとの扱い(人の端末と同じ)
  let n = ball.n + 1;
  let st: 0 | 1 | 2 = 0;
  let x = b.x;
  let y = b.y;
  if (b.holed) st = 1;
  else if (b.pen) {
    n += 1;
    const d = dropPoint(b, h);
    x = d.x;
    y = d.y;
  } else if (Math.hypot(h.pin.x - x, h.pin.y - y) < 0.9) {
    n += 1;
    st = 1;
    x = h.pin.x;
    y = h.pin.y;
  }
  if (st === 0 && n >= capOf(h)) st = 2;
  mem.plan = { at: now + 600 + b.t * 1000, a: { k: 'shot', hi: s.hi, x, y, n, st } satisfies A };
  return null;
}
