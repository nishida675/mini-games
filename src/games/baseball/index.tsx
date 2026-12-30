import { useEffect, useRef, useState } from 'react';
import { animalInfo } from '../../lib/animals';
import { sfx, vibrate } from '../../lib/sfx';
import { Countdown } from '../../ui/common';
import { useNow, useOnChange } from '../../ui/hooks';
import { COUNTDOWN, type GameDef, type GameViewProps } from '../types';
import {
  actionState,
  batterOf,
  clamp,
  initState,
  judgeSwing,
  KIND_LABEL,
  MEET_LIMIT,
  MEET_RX,
  MEET_RY,
  MERCY,
  gaugeAcc,
  gaugePos,
  GAUGE,
  PITCH_INFO,
  PITCH_TYPES,
  pitcherOf,
  rankingOf,
  tickState,
  WINDUP,
  tierOf,
  TIER_LABEL,
  ZONES,
  type A,
  type Tier,
  type Kind,
  type PitchType,
  type Res,
  type S,
} from './logic';
import {
  ballScreen,
  BatPov,
  Batter,
  Catcher,
  CourseGrid,
  Fireworks,
  geoOf,
  Ground,
  GroundMound,
  HitBall,
  Mitt,
  PitchHand,
  Pitcher,
  pctX,
  pctY,
  Scoreboard,
  zoneToScreen,
  type Pov,
} from './scene';
import { baseballCpu } from './cpu';
import './baseball.css';

/**
 * ホームラン対決(野球・1対1)
 * 役割ごとの視点で表示する: バッター=打席から投手を見る / ピッチャー=マウンドから本塁を見る / 観戦者=本塁後方から全体。
 * ピッチャーは球種とコースを選んで上スワイプで投球。バッターは球が来た位置をタイミングよくタップして打つ。
 * 打撃判定はバッター端末で行い、結果だけをホストへ送る(見た目どおりに判定するため)。
 */

interface LocalHit {
  n: number;
  res: Res;
  dir: number;
  at: number;
  tap: { x: number; y: number } | null;
}

const CONTACT: Kind[] = ['hr', 'hit', 'out', 'foul'];

/** 投球のタイミングゲージ。中央のスイートスポットでタップすると最速・コースどおり */
const PITCH_DESC: Record<PitchType, string> = { fast: '最速! ゲージ速い', curve: '横に曲がる', fork: 'ストンと落ちる', slow: '遅い・ゲージ広め' };
const ZONE_NAMES = ['左上', '真ん中高め', '右上', '左', 'ど真ん中', '右', '左下', '真ん中低め', '右下', '高めのボール球', '低めのボール球', '左のボール球', '右のボール球'];

function Gauge({ type, pos, active, done, left, onTap }: { type: PitchType; pos: number; active: boolean; done: { tier: Tier; pos: number } | null; left: number; onTap: (e: React.PointerEvent) => void }) {
  const sw = GAUGE[type].sweet;
  const mark = done ? done.pos : pos;
  return (
    <div className={`bb-gauge-box ${active ? 'on' : ''} ${done ? 'done' : ''}`} onPointerDown={onTap}>
      <div className="bb-gauge-title">{done ? TIER_LABEL[done.tier] : active ? 'ここでタップ!' : 'コースを選ぶとゲージが動くよ'}</div>
      <div className="bb-gauge">
        <i className="z-ok" style={{ left: `${(0.5 - sw - (0.5 - sw) * 0.6) * 100}%`, width: `${(sw + (0.5 - sw) * 0.6) * 200}%` }} />
        <i className="z-good" style={{ left: `${(0.5 - sw - (0.5 - sw) * 0.3) * 100}%`, width: `${(sw + (0.5 - sw) * 0.3) * 200}%` }} />
        <i className="z-sweet" style={{ left: `${(0.5 - sw) * 100}%`, width: `${sw * 200}%` }} />
        {(active || done) && <b className="bb-gauge-mark" style={{ left: `${mark * 100}%` }} />}
      </div>
      <small>
        {type === 'fast' ? '速いけど決まれば最速!' : type === 'slow' ? 'ゆっくり・広め' : '変化球: やや速め'} / のこり {left} 秒
      </small>
    </div>
  );
}

function View({ state: s, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, s.phase !== 'done');
  const fieldRef = useRef<HTMLDivElement>(null);
  const bat = batterOf(s);
  const pit = pitcherOf(s);
  const isBatter = !spectator && me === bat;
  const isPitcher = !spectator && me === pit;
  const pov: Pov = isBatter ? 'bat' : isPitcher ? 'pitch' : 'watch';
  const g = geoOf(pov);
  const pBat = players.find((p) => p.id === bat);
  const pPit = players.find((p) => p.id === pit);
  const meInfo = players.find((p) => p.id === me);
  const X = (x: number) => pctX(g, x);
  const Y = (y: number) => pctY(g, y);

  // ピッチャーの選択(自分の端末の中だけ。投げるまで誰にも送らない)
  const [ptype, setPtype] = useState<PitchType>('fast');
  const [pzone, setPzone] = useState<number | null>(null);
  const [thrown, setThrown] = useState(-1);
  // タイミングゲージ: コースを選ぶと動き出す
  const [gaugeAt, setGaugeAt] = useState<number | null>(null);
  const [step, setStep] = useState<'type' | 'course' | 'gauge'>('type');
  const [myTier, setMyTier] = useState<{ n: number; tier: Tier; pos: number } | null>(null);

  // 投球を最初に見た時刻(ここを基準に再生するので、通信遅延で球が速くならない)
  const seen = useRef({ n: -1, at: 0 });
  if (s.pitch && seen.current.n !== s.pitch.n) seen.current = { n: s.pitch.n, at: now() };

  const [local, setLocal] = useState<LocalHit | null>(null);
  const localRef = useRef<LocalHit | null>(null);
  const [swingN, setSwingN] = useState(0);

  const pitch = s.pitch && (s.phase === 'flight' || s.phase === 'result') ? s.pitch : null;
  const release = seen.current.at + WINDUP;
  const ms = pitch ? t - release : -1;
  const myLocal = local && pitch && local.n === pitch.n ? local : null;
  const resultContact = s.phase === 'result' && s.last && pitch && s.last.n === pitch.n && CONTACT.includes(s.last.kind);

  // バッター: 振らずに球が通り過ぎたら「見逃し」を送る
  useEffect(() => {
    if (!isBatter || s.phase !== 'flight' || !s.pitch) return;
    const p = s.pitch;
    const wait = seen.current.at + WINDUP + p.flight + 380 - now();
    const id = setTimeout(() => {
      if (localRef.current?.n === p.n) return;
      const lh: LocalHit = { n: p.n, res: 'take', dir: 0, at: now(), tap: null };
      localRef.current = lh;
      setLocal(lh);
      send({ k: 'bat', n: p.n, res: 'take', dir: 0 });
    }, Math.max(0, wait));
    return () => clearTimeout(id);
  }, [isBatter, s.phase, s.pitch?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  /* --- 効果音 --- */
  const caught = !!pitch && ms >= pitch.flight && !(myLocal && CONTACT.includes(myLocal.res as Kind)) && !resultContact;
  useOnChange(pitch ? `${pitch.n}-${ms >= 0}` : '', (v) => {
    if (v.endsWith('true')) sfx.bbThrow();
  });
  useOnChange(pitch ? `${pitch.n}-${caught}` : '', (v) => {
    if (v.endsWith('true')) sfx.bbMitt();
  });
  useOnChange(s.phase === 'result' && s.last ? s.last.n : -1, (n) => {
    if (n < 0 || !s.last) return;
    const k = s.last.kind;
    if (CONTACT.includes(k) && localRef.current?.n !== n) sfx.bbHit();
    if (k === 'hr') {
      sfx.bbCheer();
      [0.3, 0.65, 1.0, 1.35, 1.7].forEach((d) => sfx.bbPop(d));
      vibrate([80, 60, 80]);
    } else if (k === 'k') {
      vibrate(200);
      setTimeout(() => sfx.bad(), 250);
    } else if (k === 'hit') sfx.good();
  });
  useOnChange(s.phase, (ph) => {
    if (ph === 'change' || ph === 'end') sfx.whistle();
  });

  /* --- バッター: 押したまま動かしてミートゾーンを合わせ、離した瞬間にスイング --- */
  // ミートゾーンの位置(ゾーン単位)。指の動きに相対的に追従するので、画面のどこを触ってもよい
  const [meet, setMeet] = useState({ x: 0, y: 0 });
  const meetRef = useRef({ x: 0, y: 0 });
  const hold = useRef<{ id: number; cx: number; cy: number; mx: number; my: number; scale: number } | null>(null);
  const [holding, setHolding] = useState(false);
  const canAim = isBatter && (s.phase === 'aim' || s.phase === 'flight');

  const onFieldDown = (e: React.PointerEvent) => {
    if (!canAim || hold.current) return;
    e.preventDefault();
    const el = fieldRef.current;
    if (!el) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const rect = el.getBoundingClientRect();
    hold.current = { id: e.pointerId, cx: e.clientX, cy: e.clientY, mx: meetRef.current.x, my: meetRef.current.y, scale: g.W / rect.width };
    setHolding(true);
  };
  const onFieldMove = (e: React.PointerEvent) => {
    const h = hold.current;
    if (!h || h.id !== e.pointerId) return;
    const rx = h.mx + ((e.clientX - h.cx) * h.scale) / g.zx;
    const ry = h.my + ((e.clientY - h.cy) * h.scale) / g.zy;
    const x = clamp(rx, -MEET_LIMIT, MEET_LIMIT);
    const y = clamp(ry, -MEET_LIMIT, MEET_LIMIT);
    // 端で止まったら基準点を付け直す(行き過ぎた指を戻したとき、すぐ動くように)
    if (x !== rx) {
      h.cx = e.clientX;
      h.mx = x;
    }
    if (y !== ry) {
      h.cy = e.clientY;
      h.my = y;
    }
    meetRef.current = { x, y };
    setMeet(meetRef.current);
  };
  const onFieldUp = (e: React.PointerEvent) => {
    const h = hold.current;
    if (!h || h.id !== e.pointerId) return;
    hold.current = null;
    setHolding(false);
    // 離した瞬間にスイング(ボールが飛んでいる間だけ)
    if (!isBatter || s.phase !== 'flight' || !s.pitch) return;
    const p = s.pitch;
    if (localRef.current?.n === p.n) return;
    const tNow = now();
    const msNow = tNow - (seen.current.at + WINDUP);
    if (msNow < 0 || msNow > p.flight + 300) return; // 投げる前・通り過ぎた後は振らない
    const m = meetRef.current;
    const { res, dir } = judgeSwing(msNow - p.flight, p.x - m.x, p.y - m.y, p);
    const sc = zoneToScreen(g, m.x, m.y);
    const lh: LocalHit = { n: p.n, res, dir, at: tNow, tap: sc };
    localRef.current = lh;
    setLocal(lh);
    setSwingN((x) => x + 1);
    if (res === 'miss') sfx.bbSwing();
    else {
      sfx.bbHit();
      vibrate(res === 'hr' ? 150 : 60);
    }
    send({ k: 'bat', n: p.n, res, dir, mx: m.x, my: m.y });
  };
  const onFieldCancel = () => {
    hold.current = null;
    setHolding(false);
  };

  /* --- ピッチャー: 球種とコースを選ぶとゲージが動き、タイミングよくタップして投げる --- */
  const canThrow = isPitcher && s.phase === 'aim' && t >= s.startAt && thrown !== s.n;
  // 新しい投球ごとにコースを選び直す
  useOnChange(`${s.phase}-${s.n}`, (v) => {
    if (v.startsWith('aim')) {
      setPzone(null);
      setGaugeAt(null);
      setStep('type');
    }
  });
  const pickZone = (z: number) => {
    if (!canThrow) return;
    setPzone(z);
    setGaugeAt(now());
    setStep('gauge');
    sfx.tap();
  };
  const pickType = (k: PitchType) => {
    if (!canThrow) return;
    setPtype(k);
    setStep('course');
    sfx.tap();
  };
  const goStep = (st: 'type' | 'course') => {
    if (!canThrow) return;
    setStep(st);
    setGaugeAt(null);
    if (st === 'type') setPzone(null);
  };
  const gaugeLocked = thrown === s.n;
  const gaugeTap = (e: React.PointerEvent) => {
    e.preventDefault();
    if (!canThrow || pzone == null || gaugeAt == null) return;
    const pos = gaugePos(ptype, now() - gaugeAt);
    const acc = gaugeAcc(ptype, pos);
    const tier = tierOf(acc);
    setThrown(s.n);
    setMyTier({ n: s.n + 1, tier, pos });
    if (tier === 'perfect') {
      sfx.good();
      vibrate(80);
    } else if (tier === 'wild') sfx.bad();
    else sfx.tap();
    send({ k: 'pitch', type: ptype, zone: pzone, acc });
  };

  /* --- 表示 --- */
  const pitcherPose: 'set' | 'windup' | 'throw' = !pitch ? 'set' : ms < 0 ? (ms > -WINDUP * 0.85 ? 'windup' : 'set') : 'throw';
  // 相手のスイングは結果が届いてから見せる
  const batterSwing = s.phase === 'result' && s.last && [...CONTACT, 'whiff'].includes(s.last.kind) ? s.last.n : 0;

  // 飛んでくる(遠ざかる)ボール・打球・ミット
  let ballEl: React.ReactNode = null;
  let hitEl: React.ReactNode = null;
  let mittAt: { x: number; y: number } | null = null;
  let mittBall = false;
  const contactKind: Kind | null = myLocal && CONTACT.includes(myLocal.res as Kind) ? (myLocal.res as Kind) : resultContact ? s.last!.kind : null;
  if (pitch && contactKind) {
    const from = zoneToScreen(g, pitch.x, pitch.y);
    hitEl = <HitBall key={`h${pitch.n}`} g={g} pov={pov} kind={contactKind} dir={myLocal ? myLocal.dir : s.last?.dir ?? 0} from={from} />;
  } else if (pitch && ms >= 0 && ms < pitch.flight) {
    const b = ballScreen(g, pitch, ms);
    ballEl = <div className="bb-ball" style={{ left: X(b.x), top: Y(b.y), width: X(b.r * 2) }} />;
  }
  if (pitch && ms >= 0) {
    if (!contactKind && ms >= pitch.flight) {
      mittAt = zoneToScreen(g, pitch.x, pitch.y);
      mittBall = true;
    } else if (pov !== 'bat') mittAt = zoneToScreen(g, pitch.x * 0.3, pitch.y * 0.3);
  } else if (pov === 'pitch' && s.phase === 'aim') {
    // キャッチャーが選んだコースに構える(自分の端末だけ)
    const z = ZONES[pzone ?? 4];
    mittAt = zoneToScreen(g, z[0], pzone == null ? 0.2 : z[1]);
  } else if (pov !== 'bat') mittAt = zoneToScreen(g, 0, 0.2);

  // 中央の大きな文字
  let big: React.ReactNode = null;
  let bigCls = '';
  if (s.phase === 'result' && s.last) {
    big = KIND_LABEL[s.last.kind];
    bigCls = `k-${s.last.kind}`;
  } else if (myLocal && myLocal.res !== 'take') {
    big = myLocal.res === 'miss' ? 'ブンッ' : 'カキーン!';
    bigCls = myLocal.res === 'miss' ? 'k-whiff' : 'k-hit';
  }

  const nameB = pBat?.name ?? '???';
  const nameP = pPit?.name ?? '???';

  let banner: React.ReactNode = null;
  if (s.phase === 'change') {
    const head =
      s.note === 'derbyStart'
        ? s.mode === 'party'
          ? 'ホームラン競争!'
          : '同点! ホームラン競争で決着!'
        : s.note === 'derbyNext'
          ? '交代!'
          : s.note === 'mercy'
            ? `${MERCY}点入ったのでチェンジ!`
            : s.note === 'limit'
              ? '球数が多いのでチェンジ!'
              : 'スリーアウト! チェンジ!';
    banner = (
      <div className="bb-banner">
        <b>{head}</b>
        <span>
          {s.stage === 'game' ? `${s.inning + 1}回${s.half === 0 ? '表' : '裏'} ` : ''}
          バッターは {nameB}
        </span>
        {!spectator && <span className="bb-banner-role">{isBatter ? 'あなたは バッター!' : 'あなたは ピッチャー!'}</span>}
      </div>
    );
  } else if (s.phase === 'end' || s.phase === 'done') {
    const r = rankingOf({ ...s, phase: 'done' });
    const w = r && r[0].length === 1 ? players.find((p) => p.id === r[0][0]) : null;
    banner = (
      <div className="bb-banner end">
        <b>{s.note === 'sayonara' ? 'サヨナラ!! ゲームセット!' : 'ゲームセット!'}</b>
        <span>{w ? `${w.name} の勝ち!` : '引き分け!'}</span>
      </div>
    );
  }

  // 実況
  let call = '';
  if (s.phase === 'aim') call = t < s.startAt ? 'プレイボール!' : `ピッチャー${nameP}、サインをのぞきこんで…`;
  else if (s.phase === 'flight') call = ms < 0 ? '振りかぶって…' : '投げた!';
  else if (s.phase === 'result' && s.last) call = s.last.call;
  else if (s.phase === 'change') call = `攻守交代。バッターは ${nameB}`;
  else call = '試合終了!';

  const aimLeft = Math.max(0, Math.ceil((s.until - t) / 1000));
  const batterMood = s.phase === 'result' && s.last ? (['hr', 'hit', 'walk'].includes(s.last.kind) ? 'happy' : ['k', 'out'].includes(s.last.kind) ? 'sad' : 'normal') : 'normal';
  const zoneBox = (
    <div className="bb-zone" style={{ left: X(g.zc.x - g.zx), top: Y(g.zc.y - g.zy), width: X(g.zx * 2), height: Y(g.zy * 2) }}>
      <i className="v1" />
      <i className="v2" />
      <i className="h1" />
      <i className="h2" />
    </div>
  );
  const mittEl = mittAt && (
    <div className={`bb-mitt ${mittBall ? 'catch' : ''}`} style={{ left: X(mittAt.x), top: Y(mittAt.y), width: X(pov === 'pitch' ? 34 : 40) }}>
      <Mitt ball={mittBall} />
    </div>
  );

  const meetColor = pBat ? animalInfo(pBat.animal).color : '#ffd23f';
  const meetEl = (pos: { x: number; y: number }, cls: string, k: number) => {
    const c = zoneToScreen(g, pos.x, pos.y);
    return (
      <div
        key={`meet-${k}`}
        className={`bb-meet ${cls}`}
        style={{ left: X(c.x), top: Y(c.y), width: X(MEET_RX * 2 * g.zx), height: Y(MEET_RY * 2 * g.zy), borderColor: meetColor, color: meetColor }}
      >
        <i />
      </div>
    );
  };

  return (
    <div className={`game baseball pov-${pov}`}>
      <Scoreboard s={s} players={players} me={me} />
      <div className="bb-call">
        <span className="bb-mic">実況</span>
        <span key={call} className="bb-call-text">
          {call}
        </span>
      </div>

      <div
        className={`bb-field ${s.phase === 'result' && s.last?.kind === 'k' ? 'shake' : ''}`}
        style={{ aspectRatio: `${g.W} / ${g.H}` }}
        ref={fieldRef}
        onPointerDown={onFieldDown}
        onPointerMove={onFieldMove}
        onPointerUp={onFieldUp}
        onPointerCancel={onFieldCancel}
      >
        {pov === 'pitch' ? (
          <>
            {/* ピッチャー視点: 奥にバッターとキャッチャー、手前に自分の手 */}
            <GroundMound />
            <div className="bb-catcher-pos" style={{ left: X(g.zc.x), top: Y(g.zc.y + g.zy * 1.9), width: X(84) }}>
              <Catcher />
            </div>
            {zoneBox}
            {mittEl}
            {pBat && (
              <div className="bb-batter-pos far" style={{ left: X(62), top: Y(62), width: X(92) }}>
                <Batter animal={pBat.animal} swing={batterSwing} mood={batterMood} />
              </div>
            )}
            {ballEl}
            {hitEl}
            {meInfo && <PitchHand animal={meInfo.animal} pose={pitcherPose} />}
          </>
        ) : (
          <>
            <Ground />
            {pPit && (
              <div className="bb-pitcher-pos" style={{ left: X(g.rel.x), top: Y(180) }}>
                <Pitcher animal={pPit.animal} pose={pitcherPose} />
              </div>
            )}
            {zoneBox}
            {pov === 'watch' && mittEl}
            {pov === 'bat' && mittBall && mittEl}
            {pov === 'watch' && s.phase === 'result' && s.last?.meet && meetEl(s.last.meet, 'swung', s.last.n)}
            {pov === 'watch' && pBat && (
              <div className="bb-batter-pos" style={{ left: X(26), top: Y(228), width: X(97) }}>
                <Batter animal={pBat.animal} swing={batterSwing} mood={batterMood} />
              </div>
            )}
            {ballEl}
            {hitEl}
            {pov === 'bat' && meetEl(meet, `${holding ? 'hold' : ''} ${myLocal && myLocal.res !== 'take' ? 'swung' : ''}`, swingN)}
            {pov === 'bat' && meInfo && (
              <div className="bb-batpov-follow" style={{ transform: `translate(${((meet.x * g.zx) / g.W) * 70}cqw, ${((meet.y * g.zy) / g.W) * 50}cqw)` }}>
                <BatPov animal={meInfo.animal} swing={myLocal && myLocal.res !== 'take' ? swingN : 0} />
              </div>
            )}
          </>
        )}
        {big && (
          <div key={`${s.last?.n}-${bigCls}`} className={`bb-big ${bigCls}`}>
            {big}
          </div>
        )}
        {s.phase === 'result' && pitch && (
          <div className="bb-pitchinfo">
            {PITCH_INFO[pitch.type].icon} {PITCH_INFO[pitch.type].name} {pitch.kmh}km/h {pitch.strike ? '' : '(ボール球)'}
            {!pitch.auto && <b className={`bb-tier-tag t-${pitch.tier}`}>{TIER_LABEL[pitch.tier]}</b>}
          </div>
        )}
        {pov === 'pitch' && myTier && pitch && myTier.n === pitch.n && ms < 900 && (
          <div key={`tier-${myTier.n}`} className={`bb-tier t-${myTier.tier}`}>
            {TIER_LABEL[myTier.tier]}
          </div>
        )}
        {s.phase === 'result' && s.last?.kind === 'hr' && <Fireworks key={s.last.n} />}
        {banner}
        <div className="bb-role">{spectator ? <b className="r-watch">観戦中</b> : isBatter ? <b className="r-bat">あなたは バッター</b> : <b className="r-pit">あなたは ピッチャー</b>}</div>
      </div>

      {/* 操作パネル(1 球種 → 2 コース → 3 ゲージ の順に表示) */}
      {isPitcher && s.phase === 'aim' && t >= s.startAt && (
        <div className="bb-panel">
          <div className="bb-steps">
            {(['type', 'course', 'gauge'] as const).map((k, i) => (
              <span key={k} className={`bb-step ${step === k ? 'on' : ''} ${['type', 'course', 'gauge'].indexOf(step) > i ? 'past' : ''}`}>
                {i + 1} {k === 'type' ? '球種' : k === 'course' ? 'コース' : '投げる'}
              </span>
            ))}
            <span className="bb-steps-left">のこり {aimLeft} 秒</span>
          </div>
          <div key={step} className="bb-step-body">
            {step === 'type' && (
              <div className="bb-types big">
                {PITCH_TYPES.map((k) => (
                  <button
                    key={k}
                    className={`bb-type ${ptype === k ? 'on' : ''}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      pickType(k);
                    }}
                  >
                    <span className="ic">{PITCH_INFO[k].icon}</span>
                    {PITCH_INFO[k].name}
                    <small>{PITCH_DESC[k]}</small>
                  </button>
                ))}
              </div>
            )}
            {step === 'course' && (
              <div className="bb-course-step">
                <div className="bb-chosen">
                  <button className="bb-back" onPointerDown={(e) => { e.preventDefault(); goStep('type'); }}>
                    ← 球種を選び直す
                  </button>
                  <span>
                    {PITCH_INFO[ptype].icon} {PITCH_INFO[ptype].name}
                  </span>
                </div>
                <div className="bb-course-wrap">
                  <small>どこに投げる?</small>
                  <CourseGrid zone={pzone ?? -1} onPick={pickZone} />
                </div>
              </div>
            )}
            {step === 'gauge' && (
              <div className="bb-gauge-step">
                <div className="bb-chosen">
                  {gaugeLocked ? (
                    <span className="bb-back off">投球中…</span>
                  ) : (
                    <button className="bb-back" onPointerDown={(e) => { e.preventDefault(); goStep('course'); }}>
                      ← 戻る
                    </button>
                  )}
                  <span>
                    {PITCH_INFO[ptype].icon} {PITCH_INFO[ptype].name} ・ {pzone != null ? ZONE_NAMES[pzone] : ''}
                  </span>
                </div>
                <Gauge
                  type={ptype}
                  pos={gaugeAt != null ? gaugePos(ptype, t - gaugeAt) : 0.5}
                  active={pzone != null && thrown !== s.n}
                  done={thrown === s.n ? myTier : null}
                  left={aimLeft}
                  onTap={gaugeTap}
                />
              </div>
            )}
          </div>
        </div>
      )}
      {isPitcher && s.phase !== 'aim' && (
        <p className="hint bb-hint">
          {s.phase === 'flight' && s.pitch
            ? s.pitch.auto
              ? `時間切れ! 自動で${PITCH_INFO[s.pitch.type].name}を投げた`
              : `${PITCH_INFO[s.pitch.type].name}を投げた! ${TIER_LABEL[s.pitch.tier]} ${s.pitch.kmh}km/h`
            : 'あなたはピッチャー。次の球に備えよう'}
        </p>
      )}
      {isBatter && (
        <p className="hint bb-hint">
          {s.phase === 'aim'
            ? `指を押したまま動かして○を合わせよう(ピッチャー考え中… ${aimLeft})`
            : s.phase === 'flight'
              ? holding
                ? 'ボールが来た瞬間に指を離してスイング!'
                : '押したまま○をボールに合わせ、来た瞬間に離す! 触らなければ見逃し'
              : s.stage === 'derby'
                ? `ホームランを狙え! のこり ${s.derby.per - (s.derby.done[bat] ?? 0)} 球`
                : '押したまま○を合わせて、離してスイング!'}
        </p>
      )}
      {spectator && <p className="hint bb-hint">観戦中</p>}
      <Countdown startAt={s.startAt} now={t} />
    </div>
  );
}

export const baseball: GameDef<S, A> = {
  id: 'baseball',
  title: 'ホームラン対決',
  emoji: '⚾',
  howTo: [
    'ピッチャーとバッターに分かれて読み合い勝負! 画面はそれぞれの目線になるよ',
    'ピッチャー: 球種とコースを選んで、上にスワイプで投げる。速くスワイプするほど速い球(でもコースがずれやすい)',
    'バッター: 画面を押したまま指を動かしてバットの当たる範囲(○)をボールに合わせ、来た瞬間に指を離してスイング! ○の真ん中でジャストならホームラン。触らなければ見逃し',
    'パーティー: 1人5球ずつのホームラン競争 / フリープレイ: 2イニングの試合(同点ならHR競争)',
  ],
  format: '1v1',
  minPlayers: 2,
  maxPlayers: 2,
  init(players, mode, now) {
    return initState(players.slice(0, 2), mode, now, COUNTDOWN);
  },
  action(s, a, from, now) {
    return actionState(s, a, from, now);
  },
  tick(s, now) {
    return tickState(s, now);
  },
  ranking(s) {
    return rankingOf(s);
  },
  cpu: baseballCpu,
  View,
};
