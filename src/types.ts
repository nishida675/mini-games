import type { AnimalId } from './lib/animals';
import type { PartyState } from './party/logic';

export interface PlayerInfo {
  id: string;
  name: string;
  animal: AnimalId;
  connected: boolean;
  /** CPU の強さ(0:よわい 1:ふつう 2:つよい)。人なら undefined */
  cpu?: CpuLevel;
}

export type CpuLevel = 0 | 1 | 2;

/** party: パーティーモード用の短縮版 / full: フリープレイ用の通常版 */
export type GameMode = 'party' | 'full';

export interface Match {
  id: string;
  gameId: string;
  players: string[];
  teams?: string[][];
  state: any;
  ranking: string[][] | null;
}

export interface Session {
  id: string;
  gameId: string;
  mode: GameMode;
  title: string;
  phase: 'intro' | 'playing' | 'result';
  matches: Match[];
  spectators: string[];
  /** 観戦者の勝者予想: 観戦者ID → 予想したプレイヤーID */
  predictions: Record<string, string>;
  ready: string[];
  introDeadline: number;
  /** パーティーモードで獲得したコイン(結果表示用) */
  rewards?: Record<string, number>;
}

export interface FreeActivity {
  kind: 'free';
  gameId: string;
  round: number;
  alive: string[];
  /** 各ラウンドで負けた人(トーナメント用) */
  eliminated: string[][];
  session: Session | null;
  final: string[][] | null;
}

export interface PartyActivity {
  kind: 'party';
  party: PartyState;
}

export type Activity = FreeActivity | PartyActivity;

export interface RoomSettings {
  mode: 'party' | 'free';
  gameId: string;
  turns: number;
  bonus: boolean;
}

export interface RoomState {
  code: string;
  hostId: string;
  players: PlayerInfo[];
  settings: RoomSettings;
  activity: Activity | null;
}

/* ---- メッセージ ---- */

export type ClientMsg =
  | { t: 'hello'; pid: string; name: string; animal: AnimalId }
  | { t: 'ping'; c: number }
  | { t: 'act'; a: RoomAction };

export type HostMsg =
  | { t: 'welcome'; pid: string }
  | { t: 'reject'; reason: string }
  | { t: 'state'; s: RoomState }
  | { t: 'pong'; c: number; h: number }
  | { t: 'stamp'; from: string; s: string };

export type RoomAction =
  | { k: 'settings'; s: Partial<RoomSettings> }
  | { k: 'animal'; animal: AnimalId }
  | { k: 'start' }
  | { k: 'next' }
  | { k: 'lobby' }
  | { k: 'ready' }
  | { k: 'predict'; target: string }
  | { k: 'game'; matchId: string; a: any }
  | { k: 'party'; a: any }
  | { k: 'stamp'; s: string }
  | { k: 'cpuAdd' }
  | { k: 'cpuDel'; id: string }
  | { k: 'cpuLevel'; id: string; level: CpuLevel };
