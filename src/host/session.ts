import { gameById } from '../games/registry';
import { shuffle, uid } from '../lib/rng';
import type { GameMode, Match, Session } from '../types';

const INTRO_TIMEOUT = 30000;

/** 参加者を試合に分ける(全員戦 / 1対1ペア / 2チーム) */
export function groupPlayers(format: 'ffa' | '1v1' | 'team', players: string[], maxPlayers = 99): { groups: { players: string[]; teams?: string[][] }[]; spectators: string[] } {
  const ps = shuffle(players);
  if (format === 'ffa') {
    // 上限を超えたら、できるだけ同じ人数になるように組分け
    const k = Math.ceil(ps.length / maxPlayers);
    const groups = Array.from({ length: k }, (_, i) => ({ players: ps.filter((_, j) => j % k === i) }));
    return { groups, spectators: [] };
  }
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

/** 試合内の順位(1始まり)を返す */
export function placesOf(ranking: string[][]): Record<string, number> {
  const out: Record<string, number> = {};
  let place = 1;
  for (const g of ranking) {
    for (const id of g) out[id] = place;
    place += g.length;
  }
  return out;
}

/** 組分けした試合の順位を「各組の同じ順位どうし」でまとめる */
export function mergedRanking(s: Session): string[][] {
  const places: Record<string, number> = {};
  for (const m of s.matches) Object.assign(places, placesOf(m.ranking ?? []));
  const byPlace = new Map<number, string[]>();
  for (const [id, p] of Object.entries(places)) byPlace.set(p, [...(byPlace.get(p) ?? []), id]);
  return [...byPlace.entries()].sort((a, b) => a[0] - b[0]).map(([, ids]) => ids);
}
