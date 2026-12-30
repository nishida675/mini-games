import { useMemo, useState } from 'react';
import { mulberry32, rankBy, shuffle } from '../../lib/rng';
import { sfx, vibrate } from '../../lib/sfx';
import { Avatar } from '../../ui/Avatar';
import { Countdown } from '../../ui/common';
import { useNow } from '../../ui/hooks';
import { COUNTDOWN, type CpuCtx, type GameDef, type GameViewProps } from '../types';
import { lv, rand } from '../cpuUtil';

interface S {
  players: string[];
  seed: number;
  total: number;
  startAt: number;
  deadline: number;
  progress: Record<string, number>;
  times: Record<string, number>;
  done: boolean;
}
type A = { k: 'progress'; n: number } | { k: 'finish'; time: number };

const LIMIT = 60000;
const PENALTY = 1000;

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, !state.done);
  const order = useMemo(() => shuffle(Array.from({ length: state.total }, (_, i) => i + 1), mulberry32(state.seed)), [state.seed, state.total]);
  const [next, setNext] = useState(1);
  const [penalty, setPenalty] = useState(0);
  const [wrong, setWrong] = useState<number | null>(null);
  const [myTime, setMyTime] = useState<number | null>(null);
  const started = t >= state.startAt;

  const touch = (n: number) => {
    if (spectator || now() < state.startAt || myTime != null) return;
    if (n === next) {
      sfx.tap();
      if (n === state.total) {
        const time = Math.round(now() - state.startAt + penalty);
        setMyTime(time);
        setNext(n + 1);
        sfx.good();
        send({ k: 'finish', time });
      } else {
        setNext(n + 1);
        send({ k: 'progress', n });
      }
    } else if (n > next) {
      setPenalty((p) => p + PENALTY);
      setWrong(n);
      sfx.bad();
      vibrate(80);
      setTimeout(() => setWrong(null), 300);
    }
  };

  const elapsed = myTime ?? Math.max(0, t - state.startAt + penalty);
  const cols = state.total > 20 ? 5 : 4;

  return (
    <div className="game numbertouch">
      <div className="game-top">
        <span className="timer">{(elapsed / 1000).toFixed(1)} 秒</span>
        {!spectator && <span>つぎ: <b className="next-num">{Math.min(next, state.total)}</b></span>}
      </div>
      <div className="nt-progress">
        {players.map((p) => {
          const v = p.id === me && !spectator ? next - 1 : state.times[p.id] != null ? state.total : state.progress[p.id] ?? 0;
          return (
            <div key={p.id} className="nt-bar">
              <Avatar animal={p.animal} size={22} />
              <div className="bar">
                <div style={{ width: `${(v / state.total) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      {spectator ? (
        <p className="center-msg">観戦中…</p>
      ) : myTime != null ? (
        <p className="center-msg big">ゴール! {(myTime / 1000).toFixed(2)} 秒</p>
      ) : (
        <div className="nt-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {order.map((n) => (
            <button
              key={n}
              className={`nt-cell ${n < next ? 'done' : ''} ${wrong === n ? 'wrong' : ''}`}
              onPointerDown={(e) => {
                e.preventDefault();
                touch(n);
              }}
            >
              {started ? n : ''}
            </button>
          ))}
        </div>
      )}
      {penalty > 0 && myTime == null && <p className="penalty">ペナルティ +{penalty / 1000} 秒</p>}
      <Countdown startAt={state.startAt} now={t} />
    </div>
  );
}

/** CPU: 一定のペースで押していく(ときどきまちがえてペナルティ) */
function cpu({ s, me, now, level, mem }: CpuCtx<S>): A | null {
  if (now < s.startAt || me in s.times) return null;
  mem.per ??= lv(level, [980, 720, 520]) * rand(0.92, 1.08);
  mem.pen ??= Math.floor(Math.random() * lv(level, [4, 2, 1])) * PENALTY;
  const n = Math.min(s.total, Math.floor((now - s.startAt) / mem.per));
  if (n >= s.total) return { k: 'finish', time: Math.round(s.total * mem.per + mem.pen) };
  if (n > 0 && n !== mem.n) {
    mem.n = n;
    return { k: 'progress', n };
  }
  return null;
}

export const numbertouch: GameDef<S, A> = {
  id: 'numbertouch',
  title: '数字タッチ',
  emoji: '🔢',
  howTo: ['バラバラに並んだ数字を 1 から順番にタッチ!', 'まちがえると 1 秒ペナルティ', '一番早く最後まで押した人の勝ち'],
  format: 'ffa',
  minPlayers: 2,
  maxPlayers: 8,
  init(players, mode, now) {
    const startAt = now + COUNTDOWN;
    return {
      players,
      seed: Math.floor(Math.random() * 1e9),
      total: mode === 'party' ? 16 : 25,
      startAt,
      deadline: startAt + LIMIT,
      progress: {},
      times: {},
      done: false,
    };
  },
  action(s, a, from, now) {
    if (s.done || now > s.deadline + 2000 || from in s.times) return false;
    if (a.k === 'progress') s.progress[from] = Math.max(s.progress[from] ?? 0, Math.min(s.total, a.n));
    else {
      s.times[from] = Math.max(0, a.time);
      s.progress[from] = s.total;
      if (s.players.every((p) => p in s.times)) s.done = true;
    }
    return true;
  },
  tick(s, now) {
    if (!s.done && now > s.deadline + 2000) {
      s.done = true;
      return true;
    }
    return false;
  },
  ranking(s) {
    if (!s.done) return null;
    const key = (p: string) => (p in s.times ? s.times[p] : LIMIT * 10 - (s.progress[p] ?? 0));
    return rankBy(s.players, (p) => p, (a, b) => key(a) - key(b));
  },
  cpu,
  View,
};
