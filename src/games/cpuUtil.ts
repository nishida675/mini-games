import type { CpuLevel } from '../types';

/** CPU 用の小道具 */

/** 強さごとの値 [よわい, ふつう, つよい] */
export const lv = <T>(level: CpuLevel, v: [T, T, T]): T => v[level];

/** 標準正規分布 */
export function gauss(): number {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

export const CPU_LEVEL_NAME = ['よわい', 'ふつう', 'つよい'] as const;
