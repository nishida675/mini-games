import { gauss, lv, rand } from '../cpuUtil';
import type { CpuCtx } from '../types';
import { batterOf, clamp, inZone, judgeSwing, pitcherOf, PITCH_TYPES, WINDUP, type A, type S } from './logic';

/**
 * ホームラン対決の CPU
 * ピッチャー: 少し考えて球種・コースを選び、強さに応じたゲージ精度で投げる
 * バッター: ストライクはだいたい振る。タイミングとミートのずれは強さしだい
 */
export function baseballCpu({ s, me, now, level, mem }: CpuCtx<S>): A | null {
  if (s.phase === 'aim' && pitcherOf(s) === me && now >= s.startAt) {
    const key = `aim:${s.n}:${s.half}`;
    if (mem.key !== key) {
      mem.key = key;
      mem.at = now + rand(1400, 2800);
    }
    if (now < mem.at) return null;
    mem.at = now + 2000;
    const type = PITCH_TYPES[Math.floor(Math.random() * PITCH_TYPES.length)];
    const zone = Math.random() < lv(level, [0.75, 0.7, 0.62]) ? Math.floor(Math.random() * 9) : 9 + Math.floor(Math.random() * 4);
    const acc = clamp(lv(level, [0.5, 0.72, 0.9]) + gauss() * lv(level, [0.2, 0.14, 0.08]), 0, 1);
    return { k: 'pitch', type, zone, acc };
  }
  if (s.phase === 'flight' && s.pitch && batterOf(s) === me) {
    const p = s.pitch;
    if (mem.n !== p.n) {
      mem.n = p.n;
      // この端末で球を「見た」時刻を基準にする(人の端末と同じ考え方)
      const arrive = now + WINDUP + p.flight;
      const strike = inZone(p.x, p.y);
      const swing = Math.random() < (strike ? lv(level, [0.8, 0.86, 0.9]) : lv(level, [0.55, 0.4, 0.25]));
      if (!swing) {
        mem.plan = { at: arrive + 380, a: { k: 'bat', n: p.n, res: 'take', dir: 0 } satisfies A };
      } else {
        const dt = gauss() * lv(level, [95, 62, 48]);
        const sx = lv(level, [0.6, 0.42, 0.34]);
        const dx = gauss() * sx * 0.6;
        const dy = gauss() * sx * 0.5;
        const { res, dir } = judgeSwing(dt, dx, dy, p);
        mem.plan = { at: arrive + dt, a: { k: 'bat', n: p.n, res, dir, mx: p.x - dx, my: p.y - dy } satisfies A };
      }
    }
    if (mem.plan && now >= mem.plan.at) {
      const a = mem.plan.a;
      mem.plan = null;
      return a;
    }
  }
  return null;
}
