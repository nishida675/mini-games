export type SquareType = 'plus' | 'minus' | 'event' | 'shop' | 'duel';

/** 1周24マス(7×7 の外周) */
export const BOARD: SquareType[] = [
  'plus', 'plus', 'event', 'plus', 'minus', 'shop', 'plus',
  'duel', 'plus', 'event', 'minus', 'plus', 'plus',
  'event', 'shop', 'plus', 'minus', 'plus', 'duel',
  'plus', 'event', 'minus', 'plus', 'plus',
];

export const SQUARE_INFO: Record<SquareType, { label: string; icon: string }> = {
  plus: { label: 'プラスマス', icon: '+3' },
  minus: { label: 'マイナスマス', icon: '−3' },
  event: { label: 'ハテナマス', icon: '?' },
  shop: { label: 'ショップ', icon: '🛒' },
  duel: { label: '対決マス', icon: '⚔️' },
};

/** マス番号 → 7×7 グリッドの位置(行・列, 1始まり) */
export function squarePos(i: number): { row: number; col: number } {
  if (i <= 6) return { row: 1, col: i + 1 };
  if (i <= 12) return { row: i - 5, col: 7 };
  if (i <= 18) return { row: 7, col: 7 - (i - 12) };
  return { row: 7 - (i - 18), col: 1 };
}

export type ItemId = 'double' | 'choose' | 'warp' | 'thief';

export const ITEMS: Record<ItemId, { name: string; price: number; icon: string; desc: string }> = {
  double: { name: 'ダブルサイコロ', price: 5, icon: '🎲', desc: 'サイコロを2個ふれる' },
  choose: { name: 'ぴったりサイコロ', price: 8, icon: '🎯', desc: '1〜6を自分で選べる' },
  warp: { name: 'ワープ札', price: 10, icon: '🌀', desc: 'ランダムな相手と場所を入れかえ' },
  thief: { name: 'どろぼう袋', price: 12, icon: '💰', desc: '選んだ相手からコインを最大10枚もらう' },
};

export const CROWN_PRICE = 15;
export const START_COINS = 10;
export const MAX_ITEMS = 2;
