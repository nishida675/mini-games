import { useRef, useState } from 'react';
import { animalInfo, type AnimalId } from '../../lib/animals';
import { pick, randInt, rankBy } from '../../lib/rng';
import { sfx, vibrate } from '../../lib/sfx';
import { Avatar } from '../../ui/Avatar';
import { useNow, useOnChange } from '../../ui/hooks';
import { type GameDef, type GameViewProps } from '../types';

/**
 * 早撃ちドン(西部劇の早撃ち勝負・2〜4人)
 * 「ドン!!」の合図で一番早く撃った人がそのラウンドの勝ち。合図の前に撃つとフライング。
 */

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

const FAKES = ['ドン…ぶり!', 'ドン…ちゃん', 'パン!', 'ドーナツ!', 'ドンマイ!', 'ドン…キー'];
const NO_SHOT = 9999;
const TIMEOUT = 3000;

/* ---------- 見た目 ---------- */

type Pose = 'ready' | 'shoot' | 'down' | 'foul';

/** ガンマン(帽子・ポンチョ・ピストル付きの動物) */
function Gunslinger({ animal, pose, flip }: { animal: AnimalId; pose: Pose; flip: boolean }) {
  const c = animalInfo(animal).color;
  return (
    <div className={`slinger pose-${pose} ${flip ? 'flip' : ''}`}>
      <svg className="slinger-body" viewBox="0 0 100 110" width="100%">
        {/* 脚 */}
        <rect x="36" y="78" width="10" height="26" rx="4" fill="#5b3a29" />
        <rect x="54" y="78" width="10" height="26" rx="4" fill="#5b3a29" />
        <ellipse cx="40" cy="105" rx="9" ry="4" fill="#3a2418" />
        <ellipse cx="60" cy="105" rx="9" ry="4" fill="#3a2418" />
        {/* ポンチョ */}
        <path d="M22 84 L32 40 L68 40 L78 84 Z" fill={c} />
        <path d="M27 70 L73 70" stroke="#fff" strokeWidth="3" strokeDasharray="5 4" opacity="0.8" />
        <path d="M30 58 L70 58" stroke="#3a2a20" strokeWidth="2" opacity="0.35" />
        {/* ベルト */}
        <rect x="30" y="76" width="40" height="5" fill="#3a2418" />
        <rect x="47" y="75" width="7" height="7" rx="1" fill="#f2c14e" />
        {/* 腕とピストル(右向き) */}
        <g className="gun-arm">
          <rect x="60" y="46" width="26" height="9" rx="4.5" fill={c} />
          <circle cx="86" cy="50.5" r="5" fill="#f3d2b3" />
          <rect x="84" y="44" width="16" height="6" rx="1.5" fill="#444" />
          <rect x="85" y="49" width="5" height="9" rx="1.5" fill="#6b4a33" />
          <g className="muzzle">
            <path d="M100 47 L114 38 L109 46 L120 47 L109 49 L114 57 Z" fill="#ffd23f" />
            <circle cx="104" cy="47" r="4" fill="#fff6c2" />
          </g>
        </g>
      </svg>
      <div className="slinger-head">
        <Avatar animal={animal} size={64} mood={pose === 'shoot' ? 'happy' : pose === 'down' || pose === 'foul' ? 'sad' : 'normal'} />
        {/* カウボーイハット */}
        <svg className="hat" viewBox="0 0 100 50" width="100%">
          <ellipse cx="50" cy="38" rx="48" ry="9" fill="#8a5a33" />
          <path d="M26 38 Q28 6 50 6 Q72 6 74 38 Z" fill="#a8703f" />
          <path d="M27 30 L73 30 L74 36 L26 36 Z" fill="#3a2418" />
          <path d="M44 8 Q50 16 56 8" stroke="#7a4b26" strokeWidth="3" fill="none" />
        </svg>
      </div>
    </div>
  );
}

function Cactus({ x, s }: { x: number; s: number }) {
  return (
    <svg className="cactus" style={{ left: `${x}%`, height: `${s}px` }} viewBox="0 0 40 70">
      <rect x="15" y="5" width="10" height="65" rx="5" fill="#4f8a3c" />
      <rect x="3" y="22" width="8" height="22" rx="4" fill="#4f8a3c" />
      <rect x="3" y="38" width="16" height="7" rx="3.5" fill="#4f8a3c" />
      <rect x="29" y="14" width="8" height="24" rx="4" fill="#4f8a3c" />
      <rect x="21" y="31" width="16" height="7" rx="3.5" fill="#4f8a3c" />
    </svg>
  );
}

/** 人数ごとの立ち位置(%)。flip=左向き */
const LAYOUT: Record<number, { x: number; y: number; flip: boolean; scale: number }[]> = {
  2: [
    { x: 20, y: 70, flip: false, scale: 1 },
    { x: 80, y: 70, flip: true, scale: 1 },
  ],
  3: [
    { x: 18, y: 74, flip: false, scale: 1 },
    { x: 82, y: 74, flip: true, scale: 1 },
    { x: 50, y: 48, flip: false, scale: 0.78 },
  ],
  4: [
    { x: 18, y: 76, flip: false, scale: 1 },
    { x: 82, y: 76, flip: true, scale: 1 },
    { x: 30, y: 48, flip: false, scale: 0.78 },
    { x: 70, y: 48, flip: true, scale: 0.78 },
  ],
};

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, state.phase !== 'done');
  const [mine, setMine] = useState<{ round: number; shot: Shot } | null>(null);
  const shotRound = useRef(-1);
  const myShot = mine?.round === state.round ? mine.shot : state.shots[me];
  const isSignal = state.phase === 'wait' && t >= state.signalAt;
  const isFake = state.phase === 'wait' && state.fakeAt != null && t >= state.fakeAt && t < state.fakeAt + 900 && !isSignal;

  useOnChange(isSignal, (v) => {
    if (v) vibrate(60);
  });
  useOnChange(isFake, (v) => {
    if (v) sfx.whistle();
  });
  // 結果が出たら銃声
  useOnChange(`${state.round}-${state.phase}`, (v) => {
    if (v.endsWith('show')) {
      if (state.roundWinner && state.roundWinner !== me) sfx.bang();
      setTimeout(() => sfx.ricochet(), 250);
    }
  });

  const shoot = (e: React.PointerEvent) => {
    e.preventDefault();
    if (spectator || state.phase !== 'wait' || shotRound.current === state.round || !state.players.includes(me)) return;
    const nowT = now();
    if (nowT < state.readyAt) return;
    shotRound.current = state.round;
    const shot: Shot = nowT < state.signalAt ? { foul: true, ms: 0 } : { foul: false, ms: Math.round(nowT - state.signalAt) };
    setMine({ round: state.round, shot });
    if (shot.foul) sfx.bad();
    else sfx.bang();
    vibrate(shot.foul ? [60, 40, 60] : 120);
    send({ k: 'shot', round: state.round, ...shot });
  };

  const poseOf = (id: string): Pose => {
    const s = id === me ? myShot : state.shots[id];
    if (state.phase === 'wait') {
      if (s?.foul) return 'foul';
      if (id === me && s) return 'shoot';
      return 'ready';
    }
    if (state.roundWinner === id) return 'shoot';
    if (state.roundWinner) return 'down';
    return s?.foul ? 'foul' : 'ready';
  };

  let center: React.ReactNode = null;
  if (state.phase === 'wait') {
    if (myShot?.foul) center = <div className="qd-text foul">フライング!</div>;
    else if (myShot) center = <div className="qd-text">{myShot.ms} ms</div>;
    else if (isSignal) center = <div className="qd-text don">ドン!!</div>;
    else if (isFake) center = <div className="qd-text fake">{state.fakeText}</div>;
    else if (t < state.readyAt) center = <div className="qd-text small">{state.round + 1} 本目</div>;
    else center = <div className="qd-text small">よーい……</div>;
  } else {
    const w = players.find((p) => p.id === state.roundWinner);
    center = <div className="qd-text small banner-text">{w ? `${w.name} の勝ち!` : 'この勝負は引き分け'}</div>;
  }

  const layout = LAYOUT[Math.min(4, Math.max(2, state.players.length))];
  const flash = state.phase === 'show' && state.roundWinner;

  return (
    <div className={`game quickdraw ${isSignal && !myShot ? 'signal' : ''}`} onPointerDown={shoot}>
      <div className="qd-score">
        {state.players.map((id) => {
          const p = players.find((x) => x.id === id);
          if (!p) return null;
          return (
            <div key={id} className={`qd-chip ${id === me ? 'me' : ''}`}>
              <span className="nm">{p.name}</span>
              <span className="stars">
                {'★'.repeat(state.wins[id] ?? 0)}
                {'☆'.repeat(Math.max(0, state.need - (state.wins[id] ?? 0)))}
              </span>
            </div>
          );
        })}
      </div>

      <div className={`west ${flash ? 'flash' : ''}`}>
        <div className="sun" />
        <div className="mesa m1" />
        <div className="mesa m2" />
        <div className="ground" />
        <Cactus x={4} s={70} />
        <Cactus x={88} s={56} />
        {state.phase === 'wait' && !isSignal && <div className="tumbleweed" />}
        {state.players.map((id, i) => {
          const p = players.find((x) => x.id === id);
          const pos = layout[i];
          if (!p || !pos) return null;
          return (
            <div key={id} className={`slinger-pos ${id === me ? 'me' : ''}`} style={{ left: `${pos.x}%`, top: `${pos.y}%`, transform: `translate(-50%, -100%) scale(${pos.scale})`, zIndex: Math.round(pos.y) }}>
              {id === me && <div className="you-arrow">あなた ▼</div>}
              <Gunslinger animal={p.animal} pose={poseOf(id)} flip={pos.flip} />
              {state.phase === 'show' && (
                <div className="shot-label">
                  {(() => {
                    const s = state.shots[id];
                    if (!s || s.ms === NO_SHOT) return '撃たなかった';
                    if (s.foul) return 'フライング';
                    return `${s.ms} ms`;
                  })()}
                </div>
              )}
            </div>
          );
        })}
        <div className="qd-center">{center}</div>
      </div>

      {!spectator && state.phase === 'wait' && !myShot && <p className="hint">「ドン!!」が出たら画面のどこでもタップして撃て!</p>}
      {spectator && <p className="hint">観戦中</p>}
    </div>
  );
}

/* ---------- ルール(ホストで動く) ---------- */

function startRound(s: S, now: number) {
  s.phase = 'wait';
  s.shots = {};
  s.roundWinner = null;
  s.readyAt = now + 1800;
  s.signalAt = s.readyAt + randInt(1500, 4500);
  s.fakeAt = Math.random() < 0.45 && s.signalAt - s.readyAt > 2200 ? randInt(s.readyAt + 800, s.signalAt - 1200) : null;
  s.fakeText = pick(FAKES);
}

function judge(s: S, now: number) {
  const valid = s.players.filter((p) => s.shots[p] && !s.shots[p].foul && s.shots[p].ms < NO_SHOT);
  const alive = s.players.filter((p) => !s.shots[p]?.foul);
  let w: string | null = null;
  if (valid.length) {
    const best = Math.min(...valid.map((p) => s.shots[p].ms));
    const tops = valid.filter((p) => s.shots[p].ms === best);
    if (tops.length === 1) w = tops[0];
  } else if (alive.length === 1) {
    // ほかの全員がフライングした
    w = alive[0];
  }
  s.roundWinner = w;
  if (w) s.wins[w] = (s.wins[w] ?? 0) + 1;
  s.phase = 'show';
  s.showUntil = now + 3200;
}

export const quickdraw: GameDef<S, A> = {
  id: 'quickdraw',
  title: '早撃ちドン',
  emoji: '🤠',
  howTo: ['西部の荒野で早撃ち勝負! 「よーい……」のあと「ドン!!」が出たら画面をタップ', '一番早く撃った人がその回の勝ち。ドンの前に撃つとフライング', 'ニセの合図にだまされないで!'],
  format: 'ffa',
  minPlayers: 2,
  maxPlayers: 4,
  duel: true,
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
    const alive = s.players.filter((p) => !s.shots[p]?.foul);
    const allIn = s.players.every((p) => p in s.shots);
    // 全員撃った、またはフライングで1人しか残っていない
    if (allIn || (alive.length <= 1 && s.players.length > 1)) judge(s, now);
    return true;
  },
  tick(s, now) {
    if (s.phase === 'wait' && now > s.signalAt + TIMEOUT) {
      judge(s, now);
      return true;
    }
    if (s.phase === 'show' && now > s.showUntil) {
      // 誰かが規定の勝ち数に届くか、引き分けが続いて規定ラウンドに達したら終わり
      if (s.players.some((p) => s.wins[p] >= s.need) || s.round + 1 >= s.need * 2 + 4) s.phase = 'done';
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
    return rankBy(s.players, (p) => p, (a, b) => (s.wins[b] ?? 0) - (s.wins[a] ?? 0));
  },
  View,
};
