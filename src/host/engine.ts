import { gameById, GAMES, playableWith } from '../games/registry';
import { ANIMALS, type AnimalId } from '../lib/animals';
import { localNow } from '../net/clock';
import type { Conn } from '../net/transport';
import { partyAction, partyTick, startParty } from '../party/logic';
import type { ClientMsg, HostMsg, PlayerInfo, RoomAction, RoomState } from '../types';
import { freeNext, isDecisive, startFree } from './free';
import { sessionAction, sessionTick } from './session';

const MAX_PLAYERS = 8;
const TICK_MS = 50;

/**
 * ホスト端末で動く部屋の本体。ゲームの正しい状態はここだけが持ち、
 * 参加者からの操作を受けて状態を更新し、全員に配る。
 */
export class HostEngine {
  state: RoomState;
  private conns = new Map<string, Conn>();
  private dirty = true;
  private timer: ReturnType<typeof setInterval>;

  constructor(code: string, hostId: string) {
    this.state = {
      code,
      hostId,
      players: [],
      settings: { mode: 'party', gameId: GAMES[0].id, turns: 5, bonus: true },
      activity: null,
    };
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  destroy() {
    clearInterval(this.timer);
    this.conns.forEach((c) => c.close());
  }

  /** 新しい接続(ホスト自身のループバックも含む) */
  attach(conn: Conn) {
    let pid: string | null = null;
    conn.onMessage((m: ClientMsg) => {
      if (m.t === 'ping') return conn.send({ t: 'pong', c: m.c, h: localNow() } satisfies HostMsg);
      if (m.t === 'hello') {
        const res = this.join(m.pid, m.name, m.animal);
        if (res) return conn.send({ t: 'reject', reason: res } satisfies HostMsg);
        pid = m.pid;
        const old = this.conns.get(pid);
        if (old && old !== conn) old.close();
        this.conns.set(pid, conn);
        conn.send({ t: 'welcome', pid } satisfies HostMsg);
        conn.send({ t: 'state', s: this.state } satisfies HostMsg);
        return;
      }
      if (m.t === 'act' && pid) this.act(pid, m.a);
    });
    conn.onClose(() => {
      if (!pid || this.conns.get(pid) !== conn) return;
      this.conns.delete(pid);
      const p = this.player(pid);
      if (p) p.connected = false;
      this.dirty = true;
    });
  }

  private player(id: string): PlayerInfo | undefined {
    return this.state.players.find((p) => p.id === id);
  }

  private connected = (id: string) => !!this.player(id)?.connected;
  private names = (id: string) => this.player(id)?.name ?? '???';

  private join(pid: string, name: string, animal: AnimalId): string | null {
    const existing = this.player(pid);
    if (existing) {
      existing.connected = true;
      existing.name = name.slice(0, 10) || existing.name;
      this.dirty = true;
      return null;
    }
    if (this.state.players.length >= MAX_PLAYERS) return `満員です(最大${MAX_PLAYERS}人)`;
    const used = new Set(this.state.players.map((p) => p.animal));
    const a = used.has(animal) ? ANIMALS.find((x) => !used.has(x.id))!.id : animal;
    this.state.players.push({ id: pid, name: name.slice(0, 10) || 'ななし', animal: a, connected: true });
    this.dirty = true;
    return null;
  }

  private act(from: string, a: RoomAction) {
    const now = localNow();
    const isHost = from === this.state.hostId;
    const st = this.state;
    let changed = false;

    switch (a.k) {
      case 'stamp':
        this.broadcast({ t: 'stamp', from, s: String(a.s).slice(0, 8) });
        return;
      case 'animal': {
        const p = this.player(from);
        if (p && !st.activity && !st.players.some((x) => x.animal === a.animal && x.id !== from) && ANIMALS.some((x) => x.id === a.animal)) {
          p.animal = a.animal;
          changed = true;
        }
        break;
      }
      case 'settings':
        if (isHost && !st.activity) {
          const s = a.s;
          if (s.mode === 'party' || s.mode === 'free') st.settings.mode = s.mode;
          if (s.gameId && gameById(s.gameId)) st.settings.gameId = s.gameId;
          if (s.turns && [5, 10, 15].includes(s.turns)) st.settings.turns = s.turns;
          if (typeof s.bonus === 'boolean') st.settings.bonus = s.bonus;
          changed = true;
        }
        break;
      case 'start': {
        if (!isHost) break;
        const ids = st.players.filter((p) => p.connected).map((p) => p.id);
        if (st.settings.mode === 'party') {
          if (st.activity || ids.length < 2) break;
          st.activity = { kind: 'party', party: startParty(ids, st.settings.turns, st.settings.bonus, now) };
        } else {
          const g = gameById(st.settings.gameId);
          const again = st.activity?.kind === 'free' && st.activity.final;
          if (!g || (st.activity && !again) || !playableWith(g, ids.length)) break;
          st.activity = startFree(g.id, ids, now);
        }
        changed = true;
        break;
      }
      case 'lobby':
        if (isHost && st.activity) {
          st.activity = null;
          changed = true;
        }
        break;
      case 'next':
        if (isHost && st.activity?.kind === 'free') {
          freeNext(st.activity, now);
          changed = true;
        }
        break;
      default: {
        const act = st.activity;
        if (act?.kind === 'party') changed = partyAction(act.party, from, a, now, this.names, this.connected, isHost);
        else if (act?.kind === 'free' && act.session) changed = sessionAction(act.session, from, a, now, this.connected);
      }
    }
    if (changed) this.dirty = true;
  }

  private tick() {
    const now = localNow();
    const act = this.state.activity;
    if (act?.kind === 'party') {
      if (partyTick(act.party, now, this.names, this.connected)) this.dirty = true;
    } else if (act?.kind === 'free' && act.session && !act.final) {
      if (sessionTick(act.session, now, this.connected)) this.dirty = true;
      if (act.session.phase === 'result' && isDecisive(act)) {
        freeNext(act, now);
        this.dirty = true;
      }
    }
    if (this.dirty) {
      this.dirty = false;
      this.broadcast({ t: 'state', s: this.state });
    }
  }

  private broadcast(m: HostMsg) {
    this.conns.forEach((c) => c.send(m));
  }
}
