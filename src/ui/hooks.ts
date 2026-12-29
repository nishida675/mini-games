import { useEffect, useRef, useState } from 'react';

/** 毎フレーム再描画して、ホスト基準の現在時刻を返す */
export function useNow(now: () => number, active = true): number {
  const [, setT] = useState(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      setT((x) => x + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return now();
}

/** 値が変わったときに一度だけ処理する */
export function useOnChange<T>(value: T, fn: (v: T, prev: T | undefined) => void) {
  const prev = useRef<T | undefined>(undefined);
  useEffect(() => {
    if (prev.current !== value) {
      fn(value, prev.current);
      prev.current = value;
    }
  });
}
