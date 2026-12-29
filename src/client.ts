import { HostEngine } from './host/engine';
import type { Profile } from './lib/profile';
import { Clock } from './net/clock';
import { network } from './net';
import { loopbackPair, NetError, type Conn, type HostServer } from './net/transport';
import type { ClientMsg, HostMsg, RoomAction, RoomState } from './types';

export type Status = 'connecting' | 'online' | 'reconnecting' | 'closed';

export interface StampEvent {
  id: number;
  from: string;
  s: string;
}

/**
 * 各端末の「部屋への接続」。ホスト端末ではエンジンも同じタブで動かす。
 */
export class RoomClient {
  state: RoomState | null = null;
  status: Status = 'connecting';
  error: string | null = null;
  stamps: StampEvent[] = [];
  readonly clock = new Clock();
  private conn: Conn | null = null;
  private listeners = new Set<() => void>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private stampSeq = 0;
  private engine: HostEngine | null = null;
  private server: HostServer | null = null;
  private stopped = false;

  constructor(
    public code: string,
    public me: string,
    private profile: Profile,
    public isHost: boolean,
  ) {}

  static async create(me: string, profile: Profile): Promise<RoomClient> {
    for (let i = 0; i < 6; i++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      try {
        const server = await network.host(code);
        const client = new RoomClient(code, me, profile, true);
        const engine = new HostEngine(code, me);
        server.onConnection((c) => engine.attach(c));
        client.engine = engine;
        client.server = server;
        const [a, b] = loopbackPair();
        engine.attach(b);
        client.use(a);
        return client;
      } catch (e) {
        if (e instanceof NetError && e.kind === 'taken') continue;
        throw e;
      }
    }
    throw new NetError('network', '部屋を作れませんでした');
  }

  static async join(code: string, me: string, profile: Profile): Promise<RoomClient> {
    const conn = await network.connect(code);
    const client = new RoomClient(code, me, profile, false);
    client.use(conn);
    return client;
  }

  private use(conn: Conn) {
    this.conn = conn;
    conn.onMessage((m: HostMsg) => this.onMessage(m));
    conn.onClose(() => {
      if (this.conn !== conn) return;
      this.conn = null;
      if (!this.stopped && !this.isHost) void this.reconnect();
    });
    this.send({ t: 'hello', pid: this.me, name: this.profile.name, animal: this.profile.animal });
    this.startPing();
  }

  private async reconnect() {
    this.status = 'reconnecting';
    this.emit();
    for (let i = 0; i < 20 && !this.stopped; i++) {
      try {
        const conn = await network.connect(this.code);
        if (this.stopped) return conn.close();
        this.use(conn);
        return;
      } catch (e) {
        if (e instanceof NetError && e.kind === 'not-found' && i > 4) break;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    this.status = 'closed';
    this.error = 'ホストとの接続が切れました';
    this.emit();
  }

  private startPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    let n = 0;
    const ping = () => this.send({ t: 'ping', c: performance.timeOrigin + performance.now() });
    // 最初は細かく測って、そのあとは3秒おき
    const fast = setInterval(() => {
      ping();
      if (++n >= 6) clearInterval(fast);
    }, 150);
    this.pingTimer = setInterval(ping, 3000);
  }

  private onMessage(m: HostMsg) {
    switch (m.t) {
      case 'welcome':
        this.status = 'online';
        this.error = null;
        break;
      case 'reject':
        this.status = 'closed';
        this.error = m.reason;
        this.stop();
        break;
      case 'state':
        this.state = m.s;
        break;
      case 'pong':
        this.clock.addSample(m.c, m.h);
        return;
      case 'stamp': {
        const ev = { id: ++this.stampSeq, from: m.from, s: m.s };
        this.stamps = [...this.stamps.slice(-5), ev];
        setTimeout(() => {
          this.stamps = this.stamps.filter((x) => x !== ev);
          this.emit();
        }, 2500);
        break;
      }
    }
    this.emit();
  }

  private send(m: ClientMsg) {
    this.conn?.send(m);
  }

  act = (a: RoomAction) => this.send({ t: 'act', a });

  hostNow = () => this.clock.hostNow();

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  private version = 0;
  getVersion = () => this.version;

  private emit() {
    this.version++;
    this.listeners.forEach((cb) => cb());
  }

  stop() {
    this.stopped = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.conn?.close();
    this.engine?.destroy();
    this.server?.close();
  }
}
