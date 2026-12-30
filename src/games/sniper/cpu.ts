import { gauss, lv, rand } from '../cpuUtil';
import type { CpuCtx } from '../types';
import { SHOT_CD, type A, type S } from './logic';
import { SPOTS, angDiff, clampView } from './town';

/**
 * スナイパーの CPU。のぞく → (相手を見つけたら)スコープ → 撃つ → かくれる、をくり返し、ときどき移動する。
 * 相手を見つけるまでの時間・ねらいのブレは強さしだい。スコープ中はキラッと光るので人にも見つけられる。
 */
export function sniperCpu({ s, me, now, level, mem }: CpuCtx<S>): A | null {
  if (s.done || now < s.startAt) return null;
  const p = s.ps[me];
  if (!p || p.m === 'move' || p.m === 'dizzy') {
    mem.target = null;
    mem.until = 0;
    return null;
  }
  if (mem.spot !== p.spot) {
    // 場所が変わったら、まず少しかくれてから
    mem.spot = p.spot;
    mem.target = null;
    mem.state = p.m === 'hide' ? 'hide' : 'peek';
    mem.until = now + rand(800, 1800);
    mem.seen = {};
  }
  const me0 = SPOTS[p.spot].pos;

  // 見える相手(見つけるまでに時間がかかる)
  const visible = s.players.filter((id) => {
    if (id === me) return false;
    const q = s.ps[id];
    if (q.m !== 'peek' && q.m !== 'scope') return false;
    const t = SPOTS[q.spot].pos;
    const yaw = Math.atan2(t.z - me0.z, t.x - me0.x);
    const [cy] = clampView(p.spot, yaw, 0);
    return Math.abs(angDiff(cy, yaw)) < 0.01;
  });
  for (const id of Object.keys(mem.seen ?? {})) if (!visible.includes(id)) delete mem.seen[id];
  mem.seen ??= {};
  for (const id of visible) {
    if (mem.seen[id]) continue;
    const q = s.ps[id];
    const d = Math.hypot(SPOTS[q.spot].pos.x - me0.x, SPOTS[q.spot].pos.z - me0.z);
    // 遠いほど・よわいほど見つけにくい。スコープ中(キラッ)は見つけやすい
    const find = lv(level, [3200, 2100, 1300]) * (0.6 + d / 45) * (q.m === 'scope' ? 0.6 : 1) * rand(0.7, 1.3);
    mem.seen[id] = now + find;
  }

  const lookable = p.m === 'peek' || p.m === 'scope';
  // ねらう相手
  if (lookable && !mem.target) {
    const found = visible.filter((id) => now >= mem.seen[id]);
    if (found.length) {
      mem.target = found[Math.floor(Math.random() * found.length)];
      mem.fireAt = now + lv(level, [1300, 900, 600]) * rand(0.8, 1.3);
    }
  }
  if (mem.target && !visible.includes(mem.target)) mem.target = null;

  if (mem.target && lookable) {
    if (p.m !== 'scope') return { k: 'mode', m: 'scope', t: now };
    if (now < mem.fireAt || now - p.shotAt < SHOT_CD) return null;
    const t = SPOTS[s.ps[mem.target].spot].pos;
    const dx = t.x - me0.x;
    const dz = t.z - me0.z;
    const hd = Math.hypot(dx, dz);
    const err = lv(level, [1.15, 0.8, 0.55]); // ねらいのブレ(m)
    const yaw = Math.atan2(dz, dx) + (gauss() * err) / hd;
    const pitch = Math.atan2(t.y - me0.y + gauss() * err, hd);
    mem.fireAt = now + rand(900, 1500);
    mem.shots = (mem.shots ?? 0) + 1;
    // 何発か撃ったら一度かくれる
    if (mem.shots >= 2 + level) {
      mem.shots = 0;
      mem.target = null;
      mem.state = 'hide';
      mem.until = now + rand(1500, 3000);
    }
    return { k: 'shot', t: now, yaw, pitch };
  }

  // ふだんの動き: のぞく ⇔ かくれる、ときどき移動
  if (now >= (mem.until ?? 0)) {
    if (mem.state === 'peek') {
      if (now >= p.moveOk && Math.random() < 0.3) {
        const free = SPOTS.map((_, i) => i).filter((i) => i !== p.spot && !s.players.some((id) => s.ps[id].spot === i || s.ps[id].to === i));
        if (free.length) {
          mem.until = now + 2500;
          return { k: 'move', to: free[Math.floor(Math.random() * free.length)], t: now };
        }
      }
      mem.state = 'hide';
      mem.until = now + rand(1500, 3500);
    } else {
      mem.state = 'peek';
      mem.until = now + rand(4000, 7000);
    }
  }
  if (mem.state === 'hide' && p.m !== 'hide') return { k: 'mode', m: 'hide', t: now };
  if (mem.state === 'peek' && p.m === 'hide') return { k: 'mode', m: 'peek', t: now };
  if (mem.state === 'peek' && p.m === 'scope' && !mem.target) return { k: 'mode', m: 'peek', t: now };
  return null;
}
