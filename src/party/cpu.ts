import { pick } from '../lib/rng';
import type { CpuLevel } from '../types';
import { BOARD, ITEMS, type ItemId } from './board';
import type { PartyAction, PartyState } from './logic';

/** すごろく部分の CPU。自分の番のときだけ、少し間をおいて操作を返す */
export function partyCpu(p: PartyState, id: string, now: number, level: CpuLevel, mem: Record<string, any>): PartyAction | null {
  if (p.order[p.cur] !== id) return null;
  const key = `${p.turn}:${p.cur}:${p.phase}:${p.msg}`;
  if (mem.key !== key) {
    mem.key = key;
    mem.at = now + 900 + Math.random() * 800;
  }
  if (now < mem.at) return null;
  mem.at = now + 1500; // 同じ操作を連打しない
  const me = p.players[id];
  const others = p.order.filter((x) => x !== id);
  const richest = [...others].sort((a, b) => p.players[b].coins - p.players[a].coins)[0];
  /** いちばん近い王冠マスまでのマス数 */
  const crownDist = Math.min(...p.crownAt.map((c) => (c - me.pos + BOARD.length) % BOARD.length || BOARD.length));

  switch (p.phase) {
    case 'preroll': {
      const turnKey = `${p.turn}:${p.cur}`;
      if (mem.usedTurn !== turnKey && me.items.length && level > 0) {
        const use = (item: ItemId, extra: Partial<PartyAction & { k: 'use' }> = {}): PartyAction => {
          mem.usedTurn = turnKey;
          return { k: 'use', item, ...extra } as PartyAction;
        };
        const has = (i: ItemId) => me.items.includes(i);
        if (has('choose') && crownDist <= 6 && me.coins >= p.crownPrice) return use('choose', { value: crownDist });
        if (has('thief') && p.players[richest].coins >= 8) return use('thief', { target: richest });
        if (has('double') && !me.doubleNext && (crownDist > 6 || me.coins < p.crownPrice)) return use('double');
        if (has('warp') && Math.random() < 0.3) return use('warp');
        mem.usedTurn = turnKey;
      }
      return { k: 'roll' };
    }
    case 'crown':
      return { k: 'crown', buy: true };
    case 'shop': {
      const can = (Object.keys(ITEMS) as ItemId[]).filter((i) => ITEMS[i].price <= me.coins);
      // つよい CPU は王冠のためのコインを残す
      const keep = level === 2 ? p.crownPrice : level === 1 ? 5 : 0;
      const ok = can.filter((i) => me.coins - ITEMS[i].price >= keep || me.coins >= p.crownPrice * 2);
      if (!ok.length || Math.random() < 0.25) return { k: 'buy', item: null };
      const pref: ItemId[] = level === 0 ? ok : (['thief', 'choose', 'double', 'warp'] as ItemId[]).filter((i) => ok.includes(i));
      return { k: 'buy', item: level === 0 ? pick(pref) : pref[0] };
    }
    case 'duel-pick':
      return { k: 'duel', target: level === 0 ? pick(others) : richest };
  }
  return null;
}
