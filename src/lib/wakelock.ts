/** 画面が消えないようにする(対応ブラウザのみ) */
let sentinel: { release: () => Promise<void> } | null = null;
let wanted = false;

async function request() {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (wl && document.visibilityState === 'visible') sentinel = await wl.request('screen');
  } catch {
    /* 非対応 */
  }
}

document.addEventListener('visibilitychange', () => {
  if (wanted && document.visibilityState === 'visible') void request();
});

export function keepScreenOn(on: boolean) {
  wanted = on;
  if (on) void request();
  else {
    void sentinel?.release();
    sentinel = null;
  }
}
