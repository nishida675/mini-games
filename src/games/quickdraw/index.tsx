import { useRef, useState } from 'react';
import { animalInfo, type AnimalId } from '../../lib/animals';
import { pick, randInt } from '../../lib/rng';
import { sfx, vibrate } from '../../lib/sfx';
import { Avatar } from '../../ui/Avatar';
import { useNow, useOnChange } from '../../ui/hooks';
import { type GameDef, type GameViewProps, type CpuCtx } from '../types';
import { gauss, lv, rand } from '../cpuUtil';
import './quickdraw.css';

/**
 * 早撃ちドン(西部劇の早撃ち勝負・1対1)
 * 「ドン!!」の合図で先に撃った方がその回の勝ち。合図の前に撃つとフライングで相手の勝ち。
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
  /** 一番速かった記録(最大ラウンドまで決着しなかったときの判定用) */
  best: Record<string, number>;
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

/** 観戦者用(横から見た図)の2人の立ち位置(%)。左の人は右向き、右の人は左向き */
const SPOTS = [
  { x: 23, y: 85, flip: false },
  { x: 77, y: 85, flip: true },
];

function Stars({ n, need }: { n: number; need: number }) {
  return (
    <span className="stars">
      {'★'.repeat(n)}
      {'☆'.repeat(Math.max(0, need - n))}
    </span>
  );
}

/* ---------- 1人称視点用 ---------- */

/** 正面を向いた相手のガンマン */
function FrontSlinger({ animal, pose }: { animal: AnimalId; pose: Pose }) {
  const c = animalInfo(animal).color;
  return (
    <div className={`fp-opp pose-${pose}`}>
      <svg className="fp-opp-body" viewBox="0 0 120 140" width="100%">
        {/* 影 */}
        <ellipse cx="60" cy="136" rx="34" ry="5" fill="rgba(80,40,10,0.3)" />
        {/* 脚 */}
        <rect x="44" y="100" width="12" height="34" rx="5" fill="#5b3a29" />
        <rect x="64" y="100" width="12" height="34" rx="5" fill="#5b3a29" />
        <ellipse cx="49" cy="134" rx="10" ry="4.5" fill="#3a2418" />
        <ellipse cx="71" cy="134" rx="10" ry="4.5" fill="#3a2418" />
        {/* 左腕(下げたまま) */}
        <rect x="22" y="56" width="12" height="40" rx="6" fill={c} transform="rotate(10 28 56)" />
        <circle cx="21" cy="96" r="6.5" fill="#f3d2b3" />
        {/* ポンチョ */}
        <path d="M26 108 L40 52 L80 52 L94 108 Z" fill={c} />
        <path d="M31 92 L89 92" stroke="#fff" strokeWidth="3.5" strokeDasharray="6 5" opacity="0.8" />
        <path d="M35 76 L85 76" stroke="#3a2a20" strokeWidth="2" opacity="0.3" />
        <path d="M60 52 L52 64 L60 70 L68 64 Z" fill="#c0392b" />
        {/* ベルトとホルスター */}
        <rect x="36" y="100" width="48" height="6" fill="#3a2418" />
        <rect x="56" y="99" width="8" height="8" rx="1.5" fill="#f2c14e" />
        <rect x="84" y="98" width="9" height="16" rx="3" fill="#6b4a33" />
        {/* 右腕:構え(腰のあたりで銃を下に向ける) */}
        <g className="fp-arm-ready">
          <rect x="86" y="56" width="12" height="38" rx="6" fill={c} transform="rotate(-12 92 56)" />
          <circle cx="99" cy="94" r="6.5" fill="#f3d2b3" />
          <rect x="96" y="96" width="5" height="14" rx="1.5" fill="#444" />
        </g>
        {/* 右腕:こちらに銃を向ける */}
        <g className="fp-arm-shoot">
          <rect x="70" y="58" width="12" height="26" rx="6" fill={c} transform="rotate(30 76 58)" />
          <circle cx="66" cy="82" r="8" fill="#f3d2b3" />
          <rect x="58" y="70" width="16" height="12" rx="3" fill="#555" />
          <circle cx="66" cy="74" r="6" fill="#333" />
          <circle cx="66" cy="74" r="3" fill="#111" />
          <g className="fp-opp-muzzle">
            <path d="M66 50 L71 66 L88 60 L75 72 L92 80 L74 80 L80 98 L66 84 L52 98 L58 80 L40 80 L57 72 L44 60 L61 66 Z" fill="#ffd23f" />
            <circle cx="66" cy="74" r="9" fill="#fff6c2" />
          </g>
        </g>
      </svg>
      <div className="fp-opp-head">
        <Avatar animal={animal} size={86} mood={pose === 'shoot' ? 'happy' : pose === 'down' || pose === 'foul' ? 'sad' : 'normal'} />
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

type GunState = 'idle' | 'fired' | 'foul' | 'hit';

/** 画面下に映る自分の手とピストル(後ろから見た形) */
function MyGun({ animal, st }: { animal: AnimalId; st: GunState }) {
  const c = animalInfo(animal).color;
  return (
    <div className={`fp-gun st-${st}`}>
      <svg viewBox="0 0 160 200" width="100%">
        {/* 袖 */}
        <path d="M70 150 L118 128 L170 190 L170 210 L96 210 Z" fill={c} />
        <path d="M70 150 L118 128 L126 140 L80 164 Z" fill="#fff" opacity="0.55" />
        {/* 手 */}
        <ellipse cx="84" cy="138" rx="27" ry="22" fill="#f3d2b3" />
        <path d="M62 132 Q70 124 80 130 M64 142 Q72 134 82 140" stroke="#d9a982" strokeWidth="3" fill="none" strokeLinecap="round" />
        {/* グリップ */}
        <path d="M72 112 L94 112 L98 136 L70 136 Z" fill="#6b4a33" />
        {/* 本体・シリンダー */}
        <rect x="68" y="80" width="30" height="34" rx="4" fill="#4a4a4a" />
        <rect x="62" y="88" width="42" height="22" rx="8" fill="#5c5c5c" />
        <path d="M66 99 L100 99" stroke="#3a3a3a" strokeWidth="2" />
        <rect x="80" y="74" width="6" height="8" rx="1" fill="#333" />
        {/* 銃身(奥に向かって細くなる) */}
        <path d="M71 82 L77 26 L89 26 L95 82 Z" fill="#3d3d3d" />
        <path d="M78 28 L80 80" stroke="#777" strokeWidth="2" />
        <rect x="80" y="22" width="6" height="6" rx="1" fill="#222" />
        {/* 銃口の光 */}
        <g className="fp-gun-muzzle">
          <path d="M83 -8 L89 12 L106 6 L93 20 L110 28 L91 28 L96 46 L83 32 L70 46 L75 28 L56 28 L73 20 L60 6 L77 12 Z" fill="#ffd23f" />
          <circle cx="83" cy="22" r="10" fill="#fff6c2" />
        </g>
        {/* 暴発の煙 */}
        <g className="fp-gun-smoke">
          <circle cx="83" cy="18" r="9" fill="#ddd" />
          <circle cx="92" cy="8" r="7" fill="#e8e8e8" />
          <circle cx="76" cy="4" r="6" fill="#eee" />
        </g>
      </svg>
    </div>
  );
}

/** 撃たれたときの画面のヒビ(ガラスが割れたような線) */
function Crack() {
  return (
    <svg className="fp-crack" viewBox="0 0 200 200" preserveAspectRatio="none">
      <g stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" opacity="0.9">
        <path d="M100 96 L62 40 L50 6" />
        <path d="M100 96 L140 30 L152 0" />
        <path d="M100 96 L186 84 L200 90" />
        <path d="M100 96 L168 168 L190 200" />
        <path d="M100 96 L92 170 L80 200" />
        <path d="M100 96 L30 140 L0 150" />
        <path d="M100 96 L18 78 L0 70" />
        <path d="M78 64 L118 60 L132 88 L124 122 L90 128 L76 104 Z" />
        <path d="M62 40 L140 30 M186 84 L168 168 M92 170 L30 140 M18 78 L62 40" opacity="0.5" />
      </g>
    </svg>
  );
}

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, state.phase !== 'done');
  const [mine, setMine] = useState<{ round: number; shot: Shot } | null>(null);
  const shotRound = useRef(-1);
  const myShot = mine?.round === state.round ? mine.shot : state.shots[me];
  const isSignal = state.phase === 'wait' && t >= state.signalAt;
  const isFake = state.phase === 'wait' && state.fakeAt != null && t >= state.fakeAt && t < state.fakeAt + 900 && !isSignal;
  const playing = !spectator && state.players.includes(me);
  const iLost = playing && state.phase === 'show' && !!state.roundWinner && state.roundWinner !== me;
  /** 撃たれて負けた(自分のフライングで負けたときは被弾の演出を出さない) */
  const iWasShot = iLost && !state.shots[me]?.foul;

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
      if (iWasShot) vibrate([120, 60, 220]);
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

  const shotText = (id: string) => {
    const s = state.shots[id];
    if (!s || s.ms === NO_SHOT) return '撃たなかった';
    if (s.foul) return 'フライング';
    return `${s.ms} ms`;
  };

  let center: React.ReactNode = null;
  if (state.phase === 'wait') {
    if (myShot?.foul) center = <div className="qd-text foul">フライング!</div>;
    else if (myShot) center = <div className="qd-text">{myShot.ms} ms</div>;
    else if (isSignal) center = <div className="qd-text don">ドン!!</div>;
    else if (isFake) center = <div className="qd-text fake">{state.fakeText}</div>;
    else if (t < state.readyAt) center = <div className="qd-text small">{state.round + 1} 本目</div>;
    else center = <div className="qd-text small">よーい……</div>;
  } else if (playing) {
    if (state.roundWinner === me) center = <div className="qd-text fp-result win">勝ち!</div>;
    else if (state.roundWinner) center = <div className="qd-text fp-result lose">{iWasShot ? 'やられた…' : 'フライング負け…'}</div>;
    else center = <div className="qd-text small banner-text">引き分け</div>;
  } else {
    const w = players.find((p) => p.id === state.roundWinner);
    center = <div className="qd-text small banner-text">{w ? `${w.name} の勝ち!` : 'この勝負は引き分け'}</div>;
  }

  // 自分が出ているときは自分を左側に置く
  const order = state.players.indexOf(me) === 1 ? [state.players[1], state.players[0]] : state.players.slice(0, 2);
  const flash = state.phase === 'show' && state.roundWinner;
  const meP = players.find((x) => x.id === me);
  const opp = players.find((x) => x.id === order[1]);

  let gun: GunState = 'idle';
  if (myShot?.foul) gun = 'foul';
  else if (iWasShot) gun = 'hit';
  else if (myShot && myShot.ms < NO_SHOT) gun = 'fired';

  return (
    <div className={`game quickdraw ${isSignal && !myShot ? 'signal' : ''}`} onPointerDown={shoot}>
      <div className="qd-score">
        {order.map((id, i) => {
          const p = players.find((x) => x.id === id);
          if (!p) return null;
          return (
            <div key={id} className={`qd-chip ${i === 0 ? 'left' : 'right'} ${id === me ? 'me' : ''}`}>
              <span className="nm">{playing && id === me ? 'あなた' : p.name}</span>
              <Stars n={state.wins[id] ?? 0} need={state.need} />
            </div>
          );
        })}
        <div className="qd-vs">
          VS
          <small>{state.need}本先取</small>
        </div>
      </div>

      {playing && opp && meP ? (
        <div className={`west fp ${flash && !iWasShot ? 'flash' : ''} ${iWasShot ? 'fp-hit' : ''} ${state.phase === 'wait' ? 'tense' : ''}`} key={`fp-${state.round}`}>
          <div className="sun" />
          <div className="mesa m1" />
          <div className="mesa m2" />
          <div className="ground" />
          <Cactus x={6} s={48} />
          <Cactus x={84} s={40} />
          {state.phase === 'wait' && (
            <div className="fp-wind">
              <i />
              <i />
              <i />
            </div>
          )}
          {state.phase === 'wait' && !isSignal && <div className="tumbleweed" />}
          <div className="fp-opp-pos">
            <FrontSlinger animal={opp.animal} pose={poseOf(opp.id)} />
            <div className="fp-opp-name">{opp.name}</div>
            {state.phase === 'show' && <div className="shot-label">{shotText(opp.id)}</div>}
          </div>
          <MyGun animal={meP.animal} st={gun} />
          {state.phase === 'show' && <div className="shot-label fp-my-label">あなた: {shotText(me)}</div>}
          {iWasShot && (
            <div className="fp-hit-overlay">
              <Crack />
            </div>
          )}
          <div className="qd-center">{center}</div>
        </div>
      ) : (
        <div className={`west ${flash ? 'flash' : ''}`}>
          <div className="sun" />
          <div className="mesa m1" />
          <div className="mesa m2" />
          <div className="ground" />
          <Cactus x={3} s={70} />
          <Cactus x={86} s={56} />
          {state.phase === 'wait' && !isSignal && <div className="tumbleweed" />}
          {order.map((id, i) => {
            const p = players.find((x) => x.id === id);
            const pos = SPOTS[i];
            if (!p) return null;
            return (
              <div key={id} className={`slinger-pos ${id === me ? 'me' : ''}`} style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>
                {id === me && <div className="you-arrow">あなた ▼</div>}
                <Gunslinger animal={p.animal} pose={poseOf(id)} flip={pos.flip} />
                {state.phase === 'show' && <div className="shot-label">{shotText(id)}</div>}
              </div>
            );
          })}
          <div className="qd-center">{center}</div>
        </div>
      )}

      {playing && state.phase === 'wait' && !myShot && <p className="hint">「ドン!!」が出たら画面のどこでもタップして撃て!</p>}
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

/** 1本の勝ち負けを決める。先に撃った方の勝ち、フライングは相手の勝ち、両方フライング・両方撃たないは引き分け */
function judge(s: S, now: number) {
  const [a, b] = s.players;
  const sa = s.shots[a];
  const sb = s.shots[b];
  const fa = !!sa?.foul;
  const fb = !!sb?.foul;
  let w: string | null = null;
  if (fa !== fb) w = fa ? b : a;
  else if (!fa) {
    const ma = sa ? sa.ms : NO_SHOT;
    const mb = sb ? sb.ms : NO_SHOT;
    if (ma < mb) w = a;
    else if (mb < ma) w = b;
  }
  s.roundWinner = w;
  if (w) s.wins[w] = (s.wins[w] ?? 0) + 1;
  for (const p of s.players) {
    const sh = s.shots[p];
    if (sh && !sh.foul && sh.ms < NO_SHOT) s.best[p] = Math.min(s.best[p] ?? NO_SHOT, sh.ms);
  }
  s.phase = 'show';
  s.showUntil = now + 3200;
}

/** CPU: 合図から反応時間後に撃つ。ニセの合図にときどきだまされる */
function cpu({ s, me, now, level, mem }: CpuCtx<S>): A | null {
  if (s.phase !== 'wait' || me in s.shots || now < s.readyAt) return null;
  if (mem.round !== s.round) {
    mem.round = s.round;
    mem.react = Math.max(170, lv(level, [440, 335, 260]) + gauss() * lv(level, [70, 50, 35]));
    mem.foul = s.fakeAt != null && Math.random() < lv(level, [0.22, 0.09, 0.03]);
    mem.foulDelay = rand(250, 450);
  }
  if (mem.foul && s.fakeAt != null && now >= s.fakeAt + mem.foulDelay && now < s.signalAt) return { k: 'shot', round: s.round, foul: true, ms: 0 };
  if (now >= s.signalAt + mem.react) return { k: 'shot', round: s.round, foul: false, ms: Math.round(mem.react) };
  return null;
}

export const quickdraw: GameDef<S, A> = {
  id: 'quickdraw',
  title: '早撃ちドン',
  emoji: '🤠',
  howTo: ['西部の荒野で早撃ち勝負! 「よーい……」のあと「ドン!!」が出たら画面をタップ', '先に撃った方がその回の勝ち。ドンの前に撃つとフライングで相手の勝ち', 'ニセの合図にだまされないで!'],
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
      best: {},
    };
    startRound(s, now);
    return s;
  },
  action(s, a, from, now) {
    if (s.phase !== 'wait' || a.round !== s.round || from in s.shots || !s.players.includes(from)) return false;
    s.shots[from] = { foul: !!a.foul, ms: Math.max(0, Math.min(NO_SHOT, a.ms)) };
    // 2人とも撃った、またはどちらかがフライングしたらその場で判定
    if (a.foul || s.players.every((p) => p in s.shots)) judge(s, now);
    return true;
  },
  tick(s, now) {
    if (s.phase === 'wait' && now > s.signalAt + TIMEOUT) {
      judge(s, now);
      return true;
    }
    if (s.phase === 'show' && now > s.showUntil) {
      // どちらかが規定の勝ち数に届くか、引き分けが続いて規定ラウンドに達したら終わり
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
    const [a, b] = s.players;
    const wa = s.wins[a] ?? 0;
    const wb = s.wins[b] ?? 0;
    let aWins: boolean;
    if (wa !== wb) aWins = wa > wb;
    else {
      // 規定ラウンドで決着しなかったときは一番速かった記録で判定。それも同じなら id 順で決める
      const ba = s.best[a] ?? NO_SHOT;
      const bb = s.best[b] ?? NO_SHOT;
      aWins = ba !== bb ? ba < bb : a < b;
    }
    return aWins ? [[a], [b]] : [[b], [a]];
  },
  cpu,
  View,
};
