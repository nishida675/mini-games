import Peer, { type DataConnection } from 'peerjs';
import { NetError, type Conn, type HostServer, type Network } from './transport';

const PREFIX = 'sumaho-party-v1-';

function wrap(dc: DataConnection, onClosed?: () => void): Conn {
  const msgCbs: ((m: any) => void)[] = [];
  const closeCbs: (() => void)[] = [];
  let closed = false;
  const fireClose = () => {
    if (closed) return;
    closed = true;
    closeCbs.forEach((cb) => cb());
    onClosed?.();
  };
  dc.on('data', (d) => msgCbs.forEach((cb) => cb(d)));
  dc.on('close', fireClose);
  dc.on('error', fireClose);
  // iceConnectionState が切れたときも close 扱い
  dc.peerConnection?.addEventListener?.('iceconnectionstatechange', () => {
    const s = dc.peerConnection?.iceConnectionState;
    if (s === 'failed' || s === 'closed' || s === 'disconnected') fireClose();
  });
  return {
    send: (m) => {
      if (!closed && dc.open) dc.send(m);
    },
    onMessage: (cb) => msgCbs.push(cb),
    onClose: (cb) => closeCbs.push(cb),
    close: () => {
      dc.close();
      fireClose();
    },
  };
}

export const peerNetwork: Network = {
  host(code) {
    return new Promise((resolve, reject) => {
      const peer = new Peer(PREFIX + code);
      let opened = false;
      peer.on('open', () => {
        opened = true;
        const cbs: ((c: Conn) => void)[] = [];
        peer.on('connection', (dc) => {
          dc.on('open', () => {
            const c = wrap(dc);
            cbs.forEach((cb) => cb(c));
          });
        });
        resolve({
          onConnection: (cb) => cbs.push(cb),
          close: () => peer.destroy(),
        } satisfies HostServer);
      });
      peer.on('disconnected', () => {
        // 仲介サーバーとの接続だけが切れた場合は再接続(ゲーム中の通信には影響しない)
        if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1000);
      });
      peer.on('error', (e: any) => {
        if (opened) return console.warn('peer error', e);
        peer.destroy();
        reject(e?.type === 'unavailable-id' ? new NetError('taken', 'この部屋番号は使用中です') : new NetError('network', '通信サーバーにつながりませんでした'));
      });
    });
  },
  connect(code) {
    return new Promise((resolve, reject) => {
      const peer = new Peer();
      let done = false;
      const fail = (e: NetError) => {
        if (done) return;
        done = true;
        peer.destroy();
        reject(e);
      };
      const timer = setTimeout(() => fail(new NetError('network', '接続がタイムアウトしました')), 15000);
      peer.on('open', () => {
        const dc = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        dc.on('open', () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(wrap(dc, () => peer.destroy()));
        });
      });
      peer.on('error', (e: any) => {
        clearTimeout(timer);
        fail(e?.type === 'peer-unavailable' ? new NetError('not-found', `部屋 ${code} が見つかりません`) : new NetError('network', 'つながりませんでした'));
      });
    });
  },
};
