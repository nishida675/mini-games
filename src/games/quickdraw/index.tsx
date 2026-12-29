import { useRef, useState } from 'react';
import { pick, randInt } from '../../lib/rng';
import { sfx, vibrate } from '../../lib/sfx';
import { Avatar } from '../../ui/Avatar';
import { useNow, useOnChange } from '../../ui/hooks';
import { type GameDef, type GameViewProps } from '../types';

interface Shot {
  foul: boolean;
  ms: number;
}
interface S {
  players: string[];
  need: number;
  round: number;
  wins: Record<string, number>;
  phase: 'wait' | 'show' | 'done';
  readyAt: number;
  signalAt: number;
  fakeAt: number | null;
  fakeText: string;
  shots: Record<string, Shot>;
  roundWinner: string | null;
  showUntil: number;
}
type A = { k: 'shot'; round: number; foul: boolean; ms: number };

const FAKES = ['ドン…ぶり!', 'ドン…ちゃん', 'パン!', 'ドーナツ!', 'ドンマイ!'];
const NO_SHOT = 9999;

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, state.phase !== 'done');
  const [mine, setMine] = useState<{ round: number; shot: Shot } | null>(null);
  const shotRound = useRef(-1);
  const myShot = mine?.round === state.round ? mine.shot : state.shots[me];
  const [a, b] = state.players.map((id) => players.find((p) => p.id === id)!);
  const isSignal = state.phase === 'wait' && t >= state.signalAt;
  const isFake = state.phase === 'wait' && state.fakeAt != null && t >= state.fakeAt && t < state.fakeAt + 900 && !isSignal;

  useOnChange(isSignal, (v) => {
    if (v) {
      sfx.go();
      vibrate(60);
    }
  });

  const shoot = (e: React.PointerEvent) => {
    e.preventDefault();
    if (spectator || state.phase !== 'wait' || shotRound.current === state.round) return;
    if (now() < state.readyAt) return;
    shotRound.current = state.round;
    const nowT = now();
    const shot: Shot = nowT < state.signalAt ? { foul: true, ms: 0 } : { foul: false, ms: Math.round(nowT - state.signalAt) };
    setMine({ round: state.round, shot });
    if (shot.foul) sfx.bad();
    else sfx.tap();
    send({ k: 'shot', round: state.round, ...shot });
  };

  let center: React.ReactNode;
  if (state.phase === 'wait') {
    if (myShot?.foul) center = <div className="qd-text foul">フライング!</div>;
    else if (myShot) center = <div className="qd-text">{myShot.ms} ms</div>;
    else if (isSignal) center = <div className="qd-text don">ドン!!</div>;
    else if (isFake) center = <div className="qd-text fake">{state.fakeText}</div>;
    else if (t < state.readyAt) center = <div className="qd-text small">{state.round + 1} 本目</div>;
    else center = <div className="qd-text small">よーい……</div>;
  } else {
    const w = players.find((p) => p.id === state.roundWinner);
    center = (
      <div className="qd-result">
        {state.players.map((id) => {
          const s = state.shots[id];
          return (
            <div key={id}>
              {players.find((p) => p.id === id)?.name}: {s == null || s.ms === NO_SHOT ? '押さなかった' : s.foul ? 'フライング' : `${s.ms} ms`}
            </div>
          );
        })}
        <div className="qd-text small">{w ? `${w.name} の勝ち!` : '引き分け'}</div>
      </div>
    );
  }

  const mood = (id: string) => (state.phase === 'wait' ? 'normal' : state.roundWinner === id ? 'happy' : state.roundWinner ? 'sad' : 'normal');

  return (
    <div className={`game quickdraw ${isSignal && !myShot ? 'signal' : ''}`} onPointerDown={shoot}>
      <div className="qd-score">
        {[a, b].map((p) =>
          p ? (
            <div key={p.id} className={`qd-player ${p.id === me ? 'me' : ''}`}>
              <Avatar animal={p.animal} size={64} mood={mood(p.id)} />
              <div>{p.name}</div>
              <div className="stars">{'★'.repeat(state.wins[p.id] ?? 0)}{'☆'.repeat(state.need - (state.wins[p.id] ?? 0))}</div>
            </div>
          ) : null,
        )}
      </div>
      <div className="qd-center">{center}</div>
      {!spectator && state.phase === 'wait' && !myShot && <p className="hint">「ドン!!」が出たら画面のどこでもタップ!</p>}
    </div>
  );
}

function startRound(s: S, now: number) {
  s.phase = 'wait';
  s.shots = {};
  s.roundWinner = null;
  s.readyAt = now + 1500;
  s.signalAt = s.readyAt + randInt(1500, 4500);
  s.fakeAt = Math.random() < 0.45 && s.signalAt - s.readyAt > 2200 ? randInt(s.readyAt + 800, s.signalAt - 1200) : null;
  s.fakeText = pick(FAKES);
}

function judge(s: S, now: number) {
  const [a, b] = s.players;
  const sa = s.shots[a] ?? { foul: false, ms: NO_SHOT };
  const sb = s.shots[b] ?? { foul: false, ms: NO_SHOT };
  let w: string | null = null;
  if (sa.foul && !sb.foul) w = b;
  else if (sb.foul && !sa.foul) w = a;
  else if (!sa.foul && !sb.foul && sa.ms !== sb.ms) w = sa.ms < sb.ms ? a : b;
  if (w && (s.shots[w]?.ms ?? NO_SHOT) === NO_SHOT && !(s.shots[w === a ? b : a]?.foul)) w = null; // どちらも押さなかった
  s.roundWinner = w;
  if (w) s.wins[w] = (s.wins[w] ?? 0) + 1;
  s.phase = 'show';
  s.showUntil = now + 2800;
}

export const quickdraw: GameDef<S, A> = {
  id: 'quickdraw',
  title: '早撃ちドン',
  emoji: '🤠',
  howTo: ['「よーい……」のあと「ドン!!」が出たら画面をタップ', '早く押した方の勝ち。ドンの前に押すとフライングで負け', 'ニセの合図にだまされないで!'],
  format: '1v1',
  minPlayers: 2,
  maxPlayers: 2,
  init(players, mode, now) {
    const s: S = {
      players,
      need: mode === 'party' ? 2 : 3,
      round: 0,
      wins: Object.fromEntries(players.map((p) => [p, 0])),
      phase: 'wait',
      readyAt: 0,
      signalAt: 0,
      fakeAt: null,
      fakeText: '',
      shots: {},
      roundWinner: null,
      showUntil: 0,
    };
    startRound(s, now);
    return s;
  },
  action(s, a, from, now) {
    if (s.phase !== 'wait' || a.round !== s.round || from in s.shots || !s.players.includes(from)) return false;
    s.shots[from] = { foul: !!a.foul, ms: Math.max(0, Math.min(NO_SHOT, a.ms)) };
    const other = s.players.find((p) => p !== from)!;
    if (a.foul || other in s.shots) judge(s, now);
    return true;
  },
  tick(s, now) {
    if (s.phase === 'wait' && now > s.signalAt + 3000) {
      judge(s, now);
      return true;
    }
    if (s.phase === 'show' && now > s.showUntil) {
      if (s.players.some((p) => s.wins[p] >= s.need)) s.phase = 'done';
      else {
        s.round += 1;
        startRound(s, now);
      }
      return true;
    }
    return false;
  },
  ranking(s) {
    if (s.phase !== 'done') return null;
    const [a, b] = s.players;
    return s.wins[a] >= s.need ? [[a], [b]] : [[b], [a]];
  },
  View,
};
