import { baseball } from './baseball';
import { golf } from './golf';
import { mash } from './mash';
import { numbertouch } from './numbertouch';
import { pk } from './pk';
import { quickdraw } from './quickdraw';
import { race } from './race';
import { sniper } from './sniper';
import { stopwatch } from './stopwatch';
import type { GameDef } from './types';

/** 対決マス(1対1)で使えるゲーム */
export const duelGames = () => GAMES.filter((g) => g.format === '1v1' || g.duel);

/** ミニゲーム一覧。ここに足すとフリープレイにもパーティーモードにも出る */
export const GAMES: GameDef[] = [mash, stopwatch, numbertouch, quickdraw, pk, baseball, race, golf, sniper];

export const gameById = (id: string): GameDef | undefined => GAMES.find((g) => g.id === id);

/** その人数で遊べるか(1対1は3人以上ならトーナメント/ペア戦、チーム戦は偶数人数) */
export function playableWith(g: GameDef, n: number): boolean {
  if (g.format === '1v1') return n >= 2;
  if (g.format === 'team') return n >= 4 && n % 2 === 0 && n <= g.maxPlayers;
  return n >= g.minPlayers; // 上限を超えたら組分け(session.groupPlayers)
}
