import type { FC } from 'react';
import type { CpuLevel, GameMode, PlayerInfo } from '../types';

export interface GameViewProps<S = any, A = any> {
  state: S;
  me: string;
  /** この試合の参加者 */
  players: PlayerInfo[];
  teams?: string[][];
  send: (a: A) => void;
  /** ホスト基準の現在時刻 */
  now: () => number;
  spectator: boolean;
}

/**
 * ミニゲームの定義。init / action / tick はホスト端末で動く(状態を直接書き換え、変化があれば true を返す)。
 * View は全員の端末で動く。
 */
export interface GameDef<S = any, A = any> {
  id: string;
  title: string;
  emoji: string;
  howTo: string[];
  format: 'ffa' | '1v1' | 'team';
  /** 全員戦だが maxPlayers を超えたら組分けして同時に遊ぶ */
  minPlayers: number;
  maxPlayers: number;
  /** パーティーの対決マス(1対1)でも使えるか */
  duel?: boolean;
  init(players: string[], mode: GameMode, now: number, teams?: string[][]): S;
  action(s: S, a: A, from: string, now: number): boolean;
  tick?(s: S, now: number): boolean;
  /** 終わっていれば順位(同順位はまとめる)、まだなら null */
  ranking(s: S): string[][] | null;
  /**
   * CPU の操作(ホストで 50ms ごとに呼ばれる)。送りたい操作を返す。
   * mem はその CPU・その試合だけの作業メモ(state には入らない)
   */
  cpu?(c: CpuCtx<S>): A | A[] | null | void;
  View: FC<GameViewProps<S, A>>;
}

export interface CpuCtx<S = any> {
  s: S;
  me: string;
  now: number;
  level: CpuLevel;
  mem: Record<string, any>;
}

/** 開始前のカウントダウン(ms) */
export const COUNTDOWN = 3000;
