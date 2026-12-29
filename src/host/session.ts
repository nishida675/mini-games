import { gameById } from '../games/registry';
import { shuffle, uid } from '../lib/rng';
import type { GameMode, Match, Session } from '../types';

const INTRO_TIMEOUT = 30000;

/** 参加者を試合に分ける(全員戦 / 1対1ペア / 2チーム) */
export function groupPlayers(format: 'ffa' | '1v1' | 'team', players: string[]): { groups: { players: string[]; teams?: string[][] }[]; spectators: string[] } {
  const ps = shuffle(players);
  if (format === 'ffa') return { groups: [{ players: ps }], spectators: [] };
  if (format === 'team') {
    const half = Math.floor(ps.length / 2);
    const teams = [ps.slice(0, half), ps.slice(half, half * 2)];
    return { groups: [{ players: ps.slice(0, half * 2), teams }], spectators: ps.slice(half * 2) };
  }
  const groups: { players: string[] }[] = [];
  for (let i = 0; i + 1 < ps.length; i += 2) groups.push({ players: [ps[i], ps[i + 1]] });
  return { groups, spectators: ps.length % 2 ? [ps[ps.length - 1]] : [] };
}

export function createSession(gameId: string, mode: GameMode, groups: { players: string[]; teams?: string[][] }[], spectators: string[], now: number, title: string): Session {
  return {
    id: uid(),
    gameId,
    mode,
    title,
    phase: 'intro',
    matches: groups.map((g) => ({ id: uid(), gameId, players: g.players, teams: g.teams, state: null, ranking: null })),
    spectators,
    predictions: {},
    ready: [],
    introDeadline: now + INTRO_TIMEOUT,
  };
}

export const participants = (s: Session) => s.matches.flatMap((m) => m.players);

function startPlaying(s: Session, now: number) {
  const def = gameById(s.gameId)!;
  s.phase = 'playing';
  for (const m of s.matches) m.state = def.init(m.players, s.mode, now, m.teams);
}

function checkFinished(s: Session, m: Match): boolean {
  const def = gameById(s.gameId)!;
  if (m.ranking) return false;
  const r = def.ranking(m.state);
  if (!r) return false;
  m.ranking = r;
  if (s.matches.every((x) => x.ranking)) s.phase = 'result';
  return true;
}

/** 戻り値: 状態が変わったか */
export function sessionAction(s: Session, from: string, a: { k: string; [x: string]: any }, now: number, connected: (id: string) => boolean): boolean {
  if (a.k === 'ready' && s.phase === 'intro') {
    if (!s.ready.includes(from)) s.ready.push(from);
    if (participants(s).every((p) => s.ready.includes(p) || !connected(p))) startPlaying(s, now);
    return true;
  }
  if (a.k === 'predict' && s.phase !== 'result' && s.spectators.includes(from) && participants(s).includes(a.target)) {
    s.predictions[from] = a.target;
    return true;
  }
  if (a.k === 'game' && s.phase === 'playing') {
    const m = s.matches.find((x) => x.id === a.matchId);
    if (!m || m.ranking || !m.players.includes(from)) return false;
    const def = gameById(s.gameId)!;
    const changed = def.action(m.state, a.a, from, now);
    if (changed) checkFinished(s, m);
    return changed;
  }
  return false;
}

export function sessionTick(s: Session, now: number, connected: (id: string) => boolean): boolean {
  if (s.phase === 'intro') {
    const all = participants(s).every((p) => s.ready.includes(p) || !connected(p));
    if (now > s.introDeadline || all) {
      startPlaying(s, now);
      return true;
    }
    return false;
  }
  if (s.phase !== 'playing') return false;
  const def = gameById(s.gameId)!;
  let changed = false;
  for (const m of s.matches) {
    if (m.ranking) continue;
    if (def.tick?.(m.state, now)) changed = true;
    if (checkFinished(s, m)) changed = true;
  }
  return changed;
}

/** 1対1の試合の勝者 */
export function matchWinners(s: Session): string[] {
  return s.matches.flatMap((m) => m.ranking?.[0] ?? []);
}
