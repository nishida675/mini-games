import { useEffect, useRef, useState } from 'react';
import { rankBy } from '../../lib/rng';
import { sfx } from '../../lib/sfx';
import { Avatar } from '../../ui/Avatar';
import { Countdown } from '../../ui/common';
import { useNow } from '../../ui/hooks';
import { COUNTDOWN, type CpuCtx, type GameDef, type GameViewProps } from '../types';
import { lv, rand } from '../cpuUtil';

interface S {
  players: string[];
  startAt: number;
  endAt: number;
  counts: Record<string, number>;
  finals: Record<string, number>;
  done: boolean;
}
type A = { k: 'progress'; n: number } | { k: 'final'; n: number };

const DURATION = 10000;
const GRACE = 2500;

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, !state.done);
  const [count, setCount] = useState(0);
  const countRef = useRef(0);
  const sentFinal = useRef(false);
  const playing = t >= state.startAt && t < state.endAt;
  const finished = t >= state.endAt;

  // 0.2秒ごとに回数を送る
  useEffect(() => {
    if (spectator) return;
    const iv = setInterval(() => {
      const nowT = now();
      if (nowT >= state.startAt && nowT < state.endAt + 300) send({ k: 'progress', n: countRef.current });
      if (nowT >= state.endAt && !sentFinal.current) {
        sentFinal.current = true;
        send({ k: 'final', n: countRef.current });
      }
    }, 200);
    return () => clearInterval(iv);
  }, [spectator, state.startAt, state.endAt, send, now]);

  const tap = (e: React.PointerEvent) => {
    e.preventDefault();
    const nowT = now();
    if (spectator || nowT < state.startAt || nowT >= state.endAt) return;
    countRef.current += 1;
    setCount(countRef.current);
    if (countRef.current % 5 === 0) sfx.tap();
  };

  const value = (id: string) => (id === me && !spectator ? count : state.counts[id] ?? 0);
  const max = Math.max(60, ...players.map((p) => value(p.id)));
  const remain = Math.max(0, Math.ceil((state.endAt - Math.max(t, state.startAt)) / 1000));

  return (
    <div className="game mash">
      <div className="game-top">
        <span className="timer">{finished ? 'しゅうりょう!' : `のこり ${remain} 秒`}</span>
      </div>
      <div className="race">
        {players.map((p) => (
          <div key={p.id} className={`lane ${p.id === me ? 'me' : ''}`}>
            <div className="runner" style={{ left: `calc(${(value(p.id) / max) * 100}% * 0.82)` }}>
              <Avatar animal={p.animal} size={40} mood={finished ? 'happy' : 'normal'} />
            </div>
            <span className="lane-count">{value(p.id)}</span>
          </div>
        ))}
        <div className="goal-line" />
      </div>
      {!spectator && (
        <button className={`mash-btn ${playing ? 'on' : ''}`} onPointerDown={tap}>
          {playing ? 'れんだ!' : finished ? `${count} 回!` : 'まって…'}
        </button>
      )}
      <Countdown startAt={state.startAt} now={t} />
    </div>
  );
}

/** CPU: 強さに応じた速さで連打 */
function cpu({ s, now, level, mem }: CpuCtx<S>): A | null {
  if (now < s.startAt) return null;
  mem.rate ??= lv(level, [5.5, 7.5, 9.5]) * rand(0.92, 1.08);
  const n = Math.floor(((Math.min(now, s.endAt) - s.startAt) / 1000) * mem.rate);
  if (now >= s.endAt) {
    if (mem.fin) return null;
    mem.fin = true;
    return { k: 'final', n };
  }
  if (now - (mem.sent ?? 0) < 200) return null;
  mem.sent = now;
  return { k: 'progress', n };
}

export const mash: GameDef<S, A> = {
  id: 'mash',
  title: '連打レース',
  emoji: '🏃',
  howTo: ['画面下のボタンをとにかく連打!', '連打した回数だけ動物が走るよ', '10秒で一番遠くまで走った人の勝ち'],
  format: 'ffa',
  minPlayers: 2,
  maxPlayers: 8,
  init(players, _mode, now) {
    const startAt = now + COUNTDOWN;
    return { players, startAt, endAt: startAt + DURATION, counts: {}, finals: {}, done: false };
  },
  action(s, a, from, now) {
    if (s.done || now > s.endAt + GRACE) return false;
    const n = Math.max(0, Math.min(400, Math.floor(a.n)));
    s.counts[from] = Math.max(s.counts[from] ?? 0, n);
    if (a.k === 'final') {
      s.finals[from] = s.counts[from];
      if (s.players.every((p) => p in s.finals)) s.done = true;
    }
    return true;
  },
  tick(s, now) {
    if (!s.done && now > s.endAt + GRACE) {
      s.done = true;
      return true;
    }
    return false;
  },
  ranking(s) {
    if (!s.done) return null;
    return rankBy(s.players, (p) => p, (a, b) => (s.counts[b] ?? 0) - (s.counts[a] ?? 0));
  },
  cpu,
  View,
};
