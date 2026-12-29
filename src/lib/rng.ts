/** シード付き乱数(全員で同じ並びを作るときに使う) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: readonly T[], rnd: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function randInt(min: number, max: number, rnd: () => number = Math.random): number {
  return min + Math.floor(rnd() * (max - min + 1));
}

export function pick<T>(arr: readonly T[], rnd: () => number = Math.random): T {
  return arr[Math.floor(rnd() * arr.length)];
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** 値でグループ化した順位を作る(better(a,b) が負なら a が上位) */
export function rankBy<T>(items: T[], key: (t: T) => string, cmp: (a: T, b: T) => number): string[][] {
  const sorted = [...items].sort(cmp);
  const groups: string[][] = [];
  let prev: T | undefined;
  for (const it of sorted) {
    if (prev !== undefined && cmp(prev, it) === 0) groups[groups.length - 1].push(key(it));
    else groups.push([key(it)]);
    prev = it;
  }
  return groups;
}
