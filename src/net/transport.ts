/** 通信の抽象化。PeerJS 以外(Firebase など)に差し替えられるようにする */
export interface Conn {
  send(msg: unknown): void;
  onMessage(cb: (msg: any) => void): void;
  onClose(cb: () => void): void;
  close(): void;
}

export interface HostServer {
  onConnection(cb: (c: Conn) => void): void;
  close(): void;
}

export interface Network {
  host(code: string): Promise<HostServer>;
  connect(code: string): Promise<Conn>;
}

export class NetError extends Error {
  constructor(public kind: 'not-found' | 'taken' | 'network', message: string) {
    super(message);
  }
}

/** 同じタブ内のホストとクライアントをつなぐ(ホスト自身の画面用) */
export function loopbackPair(): [Conn, Conn] {
  const mk = () => ({ msg: [] as ((m: any) => void)[], close: [] as (() => void)[], closed: false });
  const a = mk();
  const b = mk();
  const side = (self: ReturnType<typeof mk>, other: ReturnType<typeof mk>): Conn => ({
    send(msg) {
      if (self.closed) return;
      const copy = JSON.parse(JSON.stringify(msg));
      queueMicrotask(() => other.msg.forEach((cb) => cb(copy)));
    },
    onMessage(cb) {
      self.msg.push(cb);
    },
    onClose(cb) {
      self.close.push(cb);
    },
    close() {
      if (self.closed) return;
      self.closed = other.closed = true;
      self.close.forEach((cb) => cb());
      other.close.forEach((cb) => cb());
    },
  });
  return [side(a, b), side(b, a)];
}
