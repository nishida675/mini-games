import { gameById } from '../games/registry';
import { shuffle } from '../lib/rng';
import type { FreeActivity } from '../types';
import { createSession, groupPlayers, matchWinners, mergedRanking } from './session';

/** フリープレイ: 1つのゲームを通常版で遊ぶ。1対1を3人以上で遊ぶときはトーナメント */
export function startFree(gameId: string, players: string[], now: number): FreeActivity {
  const act: FreeActivity = { kind: 'free', gameId, round: 0, alive: shuffle(players), eliminated: [], session: null, final: null };
  startRound(act, now);
  return act;
}

function startRound(act: FreeActivity, now: number) {
  const def = gameById(act.gameId)!;
  act.round += 1;
  const { groups, spectators } = def.format === '1v1' ? pairs(act.alive) : groupPlayers(def.format, act.alive, def.maxPlayers);
  const tournament = def.format === '1v1' && (act.round > 1 || act.alive.length > 2);
  const title = !tournament ? def.title : act.alive.length === 2 ? '決勝' : `トーナメント ${act.round}回戦`;
  act.session = createSession(act.gameId, 'full', groups, spectators, now, title);
}

function pairs(ids: string[]) {
  const groups: { players: string[] }[] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) groups.push({ players: [ids[i], ids[i + 1]] });
  return { groups, spectators: ids.length % 2 ? [ids[ids.length - 1]] : [] };
}

/** セッション結果が出た後、ホストが「つぎへ」を押したとき */
export function freeNext(act: FreeActivity, now: number) {
  const s = act.session;
  if (!s || s.phase !== 'result' || act.final) return;
  const def = gameById(act.gameId)!;
  if (def.format !== '1v1') {
    const r = def.format === 'team' ? s.matches[0].ranking! : mergedRanking(s);
    act.final = [...r, ...(s.spectators.length ? [s.spectators] : [])];
    return;
  }
  const winners = matchWinners(s);
  const losers = act.alive.filter((p) => !winners.includes(p) && !s.spectators.includes(p));
  const next = [...winners, ...s.spectators]; // シードの人は勝ち上がり
  act.eliminated.push(losers);
  if (next.length <= 1) {
    act.final = [next, ...[...act.eliminated].reverse().filter((g) => g.length)];
    return;
  }
  act.alive = shuffle(next);
  startRound(act, now);
}

/** この回の結果で最終順位が決まるか(決まるなら自動で確定する) */
export function isDecisive(act: FreeActivity): boolean {
  return gameById(act.gameId)!.format !== '1v1' || act.alive.length === 2;
}
