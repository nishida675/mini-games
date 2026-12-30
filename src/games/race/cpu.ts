import { lv, rand } from '../cpuUtil';
import type { CpuCtx } from '../types';
import { deadline, type A, type S } from './logic';
import { Kart, MAXV, type RivalPos } from './sim';
import { pointAt, project } from './track';

/**
 * カートレースの CPU。人の端末と同じ Kart の物理をホストで動かし、位置を送る。
 * コースの中心から少しずらした「走るライン」を追いかけ、アイテムは少し持ってから使う。
 */
export function raceCpu({ s, me, now, level, mem }: CpuCtx<S>): A[] | null {
  if (s.done) return null;
  const out: A[] = [];
  if (!mem.kart) {
    mem.kart = new Kart(Math.max(0, s.players.indexOf(me)), s.laps);
    mem.last = now;
    mem.lastSend = 0;
    mem.hits = new Set<number>();
    mem.traps = new Set<number>();
    mem.lane = 0;
    mem.laneAt = 0;
    mem.itemAt = 0;
    mem.fin = false;
  }
  const k: Kart = mem.kart;
  const t = now;
  const started = t >= s.startAt;
  const timeUp = t >= deadline(s);
  const dtAll = Math.min(0.2, Math.max(0, (now - mem.last) / 1000));
  mem.last = now;
  const noop = () => {};
  if (timeUp && !k.finished) k.frozen = true;

  if (started && dtAll > 0) {
    const rivals: RivalPos[] = s.players
      .filter((id) => id !== me && s.cars[id])
      .map((id) => ({ id, x: s.cars[id].x, y: s.cars[id].y, v: s.cars[id].v, p: s.cars[id].p }));
    // 走るラインを時々変える
    if (t > mem.laneAt) {
      mem.lane = rand(-14, 14);
      mem.laneAt = t + rand(2500, 5000);
    }
    const cap = MAXV * lv(level, [0.9, 0.98, 1.0]);
    const n = Math.ceil(dtAll / 0.025);
    for (let i = 0; i < n; i++) {
      const dt = dtAll / n;
      const pr = project(k.x, k.y, k.hint);
      const target = pointAt(pr.s + 50, mem.lane);
      let d = Math.atan2(target.y - k.y, target.x - k.x) - k.h;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const input = Math.max(-1, Math.min(1, d * 2.5));
      k.step(dt, input, t, k.finished, rivals, (e) => {
        if (e === 'goal' && !mem.fin) {
          mem.fin = true;
          out.push({ k: 'fin', t });
        }
      });
      if (k.v > cap && t >= k.boostUntil) k.v = cap;
    }
    for (const b of k.bumps) out.push({ k: 'bump', to: b.id, hard: b.hard });

    if (!k.finished && !timeUp) {
      const ps = s.players.map((id) => (id === me ? k.progress : (s.cars[id]?.p ?? -999)));
      const rank = 1 + ps.filter((p) => p > k.progress).length;
      k.checkBoxes(t, rank, s.players.length, noop);
      // アイテムは少し持ってから使う
      if (k.item && !mem.itemAt) mem.itemAt = t + rand(1200, 3500) * lv(level, [1.6, 1, 0.8]);
      if (k.item && mem.itemAt && t >= mem.itemAt) {
        mem.itemAt = k.item ? t + 700 : 0;
        const r = k.useItem(t, noop);
        if (r === 'throw') out.push({ k: 'throw' });
        else if (r) out.push({ k: 'trap', x: r.x, y: r.y });
        if (!k.item) mem.itemAt = 0;
      }
      for (const tr of s.traps) {
        if (mem.traps.has(tr.i) || (tr.by === me && t - tr.at < 1500)) continue;
        if (Math.hypot(tr.x - k.x, tr.y - k.y) < 11) {
          mem.traps.add(tr.i);
          k.takeHit(t, 'honey', noop);
          out.push({ k: 'trapHit', i: tr.i });
        }
      }
    }
    for (const h of s.hits) {
      if (mem.hits.has(h.i) || t < h.at) continue;
      mem.hits.add(h.i);
      if (h.to !== me || k.finished || timeUp) continue;
      k.takeHit(t, h.k ? (h.k === 2 ? 'bumpHard' : 'bump') : 'acorn', noop);
    }
  }
  if (now - mem.lastSend > (started ? 150 : 600)) {
    mem.lastSend = now;
    out.push({ k: 'pos', x: k.x, y: k.y, h: k.h, v: k.v, p: k.progress, f: k.flags(t) });
  }
  return out.length ? out : null;
}
