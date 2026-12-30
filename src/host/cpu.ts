import { gameById } from '../games/registry';
import { pick } from '../lib/rng';
import { partyCpu } from '../party/cpu';
import type { RoomAction, RoomState, Session } from '../types';
import { participants } from './session';

/**
 * CPU プレイヤーを動かす(ホストの tick ごとに呼ぶ)。
 * CPU は人と同じ入口(act)から操作を送るので、ルール側は CPU を特別扱いしない。
 */
export class CpuDriver {
  private mem = new Map<string, Record<string, any>>();

  private m(key: string) {
    let x = this.mem.get(key);
    if (!x) {
      if (this.mem.size > 200) this.mem.clear();
      x = {};
      this.mem.set(key, x);
    }
    return x;
  }

  step(st: RoomState, now: number, act: (from: string, a: RoomAction) => void) {
    const cpus = st.players.filter((p) => p.cpu !== undefined);
    const a = st.activity;
    if (!cpus.length || !a) {
      if (!a) this.mem.clear();
      return;
    }
    for (const c of cpus) {
      const level = c.cpu!;
      const act2 = st.activity;
      if (!act2) return;
      let session: Session | null = null;
      if (act2.kind === 'party') {
        const p = act2.party;
        if (p.phase === 'session') session = p.session;
        else if (!p.final) {
          const pa = partyCpu(p, c.id, now, level, this.m(`party:${c.id}`));
          if (pa) act(c.id, { k: 'party', a: pa });
          continue;
        }
      } else session = act2.session;
      if (!session) continue;
      this.session(session, c.id, level, now, act);
    }
  }

  private session(s: Session, id: string, level: 0 | 1 | 2, now: number, act: (from: string, a: RoomAction) => void) {
    if (s.phase === 'intro') {
      const mm = this.m(`${s.id}:${id}`);
      mm.readyAt ??= now + 600 + Math.random() * 1400;
      if (now < mm.readyAt) return;
      const ps = participants(s);
      if (ps.includes(id) && !s.ready.includes(id)) act(id, { k: 'ready' });
      if (s.spectators.includes(id) && !s.predictions[id] && ps.length) act(id, { k: 'predict', target: pick(ps) });
      return;
    }
    if (s.phase !== 'playing') return;
    const def = gameById(s.gameId);
    if (!def?.cpu) return;
    const match = s.matches.find((m) => !m.ranking && m.players.includes(id));
    if (!match || !match.state) return;
    let out;
    try {
      out = def.cpu({ s: match.state, me: id, now, level, mem: this.m(`${match.id}:${id}`) });
    } catch (e) {
      console.warn('cpu error', e);
      return;
    }
    if (!out) return;
    for (const a of Array.isArray(out) ? out : [out]) act(id, { k: 'game', matchId: match.id, a });
  }
}
