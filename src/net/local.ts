import { NetError, type Conn, type HostServer, type Network } from './transport';
import { uid } from '../lib/rng';

/**
 * 開発用: 同じブラウザの複数タブを BroadcastChannel でつなぐ(URL に ?net=local)。
 * インターネット無しで動作確認できる。
 */
type Packet =
  | { k: 'connect'; from: string }
  | { k: 'accept'; to: string }
  | { k: 'data'; from: string; to: string; d: unknown }
  | { k: 'close'; from: string; to: string };

function makeConn(ch: BroadcastChannel, me: string, other: string): Conn & { _recv(d: unknown): void; _closed(): void } {
  const msgCbs: ((m: any) => void)[] = [];
  const closeCbs: (() => void)[] = [];
  let closed = false;
  return {
    send: (d) => !closed && ch.postMessage({ k: 'data', from: me, to: other, d } satisfies Packet),
    onMessage: (cb) => msgCbs.push(cb),
    onClose: (cb) => closeCbs.push(cb),
    close() {
      if (closed) return;
      ch.postMessage({ k: 'close', from: me, to: other } satisfies Packet);
      this._closed();
    },
    _recv: (d) => msgCbs.forEach((cb) => cb(d)),
    _closed() {
      if (closed) return;
      closed = true;
      closeCbs.forEach((cb) => cb());
    },
  };
}

export const localNetwork: Network = {
  async host(code) {
    const ch = new BroadcastChannel('sp-local-' + code);
    const me = 'host';
    const conns = new Map<string, ReturnType<typeof makeConn>>();
    const cbs: ((c: Conn) => void)[] = [];
    ch.onmessage = (ev: MessageEvent<Packet>) => {
      const p = ev.data;
      if (p.k === 'connect') {
        const c = makeConn(ch, me, p.from);
        conns.set(p.from, c);
        ch.postMessage({ k: 'accept', to: p.from } satisfies Packet);
        cbs.forEach((cb) => cb(c));
      } else if (p.k === 'data' && p.to === me) conns.get(p.from)?._recv(p.d);
      else if (p.k === 'close' && p.to === me) conns.get(p.from)?._closed();
    };
    window.addEventListener('beforeunload', () => conns.forEach((c) => c.close()));
    const server: HostServer = { onConnection: (cb) => cbs.push(cb), close: () => ch.close() };
    return server;
  },
  connect(code) {
    return new Promise((resolve, reject) => {
      const ch = new BroadcastChannel('sp-local-' + code);
      const me = uid();
      let conn: ReturnType<typeof makeConn> | null = null;
      const timer = setTimeout(() => {
        ch.close();
        reject(new NetError('not-found', `部屋 ${code} が見つかりません`));
      }, 1500);
      ch.onmessage = (ev: MessageEvent<Packet>) => {
        const p = ev.data;
        if (p.k === 'accept' && p.to === me && !conn) {
          clearTimeout(timer);
          conn = makeConn(ch, me, 'host');
          window.addEventListener('beforeunload', () => conn?.close());
          resolve(conn);
        } else if (p.k === 'data' && p.to === me) conn?._recv(p.d);
        else if (p.k === 'close' && p.to === me) conn?._closed();
      };
      ch.postMessage({ k: 'connect', from: me } satisfies Packet);
    });
  },
};
