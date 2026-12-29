/** ホストとの時計のずれを測る。hostNow() はホスト基準の時刻(ms) */
export const localNow = () => performance.timeOrigin + performance.now();

export class Clock {
  private offset = 0;
  private best = Infinity;
  private samples: { rtt: number; off: number }[] = [];

  hostNow = () => localNow() + this.offset;

  addSample(sentAt: number, hostTime: number) {
    const recv = localNow();
    const rtt = recv - sentAt;
    const off = hostTime - (sentAt + recv) / 2;
    this.samples.push({ rtt, off });
    if (this.samples.length > 12) this.samples.shift();
    // 往復時間が最も短いサンプルを信用する
    const bestSample = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    this.offset = bestSample.off;
    this.best = bestSample.rtt;
  }

  get rtt() {
    return this.best;
  }
}
