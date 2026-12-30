import { useRef, useState } from 'react';
import { sfx, vibrate } from '../../lib/sfx';
import { Avatar } from '../../ui/Avatar';
import { Countdown } from '../../ui/common';
import { useNow, useOnChange } from '../../ui/hooks';
import { COUNTDOWN, type GameDef, type GameViewProps, type CpuCtx } from '../types';
import { lv, rand } from '../cpuUtil';
import { aimFromSwipe, clamp, FEINT, KICK_G, mirrorZone, RUNUP, ZONE_ARROW, ZONE_M, zoneFromSwipe, zoneGoal, type Kick, type Outcome, type Zone } from './geom';
import { KeeperScene, KickerScene, SideScene, type Frame } from './scenes';
import './pk.css';

/**
 * PK戦(1対1)
 * 1本ごとにキッカーとキーパーを交代。キッカーはスワイプでシュート(向き=コース、長さ=高さ、速さ=強さ)。
 * キーパーは5方向へスワイプしてダイブ。判定はホストが「ホスト基準時刻」で行う。
 */


interface S {
  players: string[];
  /** 蹴る順(order[0] が先攻) */
  order: [string, string];
  perSide: number;
  maxKicks: number;
  kickNo: number;
  phase: 'play' | 'show' | 'done';
  readyAt: number;
  showUntil: number;
  results: Record<string, boolean[]>;
  cur: Kick;
}

type A = { k: 'kick'; no: number; aim: { x: number; y: number }; power: number; at: number } | { k: 'feint'; no: number; at: number } | { k: 'dive'; no: number; zone: Zone; at: number };


const KICK_LIMIT = 8000;
const GRACE = 120;
const SHOW = 2600;
const BETWEEN = 1700;
const SUDDEN_MAX = 5;

function gauss() {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}


/* ---------- View ---------- */

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, state.phase !== 'done');
  const cur = state.cur;
  const no = state.kickNo;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; pts: { x: number; y: number; t: number }[] } | null>(null);
  const [aimPrev, setAimPrev] = useState<{ x: number; y: number } | null>(null);
  const [localKick, setLocalKick] = useState<{ no: number; at: number } | null>(null);
  const [localFeint, setLocalFeint] = useState<{ no: number; at: number } | null>(null);
  const [localDive, setLocalDive] = useState<{ no: number; zone: Zone; at: number } | null>(null);
  const [warn, setWarn] = useState<{ until: number; text: string } | null>(null);

  const pl = (id: string) => players.find((p) => p.id === id);
  const kickerP = pl(cur.kicker);
  const keeperP = pl(cur.keeper);
  const iAmKicker = !spectator && me === cur.kicker;
  const iAmKeeper = !spectator && me === cur.keeper;

  // 時刻(ホストからの確定値があればそれ、なければ自分の操作から)
  const lk = localKick?.no === no ? localKick : null;
  const lf = localFeint?.no === no ? localFeint : null;
  const kickAt = cur.kickAt ?? lk?.at ?? null;
  const feintAt = cur.feintAt ?? lf?.at ?? null;
  const contactAt = cur.kickAt != null ? cur.contactAt : kickAt != null ? kickAt + RUNUP + (feintAt != null ? FEINT : 0) : Infinity;
  const arriveAt = cur.kickAt != null ? cur.arriveAt : Infinity;
  const dive = cur.dive ?? (localDive?.no === no ? localDive : null);
  const outcome = state.phase !== 'play' ? cur.outcome : null;

  const canKick = iAmKicker && state.phase === 'play' && kickAt == null && t >= state.readyAt;

  /* --- 効果音・振動 --- */
  useOnChange(`${no}-${t >= contactAt}`, (v) => {
    if (v.endsWith('true')) sfx.kick();
  });
  useOnChange(`${no}-${feintAt != null}`, (v) => {
    if (v.endsWith('true')) sfx.whistle();
  });
  useOnChange(`${no}-${outcome}`, () => {
    if (!outcome) return;
    if (outcome === 'goal') {
      sfx.cheer();
      if (iAmKicker) vibrate(150);
    } else if (outcome === 'save') {
      sfx.save();
      if (iAmKeeper) vibrate(150);
    } else if (outcome === 'post') sfx.post();
    else sfx.aww();
  });
  useOnChange(`${no}-${t >= state.readyAt}`, (v) => {
    if (v.endsWith('true') && iAmKicker && state.phase === 'play') vibrate(60);
  });

  /* --- 操作 --- */
  const toLocal = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    if (spectator) return;
    const nowT = now();
    // 助走中のタップ = フェイント
    if (iAmKicker && state.phase === 'play' && kickAt != null && feintAt == null && nowT < contactAt - 150) {
      setLocalFeint({ no, at: nowT });
      send({ k: 'feint', no, at: nowT });
      vibrate(30);
      return;
    }
    const p = toLocal(e);
    if (!p) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* 合成イベントなどでは捕捉できないことがある */
    }
    drag.current = { x: p.x, y: p.y, pts: [{ x: p.x, y: p.y, t: performance.now() }] };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toLocal(e);
    if (!p) return;
    d.pts.push({ x: p.x, y: p.y, t: performance.now() });
    if (d.pts.length > 30) d.pts.shift();
    if (iAmKicker && kickAt == null) setAimPrev(aimFromSwipe(KICK_G, p.x - d.x, p.y - d.y));
  };

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setAimPrev(null);
    if (!d || spectator) return;
    const p = toLocal(e) ?? d.pts[d.pts.length - 1];
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    const nowT = now();
    if (iAmKicker && state.phase === 'play' && kickAt == null) {
      if (nowT < state.readyAt) return;
      const aim = aimFromSwipe(KICK_G, dx, dy);
      if (!aim) {
        if (Math.hypot(dx, dy) >= 8) setWarn({ until: nowT + 1500, text: 'ゴールの方へ上向きにはらってね' });
        return;
      }
      // 最後の約120msの速さで強さを決める
      const pe = performance.now();
      const pts = [...d.pts, { x: p.x, y: p.y, t: pe }];
      let i = pts.length - 1;
      while (i > 0 && pe - pts[i - 1].t < 120) i--;
      const from = pts[Math.max(0, i - 1)];
      const dt = Math.max(16, pe - from.t);
      const v = Math.hypot(p.x - from.x, p.y - from.y) / dt;
      const power = clamp((v - 0.08) / 0.5, 0, 1);
      setLocalKick({ no, at: nowT });
      send({ k: 'kick', no, aim, power, at: nowT });
      sfx.tap();
      return;
    }
    if (iAmKeeper && state.phase === 'play' && cur.kickAt != null && dive == null && nowT < arriveAt) {
      // キーパー視点は左右が反転して見えるので、画面の向き → ゴール座標に直す
      const zone = mirrorZone(zoneFromSwipe(dx, dy));
      setLocalDive({ no, zone, at: nowT });
      send({ k: 'dive', no, zone, at: nowT });
      vibrate(40);
    }
  };

  /* --- 描画の計算 --- */
  let kp = 0;
  let kpose: Frame['kpose'] = 'stand';
  const feinting = feintAt != null && t >= feintAt && t < feintAt + FEINT;
  if (kickAt != null) {
    let el = t - kickAt;
    if (feintAt != null && t > feintAt) el -= Math.min(FEINT, t - feintAt);
    kp = clamp(el / RUNUP, 0, 1);
    kpose = t >= contactAt ? (t < contactAt + 500 ? 'kick' : 'stand') : feinting ? 'stop' : 'run';
  }

  /* --- 文字 --- */
  const kickerName = kickerP?.name ?? '???';
  const isSudden = no >= state.perSide * 2;
  let banner: React.ReactNode = null;
  let bannerCls = '';
  if (state.phase === 'play' && t < state.readyAt && no > 0) {
    const nth = Math.floor(no / 2) + 1;
    banner = (
      <>
        <small>{isSudden ? 'サドンデス!' : `${nth} 本目`}</small>
        {iAmKicker ? 'あなたがキッカー!' : iAmKeeper ? 'あなたがキーパー!' : `キッカー: ${kickerName}`}
      </>
    );
    bannerCls = 'intro';
  } else if (outcome) {
    bannerCls = outcome;
    if (outcome === 'goal') banner = 'ゴール!!';
    else if (outcome === 'save') banner = 'ナイスキーパー!';
    else if (outcome === 'post') banner = 'ポストにあたった!';
    else banner = 'はずれ!';
  } else if (feinting) {
    banner = 'フェイント!?';
    bannerCls = 'feint';
  }

  let hint = '';
  if (spectator) hint = '観戦中';
  else if (state.phase === 'done') hint = '試合終了!';
  else if (state.phase === 'play' && t < state.readyAt) hint = iAmKicker ? 'あなたが先にキッカー!' : iAmKeeper ? 'あなたは先にキーパー!' : '';
  else if (state.phase === 'play' && t >= state.readyAt) {
    if (iAmKicker) {
      if (kickAt == null) {
        const left = Math.ceil((state.readyAt + KICK_LIMIT - t) / 1000);
        hint = `ゴールへ向かって指をはらってシュート!${left <= 4 ? `(あと ${Math.max(0, left)} 秒)` : ''}`;
      } else if (feintAt == null && t < contactAt - 150) hint = '助走中にタップでフェイント(1回だけ)';
      else hint = 'いけっ!';
    } else if (iAmKeeper) {
      if (dive) hint = `${ZONE_ARROW[mirrorZone(dive.zone)]} に飛んだ!`;
      else if (kickAt == null) hint = `${kickerName} の助走を待て…`;
      else hint = 'コースを読んでスワイプでダイブ! ↖ ↙ ↑ ↗ ↘';
    }
  }
  const warnText = warn && t < warn.until ? warn.text : null;

  const mood = (id: string): 'normal' | 'happy' | 'sad' => {
    if (!outcome) return 'normal';
    const kickerWon = outcome === 'goal';
    if (id === cur.kicker) return kickerWon ? 'happy' : 'sad';
    return kickerWon ? 'sad' : 'happy';
  };

  const view: 'kicker' | 'keeper' | 'side' = iAmKicker ? 'kicker' : iAmKeeper ? 'keeper' : 'side';
  const frame: Frame = {
    t,
    cur,
    playing: state.phase === 'play',
    kickAt,
    contactAt,
    arriveAt,
    feinting,
    dive,
    outcome,
    kp,
    kpose,
    kicker: kickerP,
    keeper: keeperP,
    mood,
    aim: aimPrev,
    canKick,
    showZones: iAmKeeper && state.phase === 'play' && !dive && cur.kickAt != null,
  };

  return (
    <div className={`game pk view-${view}`}>
      <ScoreBoard state={state} players={players} me={me} />
      <div className="pk-scene" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)}>
        <svg ref={svgRef} viewBox="0 0 100 140" preserveAspectRatio="xMidYMid meet">
          {view === 'kicker' ? <KickerScene f={frame} me={pl(me)} /> : view === 'keeper' ? <KeeperScene f={frame} me={pl(me)} /> : <SideScene f={frame} />}
        </svg>
        {banner && <div className={`pk-banner ${bannerCls}`}>{banner}</div>}
        {outcome && cur.auto && <div className="pk-sub">時間切れ… ちょこんとシュート</div>}
        {state.phase === 'done' && <div className="pk-banner end">試合終了!</div>}
      </div>
      <p className={`hint pk-hint ${warnText ? 'warn' : ''}`}>{warnText ?? hint}</p>
      {no === 0 && state.phase === 'play' && <Countdown startAt={state.readyAt} now={t} />}
    </div>
  );
}

function ScoreBoard({ state, players, me }: { state: S; players: GameViewProps['players']; me: string }) {
  return (
    <div className="pk-score">
      {state.order.map((id) => {
        const p = players.find((x) => x.id === id);
        if (!p) return null;
        const r = state.results[id] ?? [];
        const slots = Math.max(state.perSide, r.length);
        const goals = r.filter(Boolean).length;
        const isKicker = state.phase !== 'done' && state.cur.kicker === id;
        return (
          <div key={id} className={`pk-row ${id === me ? 'me' : ''} ${isKicker ? 'kicking' : ''}`}>
            <Avatar animal={p.animal} size={30} />
            <span className="nm">{p.name}</span>
            <span className="marks">
              {Array.from({ length: slots }, (_, i) => (
                <span key={i} className={i < r.length ? (r[i] ? 'o' : 'x') : 'e'}>
                  {i < r.length ? (r[i] ? '●' : '×') : '○'}
                </span>
              ))}
            </span>
            <b className="goals">{goals}</b>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- ルール(ホストで動く) ---------- */

function newKick(s: S): Kick {
  const kicker = s.order[s.kickNo % 2];
  const keeper = s.order[(s.kickNo + 1) % 2];
  return { kicker, keeper, kickAt: null, contactAt: 0, arriveAt: 0, aim: { x: 0, y: 0 }, shot: { x: 0, y: 0 }, power: 0, feintAt: null, dive: null, auto: false, outcome: null, judgedAt: 0 };
}

function startKick(s: S, at: number, aim: { x: number; y: number }, power: number, auto: boolean) {
  const c = s.cur;
  c.kickAt = at;
  c.contactAt = at + RUNUP;
  c.aim = { x: clamp(aim.x, -1.8, 1.8), y: clamp(aim.y, 0.05, 1.5) };
  c.power = clamp(power, 0, 1);
  c.auto = auto;
  // 強いほど・隅を狙うほどブレる
  const p = c.power;
  const sx = 0.03 + 0.12 * p * (0.4 + Math.abs(c.aim.x));
  const sy = 0.03 + 0.1 * p * (0.4 + c.aim.y);
  c.shot = { x: c.aim.x + gauss() * sx, y: Math.max(0.04, c.aim.y + gauss() * sy) };
  c.arriveAt = c.contactAt + Math.round(750 - 400 * p);
}

function judge(s: S, now: number) {
  const c = s.cur;
  const gx = c.shot.x;
  const gy = c.shot.y;
  let out: Outcome;
  if (Math.abs(gx) >= 1.04 || gy >= 1.05) out = 'miss';
  else if (Math.abs(gx) > 0.96 || gy > 0.96) out = 'post';
  else {
    const X = gx * 3.66;
    const Y = gy * 2.44;
    let center = { x: 0, y: 1.0 };
    let reach = 1.15; // 飛ばずに立っていた
    if (c.dive) {
      const D = c.dive.at;
      if (D <= c.contactAt) {
        // 蹴る前に飛んだ: 広く守れる。ただし早すぎると着地してしまう
        const early = c.contactAt - D;
        reach = 1.7 - 1.0 * clamp((early - 350) / 800, 0, 1);
        center = ZONE_M[c.dive.zone];
      } else {
        const late = (D - c.contactAt) / Math.max(1, c.arriveAt - c.contactAt);
        if (late >= 1) reach = 0.7; // 間に合わず、ほぼその場
        else {
          reach = 1.7 * (1 - late);
          center = ZONE_M[c.dive.zone];
        }
      }
    }
    reach *= 1 - 0.4 * c.power;
    out = Math.hypot(X - center.x, Y - center.y) <= reach ? 'save' : 'goal';
  }
  c.outcome = out;
  c.judgedAt = now;
  s.results[c.kicker].push(out === 'goal');
  s.phase = 'show';
  s.showUntil = now + SHOW;
}

function isOver(s: S): boolean {
  const [a, b] = s.order;
  const ra = s.results[a];
  const rb = s.results[b];
  const ga = ra.filter(Boolean).length;
  const gb = rb.filter(Boolean).length;
  const taken = ra.length + rb.length;
  if (taken < s.perSide * 2) {
    const remA = s.perSide - ra.length;
    const remB = s.perSide - rb.length;
    return ga > gb + remB || gb > ga + remA;
  }
  if (ra.length !== rb.length) return false;
  return ga !== gb || taken >= s.maxKicks;
}

/** CPU: キッカーは隅をねらって蹴る(ときどきフェイント)。キーパーは読み+タイミングでダイブ */
function cpu({ s, me, now, level, mem }: CpuCtx<S>): A | null {
  if (s.phase !== 'play') return null;
  const c = s.cur;
  const no = s.kickNo;
  if (mem.no !== no) {
    mem.no = no;
    mem.kickAt = s.readyAt + rand(1000, 2600);
    mem.feint = Math.random() < lv(level, [0.05, 0.2, 0.3]);
    mem.dive = null;
  }
  if (c.kicker === me) {
    if (c.kickAt == null) {
      if (now < mem.kickAt) return null;
      const side = Math.random() < 0.5 ? -1 : 1;
      const x = side * rand(0.3, lv(level, [0.95, 0.8, 0.82]));
      const y = rand(0.12, lv(level, [0.95, 0.8, 0.75]));
      const power = clamp(lv(level, [0.55, 0.68, 0.74]) + rand(-0.12, 0.12), 0.2, 1);
      return { k: 'kick', no, aim: { x, y }, power, at: now };
    }
    if (mem.feint && c.feintAt == null && now >= c.kickAt + 350 && now < c.contactAt - 150) {
      mem.feint = false;
      return { k: 'feint', no, at: now };
    }
    return null;
  }
  if (c.keeper === me && c.kickAt != null && !c.dive) {
    if (!mem.dive) {
      const zones: Zone[] = ['LH', 'LL', 'C', 'RH', 'RL'];
      let zone = zones[Math.floor(Math.random() * zones.length)];
      if (Math.random() < lv(level, [0.22, 0.33, 0.42])) {
        // 読みが当たった: 実際に飛んでくる方向にいちばん近いゾーン
        zone = zones.reduce((b, z) => (Math.hypot(zoneGoal(z).x - c.shot.x, zoneGoal(z).y - c.shot.y) < Math.hypot(zoneGoal(b).x - c.shot.x, zoneGoal(b).y - c.shot.y) ? z : b));
      }
      const off = rand(-320, lv(level, [280, 200, 140]));
      // よわい CPU はフェイントにひっかかる(最初の予定どおりに飛ぶ)
      mem.dive = { zone, off, fixed: level === 0 ? c.contactAt + off : null };
    }
    const at = mem.dive.fixed ?? c.contactAt + mem.dive.off;
    if (now >= at) return { k: 'dive', no, zone: mem.dive.zone, at: now };
  }
  return null;
}

export const pk: GameDef<S, A> = {
  id: 'pk',
  title: 'PK戦',
  emoji: '⚽',
  howTo: [
    'キッカーとキーパーを1本ずつ交代。ゴールの多い方の勝ち',
    'キッカー: ボールからゴールへ指をはらう。向き=コース、長さ=高さ、速さ=強さ。強く隅を狙うと外れやすい',
    'キッカー: 助走中にタップでフェイント(1本に1回)',
    'キーパー: 相手が助走を始めたら ↖↙↑↗↘ にスワイプでダイブ。早めに飛ぶと広く守れるけど、読みが外れたら終わり',
  ],
  format: '1v1',
  minPlayers: 2,
  maxPlayers: 2,
  init(players, mode, now) {
    const order: [string, string] = Math.random() < 0.5 ? [players[0], players[1]] : [players[1], players[0]];
    const perSide = mode === 'party' ? 3 : 5;
    const s: S = {
      players,
      order,
      perSide,
      maxKicks: (perSide + SUDDEN_MAX) * 2,
      kickNo: 0,
      phase: 'play',
      readyAt: now + COUNTDOWN,
      showUntil: 0,
      results: Object.fromEntries(players.map((p) => [p, [] as boolean[]])),
      cur: null as unknown as Kick,
    };
    s.cur = newKick(s);
    return s;
  },
  action(s, a, from, now) {
    if (s.phase !== 'play' || a.no !== s.kickNo) return false;
    const c = s.cur;
    // 端末の申告時刻はホスト基準。未来や古すぎる値は丸める
    const at = clamp(a.at, now - 800, now);
    if (a.k === 'kick') {
      if (from !== c.kicker || c.kickAt != null) return false;
      startKick(s, Math.max(s.readyAt, at), a.aim ?? { x: 0, y: 0.1 }, Number(a.power) || 0, false);
      return true;
    }
    if (a.k === 'feint') {
      if (from !== c.kicker || c.kickAt == null || c.feintAt != null) return false;
      if (at < c.kickAt || at > c.contactAt - 100) return false;
      c.feintAt = at;
      c.contactAt += FEINT;
      c.arriveAt += FEINT;
      return true;
    }
    if (a.k === 'dive') {
      if (from !== c.keeper || c.kickAt == null || c.dive) return false;
      if (!['LH', 'LL', 'C', 'RH', 'RL'].includes(a.zone)) return false;
      c.dive = { zone: a.zone, at: Math.max(c.kickAt, at) };
      return true;
    }
    return false;
  },
  tick(s, now) {
    const c = s.cur;
    if (s.phase === 'play') {
      if (c.kickAt == null && now > s.readyAt + KICK_LIMIT) {
        // キッカーが蹴らない → 正面に弱いシュート
        startKick(s, now, { x: 0, y: 0.12 }, 0.1, true);
        return true;
      }
      if (c.kickAt != null && now >= c.arriveAt + GRACE) {
        judge(s, now);
        return true;
      }
      return false;
    }
    if (s.phase === 'show' && now > s.showUntil) {
      if (isOver(s)) s.phase = 'done';
      else {
        s.kickNo += 1;
        s.phase = 'play';
        s.readyAt = now + BETWEEN;
        s.cur = newKick(s);
      }
      return true;
    }
    return false;
  },
  ranking(s) {
    if (s.phase !== 'done') return null;
    const [a, b] = s.order;
    const ga = s.results[a].filter(Boolean).length;
    const gb = s.results[b].filter(Boolean).length;
    if (ga === gb) return [[a, b]];
    return ga > gb ? [[a], [b]] : [[b], [a]];
  },
  cpu,
  View,
};
