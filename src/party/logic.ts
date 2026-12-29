import { GAMES, gameById, playableWith } from '../games/registry';
import { createSession, groupPlayers, sessionAction, sessionTick } from '../host/session';
import { pick, randInt, shuffle } from '../lib/rng';
import type { Session } from '../types';
import { BOARD, CROWN_PRICE, ITEMS, MAX_ITEMS, START_COINS, type ItemId } from './board';

export interface PartyPlayer {
  id: string;
  coins: number;
  crowns: number;
  pos: number;
  items: ItemId[];
  doubleNext: boolean;
  stats: { mgCoins: number; maxCoins: number; events: number };
}

export type PartyPhase = 'order' | 'preroll' | 'dice' | 'moving' | 'crown' | 'shop' | 'duel-pick' | 'land' | 'session' | 'mg-result' | 'bonus' | 'final';

export interface Bonus {
  title: string;
  desc: string;
  winners: string[];
}

export interface PartyState {
  turn: number;
  maxTurns: number;
  crownPrice: number;
  useBonus: boolean;
  order: string[];
  cur: number;
  players: Record<string, PartyPlayer>;
  crownAt: number[];
  phase: PartyPhase;
  phaseUntil: number;
  msg: string;
  dice: number[] | null;
  remaining: number;
  /** 直近のコイン増減(演出用) */
  delta: Record<string, number>;
  session: Session | null;
  sessionKind: 'minigame' | 'duel' | null;
  duel: { a: string; b: string } | null;
  lastGameId: string | null;
  bonuses: Bonus[];
  final: string[][] | null;
}

export type PartyAction =
  | { k: 'roll' }
  | { k: 'use'; item: ItemId; value?: number; target?: string }
  | { k: 'crown'; buy: boolean }
  | { k: 'buy'; item: ItemId | null }
  | { k: 'duel'; target: string }
  | { k: 'next' };

type Names = (id: string) => string;
type Connected = (id: string) => boolean;

const STEP_MS = 320;

export function startParty(ids: string[], turns: number, useBonus: boolean, now: number): PartyState {
  const order = shuffle(ids);
  const players: Record<string, PartyPlayer> = {};
  for (const id of ids) players[id] = { id, coins: START_COINS, crowns: 0, pos: 0, items: [], doubleNext: false, stats: { mgCoins: 0, maxCoins: START_COINS, events: 0 } };
  const plus = BOARD.map((t, i) => (t === 'plus' && i !== 0 ? i : -1)).filter((i) => i >= 0);
  const first = pick(plus.filter((i) => i >= 5 && i <= 10));
  const second = pick(plus.filter((i) => i >= 15));
  return {
    turn: 1,
    maxTurns: turns,
    crownPrice: turns <= 5 ? CROWN_PRICE : 20,
    useBonus,
    order,
    cur: 0,
    players,
    crownAt: [first, second],
    phase: 'order',
    phaseUntil: now + 3500,
    msg: '順番が決まりました!',
    dice: null,
    remaining: 0,
    delta: {},
    session: null,
    sessionKind: null,
    duel: null,
    lastGameId: null,
    bonuses: [],
    final: null,
  };
}

const curId = (p: PartyState) => p.order[p.cur];
const isLastTurn = (p: PartyState) => p.turn === p.maxTurns;

function addCoins(p: PartyState, id: string, n: number): number {
  const pl = p.players[id];
  const before = pl.coins;
  pl.coins = Math.max(0, pl.coins + n);
  pl.stats.maxCoins = Math.max(pl.stats.maxCoins, pl.coins);
  const real = pl.coins - before;
  p.delta[id] = (p.delta[id] ?? 0) + real;
  return real;
}

function beginTurnFor(p: PartyState, now: number, names: Names, connected: Connected) {
  p.phase = 'preroll';
  p.dice = null;
  p.delta = {};
  const id = curId(p);
  p.msg = `${names(id)} の番です`;
  // つながっていない人は自動でサイコロ
  p.phaseUntil = connected(id) ? 0 : now + 1500;
}

function nextPlayer(p: PartyState, now: number, names: Names, connected: Connected) {
  p.cur += 1;
  if (p.cur >= p.order.length) startMinigame(p, now, names);
  else beginTurnFor(p, now, names, connected);
}

function roll(p: PartyState, now: number, fixed?: number) {
  const pl = p.players[curId(p)];
  if (fixed) p.dice = [fixed];
  else if (pl.doubleNext) p.dice = [randInt(1, 6), randInt(1, 6)];
  else p.dice = [randInt(1, 6)];
  pl.doubleNext = false;
  p.remaining = p.dice.reduce((a, b) => a + b, 0);
  p.phase = 'dice';
  p.phaseUntil = now + 1300;
}

function relocateCrown(p: PartyState, idx: number) {
  const pos = p.players[curId(p)].pos;
  const cands = BOARD.map((t, i) => (t === 'plus' && i !== 0 && i !== pos && !p.crownAt.includes(i) && Math.abs(i - pos) > 3 ? i : -1)).filter((i) => i >= 0);
  p.crownAt[idx] = pick(cands);
}

function step(p: PartyState, now: number, names: Names, connected: Connected) {
  const pl = p.players[curId(p)];
  pl.pos = (pl.pos + 1) % BOARD.length;
  p.remaining -= 1;
  if (p.crownAt.includes(pl.pos) && pl.coins >= p.crownPrice) {
    p.phase = 'crown';
    p.msg = `王冠マス! コイン${p.crownPrice}枚で王冠と交換する?`;
    p.phaseUntil = now + (connected(pl.id) ? 20000 : 1000);
    return;
  }
  if (p.crownAt.includes(pl.pos) && p.remaining === 0) {
    p.msg = `王冠マス! でもコインが${p.crownPrice}枚ないので交換できない…`;
  }
  continueMove(p, now, names, connected);
}

function continueMove(p: PartyState, now: number, names: Names, connected: Connected) {
  if (p.remaining > 0) {
    p.phase = 'moving';
    p.phaseUntil = now + STEP_MS;
  } else land(p, now, names, connected);
}

function land(p: PartyState, now: number, names: Names, connected: Connected) {
  const id = curId(p);
  const pl = p.players[id];
  const type = BOARD[pl.pos];
  const m = isLastTurn(p) ? 2 : 1;
  const bonusText = m === 2 ? '(ラストターンで2倍!)' : '';
  p.phase = 'land';
  p.phaseUntil = now + 2400;
  switch (type) {
    case 'plus':
      addCoins(p, id, 3 * m);
      p.msg = `プラスマス! コイン +${3 * m} ${bonusText}`;
      break;
    case 'minus': {
      const lost = -addCoins(p, id, -3 * m);
      p.msg = `マイナスマス… コイン −${lost} ${bonusText}`;
      break;
    }
    case 'event':
      pl.stats.events += 1;
      p.msg = runEvent(p, id, names, m);
      p.phaseUntil = now + 3200;
      break;
    case 'shop': {
      const cheapest = Math.min(...Object.values(ITEMS).map((i) => i.price));
      if (pl.items.length >= MAX_ITEMS) p.msg = 'ショップ! でもアイテムがいっぱいで持てない';
      else if (pl.coins < cheapest) p.msg = 'ショップ! でもコインが足りない…';
      else {
        p.phase = 'shop';
        p.msg = 'ショップ! アイテムを買う?';
        p.phaseUntil = now + (connected(id) ? 25000 : 800);
      }
      break;
    }
    case 'duel':
      p.phase = 'duel-pick';
      p.msg = '対決マス! 勝負する相手を選んでね(勝つと相手からコイン最大10枚)';
      p.phaseUntil = now + (connected(id) ? 20000 : 800);
      break;
  }
}

function runEvent(p: PartyState, id: string, names: Names, m: number): string {
  const others = p.order.filter((x) => x !== id);
  const kind = pick(['shuffle', 'swap', 'steal', 'double', 'rain'] as const);
  switch (kind) {
    case 'shuffle': {
      const coins = shuffle(p.order.map((x) => p.players[x].coins));
      p.order.forEach((x, i) => addCoins(p, x, coins[i] - p.players[x].coins));
      return 'ハテナ! 全員のコインをシャッフル!';
    }
    case 'swap': {
      const leader = [...others].sort((a, b) => p.players[b].crowns - p.players[a].crowns || p.players[b].coins - p.players[a].coins)[0];
      const a = p.players[id];
      const b = p.players[leader];
      if (b.crowns > a.crowns || (b.crowns === a.crowns && b.coins > a.coins)) {
        [a.pos, b.pos] = [b.pos, a.pos];
        return `ハテナ! トップの ${names(leader)} と場所を入れかえ!`;
      }
      addCoins(p, id, 5 * m);
      return `ハテナ! あなたがトップなのでコイン +${5 * m}`;
    }
    case 'steal': {
      const target = pick(others);
      const got = -addCoins(p, target, -5 * m);
      addCoins(p, id, got);
      return `ハテナ! ${names(target)} からコインを ${got} 枚もらった!`;
    }
    case 'double':
      p.players[id].doubleNext = true;
      return 'ハテナ! 次のサイコロが2個になる!';
    case 'rain':
      p.order.forEach((x) => addCoins(p, x, 3 * m));
      return `ハテナ! コインの雨! 全員 +${3 * m}`;
  }
}

function startMinigame(p: PartyState, now: number, names: Names) {
  const n = p.order.length;
  const cands = GAMES.filter((g) => playableWith(g, n));
  const pool = cands.length > 1 ? cands.filter((g) => g.id !== p.lastGameId) : cands;
  const g = pick(pool);
  p.lastGameId = g.id;
  const { groups, spectators } = groupPlayers(g.format, p.order);
  p.session = createSession(g.id, 'party', groups, spectators, now, `ミニゲーム! ${g.title}`);
  p.sessionKind = 'minigame';
  p.phase = 'session';
  p.msg = `ミニゲーム: ${g.title}`;
  p.delta = {};
  void names;
}

function startDuel(p: PartyState, target: string, now: number, names: Names) {
  const id = curId(p);
  const cands = GAMES.filter((g) => g.format === '1v1');
  const g = pick(cands);
  p.duel = { a: id, b: target };
  p.session = createSession(g.id, 'party', [{ players: [id, target] }], p.order.filter((x) => x !== id && x !== target), now, `対決! ${names(id)} vs ${names(target)}`);
  p.sessionKind = 'duel';
  p.phase = 'session';
}

/** ミニゲーム結果からコインを配る */
function finishSession(p: PartyState, now: number, names: Names) {
  const s = p.session!;
  const def = gameById(s.gameId)!;
  const rewards: Record<string, number> = {};
  p.delta = {};
  if (p.sessionKind === 'duel' && p.duel) {
    const winner = s.matches[0].ranking![0][0];
    const loser = winner === p.duel.a ? p.duel.b : p.duel.a;
    const got = -addCoins(p, loser, -10);
    addCoins(p, winner, got);
    rewards[winner] = got;
    rewards[loser] = -got;
    s.rewards = rewards;
    p.phase = 'land';
    p.phaseUntil = now + 4000;
    p.msg = `対決は ${names(winner)} の勝ち! コインを ${got} 枚うばった!`;
    p.sessionKind = null;
    p.duel = null;
    return;
  }
  if (def.format === 'ffa') {
    let place = 0;
    for (const group of s.matches[0].ranking!) {
      const r = [10, 5, 3][place] ?? 1;
      for (const id of group) rewards[id] = r;
      place += group.length;
    }
  } else if (def.format === '1v1') {
    for (const m of s.matches) {
      const [w, ...rest] = m.ranking!;
      w.forEach((id) => (rewards[id] = 10));
      rest.flat().forEach((id) => (rewards[id] = 3));
    }
    const winners = s.matches.flatMap((m) => m.ranking![0]);
    for (const sp of s.spectators) rewards[sp] = winners.includes(s.predictions[sp]) ? 5 : 0;
  } else {
    const [w, ...rest] = s.matches[0].ranking!;
    w.forEach((id) => (rewards[id] = 7));
    rest.flat().forEach((id) => (rewards[id] = 1));
    s.spectators.forEach((id) => (rewards[id] = 3));
  }
  for (const [id, r] of Object.entries(rewards)) {
    addCoins(p, id, r);
    p.players[id].stats.mgCoins += r;
  }
  s.rewards = rewards;
  p.phase = 'mg-result';
  p.phaseUntil = now + 9000;
  p.msg = 'ミニゲームの結果';
}

function endTurn(p: PartyState, now: number, names: Names, connected: Connected) {
  p.session = null;
  p.sessionKind = null;
  if (p.turn >= p.maxTurns) return finish(p, now);
  p.turn += 1;
  p.cur = 0;
  beginTurnFor(p, now, names, connected);
  if (isLastTurn(p)) p.msg = `ラストターン! マスの効果が2倍! ${names(curId(p))} の番です`;
}

function finish(p: PartyState, now: number) {
  p.delta = {};
  const all: Bonus[] = [
    { title: 'ミニゲーム王', desc: 'ミニゲームで一番コインを稼いだ', winners: topBy(p, (x) => x.stats.mgCoins) },
    { title: 'コイン王', desc: '一番たくさんコインを持っていた瞬間がある', winners: topBy(p, (x) => x.stats.maxCoins) },
    { title: 'ハテナ王', desc: 'ハテナマスに一番たくさん止まった', winners: topBy(p, (x) => x.stats.events) },
  ];
  p.bonuses = !p.useBonus ? [] : p.maxTurns <= 5 ? [pick(all)] : all;
  for (const b of p.bonuses) for (const id of b.winners) p.players[id].crowns += 1;
  p.phase = p.bonuses.length ? 'bonus' : 'final';
  p.phaseUntil = p.bonuses.length ? now + 7000 : 0;
  p.msg = p.bonuses.length ? 'ボーナス発表!' : 'けっか発表!';
  if (!p.bonuses.length) p.final = finalRanking(p);
}

function topBy(p: PartyState, f: (x: PartyPlayer) => number): string[] {
  const max = Math.max(...p.order.map((id) => f(p.players[id])));
  if (max <= 0) return [];
  return p.order.filter((id) => f(p.players[id]) === max);
}

function finalRanking(p: PartyState): string[][] {
  const key = (id: string) => p.players[id].crowns * 10000 + p.players[id].coins;
  const sorted = [...p.order].sort((a, b) => key(b) - key(a));
  const groups: string[][] = [];
  for (const id of sorted) {
    const last = groups[groups.length - 1];
    if (last && key(last[0]) === key(id)) last.push(id);
    else groups.push([id]);
  }
  return groups;
}

/* ---------- ホストから呼ばれる入口 ---------- */

export function partyTick(p: PartyState, now: number, names: Names, connected: Connected): boolean {
  if (p.phase === 'session' && p.session) {
    const changed = sessionTick(p.session, now, connected);
    if (p.session.phase === 'result') {
      finishSession(p, now, names);
      return true;
    }
    return changed;
  }
  if (!p.phaseUntil || now < p.phaseUntil) return false;
  switch (p.phase) {
    case 'order':
      beginTurnFor(p, now, names, connected);
      break;
    case 'preroll':
      roll(p, now);
      break;
    case 'dice':
    case 'moving':
      step(p, now, names, connected);
      break;
    case 'crown':
      continueMove(p, now, names, connected);
      break;
    case 'shop':
    case 'land':
      nextPlayer(p, now, names, connected);
      break;
    case 'duel-pick':
      startDuel(p, pick(p.order.filter((x) => x !== curId(p))), now, names);
      break;
    case 'mg-result':
      endTurn(p, now, names, connected);
      break;
    case 'bonus':
      p.phase = 'final';
      p.phaseUntil = 0;
      p.final = finalRanking(p);
      p.msg = 'けっか発表!';
      break;
    default:
      return false;
  }
  return true;
}

export function partyAction(p: PartyState, from: string, a: any, now: number, names: Names, connected: Connected, isHost: boolean): boolean {
  // ミニゲーム中は session へ
  if (p.phase === 'session' && p.session && (a.k === 'ready' || a.k === 'predict' || a.k === 'game')) {
    const changed = sessionAction(p.session, from, a, now, connected);
    if (p.session.phase === 'result') finishSession(p, now, names);
    return changed;
  }
  if (a.k !== 'party') return false;
  const pa = a.a as PartyAction;
  if (pa.k === 'next') {
    if (!isHost) return false;
    if (p.phase === 'mg-result' || p.phase === 'land' || p.phase === 'bonus' || p.phase === 'order') {
      p.phaseUntil = now;
      return partyTick(p, now, names, connected);
    }
    return false;
  }
  if (from !== curId(p)) return false;
  const pl = p.players[from];
  switch (pa.k) {
    case 'roll':
      if (p.phase !== 'preroll') return false;
      roll(p, now);
      return true;
    case 'use': {
      if (p.phase !== 'preroll' || !pl.items.includes(pa.item)) return false;
      const consume = () => pl.items.splice(pl.items.indexOf(pa.item), 1);
      if (pa.item === 'double') {
        consume();
        pl.doubleNext = true;
        p.msg = 'ダブルサイコロを使った! サイコロを2個ふれる';
      } else if (pa.item === 'choose') {
        const v = Math.floor(pa.value ?? 0);
        if (v < 1 || v > 6) return false;
        consume();
        roll(p, now, v);
      } else if (pa.item === 'warp') {
        consume();
        const t = pick(p.order.filter((x) => x !== from));
        const o = p.players[t];
        [pl.pos, o.pos] = [o.pos, pl.pos];
        p.msg = `ワープ札! ${names(t)} と場所を入れかえた!`;
      } else if (pa.item === 'thief') {
        if (!pa.target || pa.target === from || !p.players[pa.target]) return false;
        consume();
        const got = -addCoins(p, pa.target, -10);
        addCoins(p, from, got);
        p.msg = `どろぼう袋! ${names(pa.target)} からコインを ${got} 枚もらった!`;
      }
      return true;
    }
    case 'crown':
      if (p.phase !== 'crown') return false;
      if (pa.buy && pl.coins >= p.crownPrice) {
        addCoins(p, from, -p.crownPrice);
        pl.crowns += 1;
        relocateCrown(p, p.crownAt.indexOf(pl.pos));
        const msg = '王冠ゲット!! 王冠マスは別の場所に移動しました';
        if (p.remaining > 0) {
          // 演出を見せてから移動を続ける
          p.msg = msg;
          p.phase = 'moving';
          p.phaseUntil = now + 1800;
        } else {
          // 止まったマスの効果も受ける
          land(p, now, names, connected);
          p.msg = `${msg} / ${p.msg}`;
          if ((p.phase as PartyPhase) === 'land') p.phaseUntil = Math.max(p.phaseUntil, now + 3200);
        }
      } else continueMove(p, now, names, connected);
      return true;
    case 'buy': {
      if (p.phase !== 'shop') return false;
      if (pa.item) {
        const info = ITEMS[pa.item];
        if (!info || pl.coins < info.price || pl.items.length >= MAX_ITEMS) return false;
        addCoins(p, from, -info.price);
        pl.items.push(pa.item);
        p.msg = `${info.name} を買った!`;
      } else p.msg = '何も買わなかった';
      p.phase = 'land';
      p.phaseUntil = now + 1500;
      return true;
    }
    case 'duel':
      if (p.phase !== 'duel-pick' || pa.target === from || !p.players[pa.target]) return false;
      startDuel(p, pa.target, now, names);
      return true;
  }
  return false;
}
