import { useState } from 'react';
import { rankBy } from '../../lib/rng';
import { sfx } from '../../lib/sfx';
import { Countdown, PlayerTag } from '../../ui/common';
import { useNow } from '../../ui/hooks';
import { COUNTDOWN, type CpuCtx, type GameDef, type GameViewProps } from '../types';
import { gauss, lv } from '../cpuUtil';

interface S {
  players: string[];
  rounds: number;
  round: number;
  phase: 'run' | 'show' | 'done';
  startAt: number;
  deadline: number;
  showUntil: number;
  /** 各ラウンドの「止めた時間(ms)」。止めなかったら null */
  results: Record<string, (number | null)[]>;
}
type A = { k: 'stop'; round: number; elapsed: number };

const TARGET = 5000;
const VISIBLE = 2000;
const MISS = 10000;

const fmt = (ms: number) => (ms / 1000).toFixed(2);
const diffOf = (v: number | null | undefined) => (v == null ? MISS : Math.abs(v - TARGET));

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, state.phase !== 'done');
  const [stopped, setStopped] = useState<{ round: number; v: number } | null>(null);
  const elapsed = Math.max(0, t - state.startAt);
  const myStop = stopped?.round === state.round ? stopped.v : state.results[me]?.[state.round] ?? null;
  const canStop = !spectator && state.phase === 'run' && t >= state.startAt && myStop == null;

  const stop = (e: React.PointerEvent) => {
    e.preventDefault();
    if (spectator || state.phase !== 'run' || now() < state.startAt || myStop != null) return;
    const v = Math.round(now() - state.startAt);
    setStopped({ round: state.round, v });
    sfx.tap();
    send({ k: 'stop', round: state.round, elapsed: v });
  };

  let display: string;
  if (myStop != null) display = fmt(myStop);
  else if (t < state.startAt) display = '0.00';
  else if (elapsed < VISIBLE) display = fmt(elapsed);
  else display = '?.??';

  return (
    <div className="game stopwatch">
      <div className="game-top">
        <span>
          {state.round + 1} / {state.rounds} 回目
        </span>
        <span className="target">ねらえ 5.00 秒!</span>
      </div>
      <div className={`sw-display ${myStop != null ? 'stopped' : ''}`}>{display}</div>
      {state.phase === 'show' || state.phase === 'done' ? (
        <ul className="sw-results">
          {players
            .map((p) => ({ p, v: state.results[p.id]?.[state.round] ?? null }))
            .sort((a, b) => diffOf(a.v) - diffOf(b.v))
            .map(({ p, v }) => (
              <li key={p.id}>
                <PlayerTag p={p} you={p.id === me} />
                <b>{v == null ? '止めなかった' : `${fmt(v)} 秒`}</b>
                <small>{v == null ? '' : `(ずれ ${fmt(diffOf(v))})`}</small>
              </li>
            ))}
        </ul>
      ) : (
        !spectator && (
          <button className="big-btn stop-btn" disabled={!canStop} onPointerDown={stop}>
            {myStop != null ? 'みんなを待っています…' : 'ストップ!'}
          </button>
        )
      )}
      {state.phase === 'run' && <Countdown startAt={state.startAt} now={t} />}
    </div>
  );
}

function startRound(s: S, now: number) {
  s.phase = 'run';
  s.startAt = now + COUNTDOWN;
  s.deadline = s.startAt + MISS;
}

/** CPU: 5秒のまわりでばらつかせて止める */
function cpu({ s, me, now, level, mem }: CpuCtx<S>): A | null {
  if (s.phase !== 'run' || now < s.startAt || s.results[me]?.[s.round] != null) return null;
  if (mem.round !== s.round) {
    mem.round = s.round;
    mem.target = Math.max(2200, TARGET + gauss() * lv(level, [480, 230, 95]));
  }
  if (now - s.startAt < mem.target) return null;
  return { k: 'stop', round: s.round, elapsed: Math.round(mem.target) };
}

export const stopwatch: GameDef<S, A> = {
  id: 'stopwatch',
  title: 'ぴったりストップ',
  emoji: '⏱️',
  howTo: ['タイマーは2秒たつと見えなくなるよ', 'ちょうど 5.00 秒だと思ったらストップ!', '5秒とのずれが小さい人の勝ち'],
  format: 'ffa',
  minPlayers: 2,
  maxPlayers: 8,
  init(players, mode, now) {
    const s: S = { players, rounds: mode === 'party' ? 2 : 3, round: 0, phase: 'run', startAt: 0, deadline: 0, showUntil: 0, results: {} };
    for (const p of players) s.results[p] = [];
    startRound(s, now);
    return s;
  },
  action(s, a, from) {
    if (s.phase !== 'run' || a.round !== s.round || !(from in s.results)) return false;
    if (s.results[from][s.round] != null) return false;
    s.results[from][s.round] = Math.max(0, Math.min(MISS, a.elapsed));
    if (s.players.every((p) => s.results[p][s.round] != null)) {
      s.phase = 'show';
      s.showUntil = 0; // tick で設定
    }
    return true;
  },
  tick(s, now) {
    if (s.phase === 'run' && now > s.deadline) {
      s.phase = 'show';
      s.showUntil = now + 3500;
      return true;
    }
    if (s.phase === 'show') {
      if (s.showUntil === 0) {
        s.showUntil = now + 3500;
        return true;
      }
      if (now > s.showUntil) {
        if (s.round + 1 >= s.rounds) s.phase = 'done';
        else {
          s.round += 1;
          startRound(s, now);
        }
        return true;
      }
    }
    return false;
  },
  ranking(s) {
    if (s.phase !== 'done') return null;
    const total = (p: string) => Array.from({ length: s.rounds }, (_, i) => diffOf(s.results[p][i])).reduce((x, y) => x + y, 0);
    return rankBy(s.players, (p) => p, (a, b) => total(a) - total(b));
  },
  cpu,
  View,
};
