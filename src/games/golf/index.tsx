import { useEffect, useRef, useState } from 'react';
import { animalInfo } from '../../lib/animals';
import { sfx, vibrate } from '../../lib/sfx';
import { Avatar } from '../../ui/Avatar';
import { Countdown } from '../../ui/common';
import type { PlayerInfo } from '../../types';
import type { GameDef, GameViewProps } from '../types';
import { HOLES, type Hole, type Surf, capOf, nearGreen, surfAt } from './course';
import { type A, type S, action, holeOf, init, ranking, scoreName, tick, totalOf } from './logic';
import { Renderer, type BallView, type Cam, type Frame } from './render';
import {
  type Ball,
  CLUBS,
  CLUB_ORDER,
  type ClubId,
  GAUGE_SPEED,
  IMPACT_W,
  SWEET,
  type SimEvent,
  TIER_LABEL,
  type Tier,
  accuracy,
  autoClub,
  dropPoint,
  gaugeBack,
  gaugeUp,
  liePower,
  newBall,
  puttGauge,
  puttRange,
  step,
  strike,
} from './sim';
import { golfCpu } from './cpu';
import './golf.css';

/**
 * どうぶつゴルフ「そよかぜカントリー」
 * ボールの後ろから見る擬似3Dのゴルフ(全員戦・2〜4人)。全員が同じホールを同時に回る。
 * ボールの物理は各端末で計算し、ショットごとに止まった位置と打数をホストへ送る。
 */

type Phase = 'aim' | 'power' | 'acc' | 'fly' | 'after' | 'done' | 'timeup';

interface Ghost {
  id: string;
  x: number;
  y: number;
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  t0: number;
  dur: number;
  arc: number;
  k: number;
  z: number;
}

interface Msg {
  text: string;
  sub?: string;
  cls?: string;
  key: number;
  until: number;
}

interface Game {
  hi: number;
  ball: Ball;
  strokes: number;
  heading: number;
  shotHeading: number;
  club: ClubId;
  autoClub: boolean;
  lie: Surf;
  phase: Phase;
  t0: number;
  t1: number;
  power: number;
  accPos: number | null;
  tier: Tier | null;
  afterUntil: number;
  /** 打った場所(キャラを立たせる) */
  ox: number;
  oy: number;
  swingAt: number;
  trail: { x: number; y: number; z: number }[];
  rot: number;
  cam: Cam;
  watch: number;
  holedN: number;
}

const SL = '\u{1F6A9}';
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const LIE_NAME: Record<Surf, string> = { tee: 'ティー', fair: 'フェアウェイ', rough: 'ラフ', bunker: 'バンカー', green: 'グリーン', water: '池', ob: 'OB' };

/** ボールの先のフェアウェイを狙う(届かないときはフェアウェイ上の届くところ) */
function defaultHeading(h: Hole, x: number, y: number, reach: number): number {
  const toPin = Math.atan2(h.pin.y - y, h.pin.x - x);
  const dPin = Math.hypot(h.pin.x - x, h.pin.y - y);
  if (reach >= dPin * 0.92) return toPin;
  const pts = h.fair.pts;
  const samples: { x: number; y: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const L = Math.hypot(bx - ax, by - ay);
    for (let d = 0; d < L; d += 2) samples.push({ x: ax + ((bx - ax) * d) / L, y: ay + ((by - ay) * d) / L });
  }
  let near = 0;
  let nd = Infinity;
  samples.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < nd) {
      nd = d;
      near = i;
    }
  });
  let best: { x: number; y: number } | null = null;
  for (let i = near + 1; i < samples.length; i++) {
    const p = samples[i];
    if (Math.hypot(p.x - x, p.y - y) <= reach * 0.96) best = p;
  }
  return best ? Math.atan2(best.y - y, best.x - x) : toPin;
}

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const avRef = useRef<HTMLDivElement>(null);
  const rendRef = useRef<Renderer | null>(null);
  const stRef = useRef(state);
  stRef.current = state;
  const sendRef = useRef(send);
  sendRef.current = send;
  const nowRef = useRef(now);
  nowRef.current = now;
  const playersRef = useRef<PlayerInfo[]>(players);
  playersRef.current = players;
  const [, setFrame] = useState(0);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [toasts, setToasts] = useState<{ key: number; text: string }[]>([]);
  const msgKey = useRef(0);
  const drag = useRef<{ id: number; x: number } | null>(null);

  const say = (text: string, sub?: string, cls?: string, ms = 1600) => {
    setMsg({ text, sub, cls, key: ++msgKey.current, until: performance.now() + ms });
  };

  const gRef = useRef<Game | null>(null);
  if (!gRef.current) {
    const h = holeOf(state);
    const b = state.balls[me];
    const ball = newBall(b ? b.x : h.tee.x, b ? b.y : h.tee.y);
    gRef.current = {
      hi: state.hi,
      ball,
      strokes: b?.n ?? 0,
      heading: 0,
      shotHeading: 0,
      club: 'driver',
      autoClub: true,
      lie: 'tee',
      phase: b && b.st !== 0 ? 'done' : 'aim',
      t0: 0,
      t1: 0,
      power: 0,
      accPos: null,
      tier: null,
      afterUntil: 0,
      ox: ball.x,
      oy: ball.y,
      swingAt: 0,
      trail: [],
      rot: 0,
      cam: { x: ball.x, y: ball.y + 11, h: -Math.PI / 2, z: 5.5 },
      watch: 0,
      holedN: 0,
    };
    prepareAim(gRef.current, h, true);
  }
  const g = gRef.current;

  /** 打つ前の準備(ライ・クラブ・向き) */
  function prepareAim(gm: Game, h: Hole, snapCam = false) {
    const b = gm.ball;
    gm.lie = surfAt(h, b.x, b.y);
    const dist = Math.hypot(h.pin.x - b.x, h.pin.y - b.y);
    if (gm.autoClub || (gm.club === 'putter') !== (gm.lie === 'green')) {
      gm.club = autoClub(dist, gm.lie, nearGreen(h, b.x, b.y));
      gm.autoClub = true;
    }
    if (gm.lie === 'green') gm.club = 'putter';
    gm.heading = gm.club === 'putter' ? Math.atan2(h.pin.y - b.y, h.pin.x - b.x) : defaultHeading(h, b.x, b.y, CLUBS[gm.club].carry * liePower(gm.lie, gm.club));
    gm.ox = b.x;
    gm.oy = b.y;
    if (snapCam) {
      const D = gm.club === 'putter' ? 4.5 : 11;
      gm.cam = { x: b.x - Math.cos(gm.heading) * D, y: b.y - Math.sin(gm.heading) * D, h: gm.heading, z: gm.club === 'putter' ? 2.2 : 5.5 };
    }
  }

  const reach = () => (g.club === 'putter' ? puttRange(distToPin()) : CLUBS[g.club].carry * liePower(g.lie, g.club));
  const distToPin = () => {
    const h = holeOf(stRef.current);
    return Math.hypot(h.pin.x - g.ball.x, h.pin.y - g.ball.y);
  };

  const canPlay = () => {
    const s = stRef.current;
    const t = nowRef.current();
    return !spectator && s.phase === 'play' && t >= s.startAt && t < s.endAt;
  };

  /** ショットボタン */
  const startSwing = () => {
    if (g.phase !== 'aim' || !canPlay()) return;
    g.phase = 'power';
    g.t0 = performance.now();
    g.power = 0;
    g.accPos = null;
    g.tier = null;
    sfx.tap();
  };

  const doStrike = (power: number, accPos: number | null, perfNow: number) => {
    const h = holeOf(stRef.current);
    const isPutt = g.club === 'putter';
    let acc = 0;
    if (!isPutt) {
      const r = accuracy(accPos);
      acc = r.acc;
      g.tier = r.tier;
      // バンカー・ラフは少しぶれる
      if (g.lie === 'bunker') acc += (Math.random() - 0.5) * 0.3;
      else if (g.lie === 'rough') acc += (Math.random() - 0.5) * 0.12;
    }
    g.power = power;
    g.accPos = accPos;
    g.shotHeading = g.heading;
    g.ox = g.ball.x;
    g.oy = g.ball.y;
    strike(g.ball, h, g.club, g.heading, power, acc, g.lie);
    g.phase = 'fly';
    g.swingAt = perfNow;
    g.trail = [];
    if (isPutt) {
      sfx.gfPutt();
    } else {
      sfx.gfSwing();
      sfx.gfShot(g.tier === 'nice' || g.tier === 'good');
      vibrate(g.tier === 'nice' ? [30, 30, 60] : 40);
      const t = g.tier!;
      say(TIER_LABEL[t], power >= 0.97 ? 'フルショット!' : `パワー ${Math.round(power * 100)}%`, `tier-${t}`, 1300);
    }
  };

  /** 画面タップ(ゲージ中) */
  const gaugeTap = () => {
    const perf = performance.now();
    if (g.phase === 'power') {
      if (g.club === 'putter') {
        doStrike(puttGauge(perf - g.t0), null, perf);
        return;
      }
      const { pos } = gaugeUp(perf - g.t0);
      g.power = Math.max(0.03, pos);
      g.phase = 'acc';
      g.t1 = perf;
      sfx.tap();
      return;
    }
    if (g.phase === 'acc') {
      const pos = gaugeBack(g.power, perf - g.t1);
      doStrike(g.power, pos, perf);
    }
  };

  const cycleClub = () => {
    if (g.phase !== 'aim') return;
    const onGreen = g.lie === 'green';
    if (onGreen) return;
    const i = CLUB_ORDER.indexOf(g.club);
    let next = CLUB_ORDER[(i + 1) % CLUB_ORDER.length];
    // ドライバーはティーとフェアウェイだけ
    if (next === 'driver' && g.lie !== 'tee' && g.lie !== 'fair') next = 'iron';
    g.club = next;
    g.autoClub = false;
    sfx.tap();
  };

  // メインループ
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const renderer = new Renderer(canvas);
    rendRef.current = renderer;
    const ro = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) renderer.resize(r.width, r.height);
    });
    ro.observe(wrap);
    const r0 = wrap.getBoundingClientRect();
    renderer.resize(Math.max(1, r0.width), Math.max(1, r0.height));

    // 名札の顔(Avatar の SVG を画像に)
    const faces = new Map<string, HTMLImageElement>();
    avRef.current?.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => {
      const svg = el.querySelector('svg');
      if (!svg) return;
      let src = svg.outerHTML;
      if (!src.includes('xmlns=')) src = src.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
      faces.set(el.dataset.k!, img);
    });
    const colorOf = (id: string) => {
      const p = playersRef.current.find((q) => q.id === id);
      return p ? animalInfo(p.animal).color : '#888';
    };
    const nameOf = (id: string) => playersRef.current.find((q) => q.id === id)?.name ?? '???';

    const ghosts = new Map<string, Ghost>();
    const syncGhosts = (snap: boolean) => {
      const s = stRef.current;
      const perf = performance.now();
      for (const id of s.players) {
        if (id === me && !spectator) continue;
        const b = s.balls[id];
        if (!b) continue;
        let gh = ghosts.get(id);
        if (!gh || snap) {
          gh = { id, x: b.x, y: b.y, fx: b.x, fy: b.y, tx: b.x, ty: b.y, t0: 0, dur: 1, arc: 0, k: b.k, z: 0 };
          ghosts.set(id, gh);
          continue;
        }
        if (gh.k !== b.k) {
          gh.k = b.k;
          gh.fx = gh.x;
          gh.fy = gh.y;
          gh.tx = b.x;
          gh.ty = b.y;
          gh.t0 = perf;
          const d = Math.hypot(gh.tx - gh.fx, gh.ty - gh.fy);
          gh.dur = Math.min(2200, 500 + d * 7);
          gh.arc = d > 8 ? Math.min(22, d * 0.1) : 0;
        }
      }
    };
    syncGhosts(true);

    const seenEv = new Set<number>(stRef.current.ev.map((e) => e.i));
    let lastPerf = performance.now();
    let lastPhaseCard = stRef.current.phase === 'card';
    let toastKey = 0;

    const emit = (e: SimEvent) => {
      switch (e) {
        case 'land':
          sfx.gfLand();
          break;
        case 'bunker':
          sfx.gfLand(true);
          break;
        case 'splash':
          sfx.gfSplash();
          vibrate(120);
          break;
        case 'ob':
          sfx.gfOops();
          vibrate(120);
          break;
        case 'cup':
          sfx.gfCup();
          sfx.gfClap(18);
          vibrate([60, 40, 120]);
          break;
        case 'lip':
          sfx.tap();
          break;
        case 'stop':
          break;
      }
    };

    /** ボールが止まったとき */
    const settle = (perf: number) => {
      const s = stRef.current;
      const h = holeOf(s);
      const b = g.ball;
      const par = h.par;
      const cap = capOf(h);
      const prevLie = g.lie;
      g.strokes += 1;
      let st: 0 | 1 | 2 = 0;
      let wait = 1500;
      if (b.holed) {
        st = 1;
        say(g.strokes === 1 ? 'ホールインワン!!' : 'カップイン!', `${g.strokes}打 ${g.strokes === 1 ? '' : scoreName(g.strokes, par)}`, 'cup', 3200);
      } else if (b.pen) {
        g.strokes += 1;
        const d = dropPoint(b, h);
        b.x = d.x;
        b.y = d.y;
        b.z = 0;
        say(b.pen === 'water' ? '池ポチャ!' : 'OB!', '1打罰 → 手前から打ち直し', 'bad', 2000);
        wait = 2100;
      } else {
        const dist = Math.hypot(h.pin.x - b.x, h.pin.y - b.y);
        const lie = surfAt(h, b.x, b.y);
        if (dist < 0.9) {
          // OK パット
          g.strokes += 1;
          b.holed = true;
          b.x = h.pin.x;
          b.y = h.pin.y;
          st = 1;
          sfx.gfCup();
          sfx.gfClap(12);
          say('OK!', `おまけの1打 → ${g.strokes}打 ${scoreName(g.strokes, par)}`, 'cup', 3200);
        } else if (lie === 'green' && prevLie !== 'green') say(g.tier === 'nice' || dist < 6 ? 'ナイスオン!' : 'グリーンオン!', `のこり ${Math.round(dist)}y`, 'good');
        else if (lie === 'green') say(dist < 2 ? 'おしい!' : `のこり ${dist.toFixed(1)}y`, undefined, 'plain', 1200);
        else say(LIE_NAME[lie] + (lie === 'bunker' || lie === 'rough' ? '…' : ''), `のこり ${Math.round(dist)}y`, lie === 'fair' ? 'good' : 'plain');
      }
      if (st === 0 && g.strokes >= cap) {
        st = 2;
        say('ギブアップ…', `打数の上限(${cap}打)`, 'bad', 2600);
        sfx.gfOops();
      }
      sendRef.current({ k: 'shot', hi: s.hi, x: b.x, y: b.y, n: g.strokes, st });
      g.holedN = g.strokes;
      if (st !== 0) {
        g.phase = 'done';
        g.afterUntil = perf;
      } else {
        g.phase = 'after';
        g.afterUntil = perf + wait;
      }
    };

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const perf = performance.now();
      const rdt = Math.min(0.5, Math.max(0, (perf - lastPerf) / 1000));
      const dt = Math.min(0.1, rdt);
      lastPerf = perf;
      const t = nowRef.current();
      const s = stRef.current;

      // ホールが変わった
      if (s.hi !== g.hi) {
        g.hi = s.hi;
        const h = holeOf(s);
        g.ball = newBall(h.tee.x, h.tee.y);
        g.strokes = 0;
        g.phase = 'aim';
        g.autoClub = true;
        g.trail = [];
        prepareAim(g, h, true);
        syncGhosts(true);
        seenEv.clear();
        setMsg(null);
      }
      const hole = holeOf(s);
      const wind = s.winds[s.hi];
      const isCard = s.phase === 'card';
      if (isCard && !lastPhaseCard) sfx.fanfare();
      lastPhaseCard = isCard;
      syncGhosts(false);

      // 通知(ほかの人のカップイン)
      for (const e of s.ev) {
        if (seenEv.has(e.i)) continue;
        seenEv.add(e.i);
        if (e.id === me) continue;
        const text = e.k === 'in' ? `${nameOf(e.id)} がカップイン!(${e.n}打)` : `${nameOf(e.id)} はギブアップ`;
        const key = ++toastKey;
        setToasts((ts) => [...ts.slice(-2), { key, text }]);
        setTimeout(() => setToasts((ts) => ts.filter((x) => x.key !== key)), 3500);
        if (e.k === 'in') sfx.gfClap(8);
      }

      // ほかの人のボール(止まった場所へ弧を描いて移動)
      for (const gh of ghosts.values()) {
        if (gh.t0 === 0) continue;
        const a = Math.min(1, (perf - gh.t0) / gh.dur);
        const e = 1 - (1 - a) * (1 - a);
        gh.x = gh.fx + (gh.tx - gh.fx) * e;
        gh.y = gh.fy + (gh.ty - gh.fy) * e;
        gh.z = Math.sin(a * Math.PI) * gh.arc;
        if (a >= 1) gh.t0 = 0;
      }

      // 時間切れ
      if (!spectator && s.phase === 'play' && t >= s.endAt && (g.phase === 'aim' || g.phase === 'power' || g.phase === 'acc' || g.phase === 'after')) {
        g.phase = 'timeup';
        say('タイムアップ!', '時間切れは打数+ペナルティ', 'bad', 2500);
        sfx.whistle();
      }

      // ゲージの自動進行
      if (g.phase === 'power' && g.club !== 'putter') {
        const r = gaugeUp(perf - g.t0);
        if (r.auto) {
          g.power = 1;
          g.phase = 'acc';
          g.t1 = g.t0 + 1000 / GAUGE_SPEED;
        }
      }
      if (g.phase === 'acc') {
        const pos = gaugeBack(g.power, perf - g.t1);
        if (pos < -IMPACT_W - 0.03) doStrike(g.power, null, perf);
      }
      // 向きの微調整ボタン
      if (g.phase === 'aim' && g.rot) g.heading += g.rot * dt * (g.club === 'putter' ? 0.25 : 0.4);

      // ボールを進める
      if (g.phase === 'fly') {
        // 物理は実時間で(フレームが遅れても同じ動きになるよう細かく刻む)
        const N = Math.max(2, Math.ceil(rdt / 0.004));
        for (let i = 0; i < N && g.ball.mode !== 0; i++) step(g.ball, hole, wind, rdt / N, emit);
        if (!g.ball.putt) {
          g.trail.push({ x: g.ball.x, y: g.ball.y, z: g.ball.z });
          if (g.trail.length > 24) g.trail.shift();
        }
        if (g.ball.mode === 0 || g.ball.t > 20) {
          g.ball.mode = 0;
          settle(perf);
        }
      } else if (g.trail.length) g.trail.shift();
      if (g.phase === 'after' && perf >= g.afterUntil) {
        if (s.phase === 'play' && t >= s.endAt) g.phase = 'timeup';
        else {
          g.phase = 'aim';
          prepareAim(g, hole);
        }
      }

      // カメラ
      let tx: number;
      let ty: number;
      let tz: number;
      let th: number;
      let rate = 5;
      let watching: { x: number; y: number } | null = null;
      if (spectator) {
        const ids = s.players.filter((id) => s.balls[id]?.st === 0);
        const list = ids.length ? ids : s.players;
        const id = list[g.watch % list.length];
        const gh = ghosts.get(id);
        watching = gh ? { x: gh.x, y: gh.y } : hole.tee;
      }
      const bx = watching ? watching.x : g.ball.x;
      const by = watching ? watching.y : g.ball.y;
      if (!watching && (g.phase === 'fly' || g.phase === 'after') && !g.ball.putt) {
        th = g.shotHeading;
        const D = 16;
        tx = bx - Math.cos(th) * D;
        ty = by - Math.sin(th) * D;
        tz = 6 + g.ball.z * 0.55;
        rate = 4.5;
      } else {
        const atPin = Math.hypot(hole.pin.x - bx, hole.pin.y - by) < 0.5;
        if (watching || g.phase === 'done' || g.phase === 'timeup') {
          th = atPin ? g.cam.h + dt * 0.25 : Math.atan2(hole.pin.y - by, hole.pin.x - bx);
          if (!watching && !atPin && g.phase !== 'done') th = g.cam.h;
        } else th = g.phase === 'fly' || g.phase === 'after' ? g.shotHeading : g.heading;
        const putt = !watching && (g.club === 'putter' || atPin);
        const D = putt ? 4.5 : 11;
        tz = putt ? 2.2 : 5.5;
        tx = bx - Math.cos(th) * D;
        ty = by - Math.sin(th) * D;
        rate = g.phase === 'aim' ? 9 : 4;
      }
      const ca = 1 - Math.exp(-dt * rate);
      const cam = g.cam;
      cam.h += angDiff(th, cam.h) * Math.min(1, ca * 1.4);
      cam.x += (tx - cam.x) * ca;
      cam.y += (ty - cam.y) * ca;
      cam.z += (tz - cam.z) * ca;

      // 描画データ
      const balls: BallView[] = [];
      for (const gh of ghosts.values()) {
        const b = s.balls[gh.id];
        if (b && b.st === 1 && gh.t0 === 0) continue; // カップの中
        const p = playersRef.current.find((q) => q.id === gh.id);
        const close = !spectator && Math.hypot(gh.x - g.ball.x, gh.y - g.ball.y) < 4;
        balls.push({ x: gh.x, y: gh.y, z: gh.z, color: colorOf(gh.id), me: false, name: nameOf(gh.id), img: p ? faces.get(gh.id) : null, n: b?.n, hideName: close });
      }
      const showMine = !spectator && !(g.ball.holed && g.ball.mode === 0);
      if (showMine) balls.push({ x: g.ball.x, y: g.ball.y, z: g.ball.z, color: colorOf(me), me: true });
      let aim: { x: number; y: number }[] | null = null;
      let ring: Frame['ring'] = null;
      let miniAim: { x: number; y: number }[] | null = null;
      if (!spectator && (g.phase === 'aim' || g.phase === 'power' || g.phase === 'acc')) {
        const R = g.club === 'putter' ? Math.min(distToPin() + 1, reach()) : reach();
        const stepL = g.club === 'putter' ? 0.5 : Math.max(2, R / 40);
        aim = [];
        for (let d = g.club === 'putter' ? 0.6 : 3; d <= R; d += stepL) aim.push({ x: g.ball.x + Math.cos(g.heading) * d, y: g.ball.y + Math.sin(g.heading) * d });
        const end = { x: g.ball.x + Math.cos(g.heading) * R, y: g.ball.y + Math.sin(g.heading) * R };
        if (g.club !== 'putter') ring = { x: end.x, y: end.y, r: Math.max(3, R * 0.06) };
        miniAim = [{ x: g.ball.x, y: g.ball.y }, end];
      }
      const dots = balls.filter((b) => !b.me).map((b) => ({ x: b.x, y: b.y, color: b.color, me: false }));
      if (showMine) dots.push({ x: g.ball.x, y: g.ball.y, color: colorOf(me), me: true });
      const onGreen = surfAt(hole, bx, by) === 'green' || nearGreen(hole, bx, by);
      const fr: Frame = {
        t: perf / 1000,
        hole: s.holes[s.hi],
        cam: { ...cam },
        balls,
        trail: g.trail,
        aim,
        ring,
        slope: onGreen && Math.hypot(hole.pin.x - bx, hole.pin.y - by) < 40,
        mini: { dots, aim: miniAim, ring: ring ? { x: ring.x, y: ring.y } : null },
      };
      renderer.frame(fr);
      setFrame((x) => (x + 1) % 1e9);
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key;
      if (k === 'ArrowLeft') g.rot = down ? -1 : 0;
      else if (k === 'ArrowRight') g.rot = down ? 1 : 0;
      else if (k === ' ' || k === 'Enter') {
        if (!down) return;
        if (g.phase === 'aim') startSwing();
        else gaugeTap();
      } else return;
      e.preventDefault();
    };
    const kd = (e: KeyboardEvent) => onKey(e, true);
    const ku = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
    // 開始時に一度だけ作る(状態は ref で読む)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- 入力 ---------- */
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    if (spectator) {
      g.watch++;
      return;
    }
    if (g.phase === 'power' || g.phase === 'acc') {
      gaugeTap();
      return;
    }
    if (g.phase === 'aim') {
      drag.current = { id: e.pointerId, x: e.clientX };
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        /* 無視 */
      }
    }
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || g.phase !== 'aim') return;
    const dx = e.clientX - d.x;
    d.x = e.clientX;
    g.heading += dx * (g.club === 'putter' ? 0.0025 : 0.004);
  };
  const up = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const stop = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  /* ---------- 表示 ---------- */
  const s = state;
  const t = now();
  const perf = performance.now();
  const hole = holeOf(s);
  const wind = s.winds[s.hi];
  const cap = capOf(hole);
  const started = t >= s.startAt;
  const left = Math.max(0, Math.ceil((started ? s.endAt - t : s.endAt - s.startAt) / 1000));
  const dist = Math.hypot(hole.pin.x - g.ball.x, hole.pin.y - g.ball.y);
  const club = CLUBS[g.club];
  const isPutt = g.club === 'putter';
  const windRot = wind.d - g.cam.h;
  const rend = rendRef.current;
  const meInfo = players.find((p) => p.id === me);

  // ゲージ
  let gpos = 0;
  if (g.phase === 'power') gpos = isPutt ? puttGauge(perf - g.t0) : gaugeUp(perf - g.t0).pos;
  else if (g.phase === 'acc') gpos = gaugeBack(g.power, perf - g.t1);
  const span = 1 + IMPACT_W;
  const pct = (u: number) => (isPutt ? u * 100 : ((u + IMPACT_W) / span) * 100);
  const R = reach();
  const pinPow = Math.max(0, Math.min(1, dist / R));

  // キャラ(打つ場所に立つ)
  let golfer: { x: number; y: number; s: number } | null = null;
  const showGolfer = !spectator && (g.phase === 'aim' || g.phase === 'power' || g.phase === 'acc' || (g.phase === 'fly' && perf - g.swingAt < 1000));
  if (showGolfer && rend) {
    const p = rend.proj(g.ox, g.oy);
    if (p) golfer = { x: p.x, y: p.y, s: Math.max(0.6, Math.min(1, (3.6 * p.u) / 150)) };
  }
  let clubRot = 0;
  if (g.phase === 'power') clubRot = (isPutt ? 40 : 160) * gpos;
  else if (g.phase === 'acc') clubRot = 160 * Math.max(0, gpos);
  else if (g.phase === 'fly') clubRot = -Math.min(1, (perf - g.swingAt) / 220) * (isPutt ? 30 : 140);

  const msgOn = msg && perf < msg.until && s.phase !== 'card';
  const myBall = s.balls[me];
  const watchingId = spectator ? (() => {
    const ids = s.players.filter((id) => s.balls[id]?.st === 0);
    const list = ids.length ? ids : s.players;
    return list[g.watch % list.length];
  })() : null;

  return (
    <div className="game gf" ref={wrapRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>
      <canvas ref={canvasRef} />
      <div className="gf-av" ref={avRef} aria-hidden>
        {players.map((p) => (
          <div key={p.id} data-k={p.id}>
            <Avatar animal={p.animal} size={64} />
          </div>
        ))}
      </div>

      {golfer && meInfo && (
        <div className="gf-golfer" style={{ transform: `translate(${golfer.x - 104 * golfer.s}px, ${golfer.y - 146 * golfer.s}px) scale(${golfer.s})` }}>
          <svg viewBox="0 0 120 150" width="120" height="150">
            <ellipse cx="54" cy="146" rx="26" ry="5" fill="rgba(0,0,0,0.22)" />
            <path d="M44 106 L38 143 M58 106 L64 143" stroke="#3b4a6b" strokeWidth="11" strokeLinecap="round" />
            <ellipse cx="37" cy="144" rx="7" ry="4" fill="#fff" />
            <ellipse cx="66" cy="144" rx="7" ry="4" fill="#fff" />
            <path d="M32 78 Q50 66 68 78 L66 110 Q50 116 34 110 Z" fill={animalInfo(meInfo.animal).color} stroke="#3a2a20" strokeWidth="2.5" />
            <path d="M44 72 L50 82 L56 72" fill="#fff" stroke="#3a2a20" strokeWidth="2" />
            <g transform={`rotate(${clubRot} 50 80)`}>
              <path d="M40 80 Q52 96 64 100 M60 80 Q64 92 64 100" stroke="#3a2a20" strokeWidth="7" strokeLinecap="round" fill="none" />
              <path d="M40 80 Q52 96 64 100 M60 80 Q64 92 64 100" stroke="#ffe0bd" strokeWidth="4.5" strokeLinecap="round" fill="none" />
              <line x1="64" y1="100" x2={isPutt ? 92 : 100} y2={isPutt ? 142 : 140} stroke="#c9ced6" strokeWidth="3" strokeLinecap="round" />
              <circle cx="64" cy="100" r="5" fill="#fff" stroke="#3a2a20" strokeWidth="2" />
              {isPutt ? <rect x="86" y="139" width="16" height="6" rx="2" fill="#555" /> : <path d="M95 137 L108 140 L106 147 L94 145 Z" fill="#6b6f78" stroke="#3a2a20" strokeWidth="1.5" />}
            </g>
          </svg>
          <div className="gf-golfer-face">
            <Avatar animal={meInfo.animal} size={58} mood={g.phase === 'fly' && (g.tier === 'nice' || g.tier === 'good') ? 'happy' : g.phase === 'fly' && g.tier && g.tier !== 'nice' && g.tier !== 'good' ? 'sad' : 'normal'} />
          </div>
        </div>
      )}

      {/* 上のHUD */}
      <div className="gf-hud">
        <div className="gf-hole">
          <b>HOLE {s.hi + 1}</b>
          <small>/{s.holes.length}</small>
          <span className="par">PAR {hole.par}</span>
        </div>
        <div className={`gf-time ${left <= 10 && started ? 'warn' : ''}`}>⏱ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
        <div className="gf-wind">
          <span className="arrow" style={{ transform: `rotate(${windRot}rad)` }}>
            ⬆
          </span>
          <span>
            風 <b>{wind.s.toFixed(1)}</b>m
          </span>
        </div>
      </div>
      {!spectator && (
        <div className="gf-sub">
          <span className="strokes">
            {g.phase === 'done' ? `${myBall?.st === 1 ? 'カップイン' : '終了'} ${g.strokes}打` : `${g.strokes + 1}打目`}
          </span>
          <span>
            {SL} {g.phase === 'done' ? '-' : `${dist < 10 ? dist.toFixed(1) : Math.round(dist)}y`}
          </span>
          {g.phase !== 'done' && <span className="lie">{LIE_NAME[g.lie]}</span>}
        </div>
      )}
      {spectator && watchingId && (
        <div className="gf-sub">
          <span>👀 {players.find((p) => p.id === watchingId)?.name ?? '???'} を観戦中(タップで切りかえ)</span>
        </div>
      )}

      {/* カウントダウン */}
      {!started && (
        <div className="gf-intro">
          <div className="gf-intro-card">
            <b>
              HOLE {s.hi + 1} ・ PAR {hole.par}
            </b>
            <span>{hole.name}</span>
            <small>
              ピンまで {Math.round(Math.hypot(hole.pin.x - hole.tee.x, hole.pin.y - hole.tee.y))}y / 上限 {cap}打
            </small>
          </div>
        </div>
      )}
      <Countdown startAt={s.startAt} now={t} />

      {/* メッセージ */}
      {msgOn && msg && (
        <div key={msg.key} className={`gf-msg ${msg.cls ?? ''}`}>
          <b>{msg.text}</b>
          {msg.sub && <small>{msg.sub}</small>}
        </div>
      )}
      <div className="gf-toasts">
        {toasts.map((x) => (
          <div key={x.key} className="gf-toast">
            {x.text}
          </div>
        ))}
      </div>

      {/* 下の操作パネル */}
      {!spectator && s.phase === 'play' && (
        <div className="gf-panel" onPointerDown={g.phase === 'power' || g.phase === 'acc' ? undefined : stop}>
          {g.phase === 'aim' && (
            <>
              <div className="gf-aimhint">← 画面を左右にドラッグして向きを決めよう →</div>
              <div className="gf-row">
                <button className={`gf-club ${isPutt ? 'putter' : ''}`} onPointerDown={(e) => { stop(e); cycleClub(); }} disabled={g.lie === 'green'}>
                  <b>{club.short}</b>
                  <span>{club.name}</span>
                  <small>{isPutt ? `最大 ${Math.round(R)}y` : `${Math.round(R)}y`}{g.autoClub ? ' (自動)' : ''}</small>
                </button>
                <button className="gf-rot" onPointerDown={(e) => { stop(e); g.rot = -1; }} onPointerUp={() => (g.rot = 0)} onPointerLeave={() => (g.rot = 0)} onPointerCancel={() => (g.rot = 0)}>
                  ◀
                </button>
                <button className="gf-rot" onPointerDown={(e) => { stop(e); g.rot = 1; }} onPointerUp={() => (g.rot = 0)} onPointerLeave={() => (g.rot = 0)} onPointerCancel={() => (g.rot = 0)}>
                  ▶
                </button>
                <button className="gf-shot" disabled={!started} onPointerDown={(e) => { stop(e); startSwing(); }}>
                  {isPutt ? 'パット!' : 'ショット!'}
                </button>
              </div>
            </>
          )}
          {(g.phase === 'power' || g.phase === 'acc') && (
            <div className={`gf-gauge-box ${isPutt ? 'putt' : ''}`}>
              <div className="gf-gauge-title">
                {isPutt ? 'タップで強さを決める!' : g.phase === 'power' ? '① タップで強さを決める!' : '② 赤い線でタップ!(正確さ)'}
              </div>
              <div className="gf-gauge">
                {!isPutt && (
                  <>
                    <i className="imp" style={{ left: 0, width: `${pct(0)}%` }} />
                    <i className="good" style={{ left: `${pct(SWEET - 0.035)}%`, width: `${(0.07 / span) * 100}%` }} />
                    <i className="sweet" style={{ left: `${pct(SWEET)}%` }} />
                  </>
                )}
                <i className="fill" style={{ left: `${pct(0)}%`, width: `${Math.max(0, pct(g.phase === 'acc' ? g.power : Math.max(0, gpos)) - pct(0))}%` }} />
                <i className="pin" style={{ left: `${pct(pinPow)}%` }} title="ピンまで" />
                {g.phase === 'acc' && <i className="lock" style={{ left: `${pct(g.power)}%` }} />}
                <b className="mark" style={{ left: `${pct(gpos)}%` }} />
              </div>
              <div className="gf-gauge-labels">
                {!isPutt && <span style={{ left: `${pct(SWEET)}%` }}>インパクト</span>}
                {pinPow < 0.86 && <span style={{ left: `${pct(pinPow)}%` }}>{SL}{dist < 10 ? dist.toFixed(1) : Math.round(dist)}y</span>}
                <span style={{ left: '100%' }}>{Math.round(R)}y</span>
              </div>
            </div>
          )}
          {(g.phase === 'fly' || g.phase === 'after') && <div className="gf-wait">{g.phase === 'fly' ? 'ボールの行方は…' : '次のショットの準備中…'}</div>}
          {g.phase === 'done' && (
            <div className="gf-wait">
              {myBall?.st === 2 ? 'ギブアップ' : 'カップイン!'} ほかの人を待っています… <small>({g.strokes}打)</small>
            </div>
          )}
          {g.phase === 'timeup' && <div className="gf-wait">タイムアップ! 結果を待っています…</div>}
        </div>
      )}

      {s.phase === 'card' && <ScoreCard s={s} players={players} me={me} />}
    </div>
  );
}

/** スコア表 */
function ScoreCard({ s, players, me }: { s: S; players: PlayerInfo[]; me: string }) {
  const order = [...s.players].sort((a, b) => totalOf(s, a) - totalOf(s, b));
  const last = s.hi >= s.holes.length - 1;
  const parTotal = s.holes.slice(0, s.hi + 1).reduce((a, h) => a + HOLES[h].par, 0);
  return (
    <div className="gf-card-wrap">
      <div className="gf-card">
        <h3>{last ? '🏁 最終スコア' : `HOLE ${s.hi + 1} おわり!`}</h3>
        <table>
          <thead>
            <tr>
              <th />
              {s.holes.map((h, i) => (
                <th key={i}>
                  {i + 1}
                  <small>P{HOLES[h].par}</small>
                </th>
              ))}
              <th>計</th>
            </tr>
          </thead>
          <tbody>
            {order.map((id) => {
              const p = players.find((q) => q.id === id);
              const tot = totalOf(s, id);
              const diff = tot - parTotal;
              return (
                <tr key={id} className={id === me ? 'me' : ''}>
                  <td className="name">
                    {p && <Avatar animal={p.animal} size={26} />}
                    <span>{p?.name ?? '???'}</span>
                  </td>
                  {s.holes.map((h, i) => {
                    const n = s.scores[id]?.[i];
                    const d = n == null ? null : n - HOLES[h].par;
                    const st = i === s.hi ? s.balls[id]?.st : 1;
                    return (
                      <td key={i} className={d == null ? 'none' : d < 0 ? 'under' : d === 0 ? 'even' : 'over'}>
                        {n ?? '-'}
                        {i === s.hi && st === 3 && <sup>⏱</sup>}
                        {i === s.hi && st === 2 && <sup>×</sup>}
                      </td>
                    );
                  })}
                  <td className="tot">
                    {tot}
                    <small>{diff === 0 ? '±0' : diff > 0 ? `+${diff}` : diff}</small>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p>{last ? 'まもなく結果発表!' : '次のホールへ…'}</p>
      </div>
    </div>
  );
}

export const golf: GameDef<S, A> = {
  id: 'golf',
  title: 'どうぶつゴルフ',
  emoji: '⛳',
  howTo: [
    'みんな同じホールを同時にまわるよ。打数が少ない人の勝ち!',
    '画面を左右にドラッグして向きを決めて「ショット!」',
    'ゲージ: 1回目のタップで強さ、戻ってくる印を赤い線(インパクト)でもう1回タップ。ずれるとスライス・フック!',
    'グリーンではパター。白い矢印は傾斜(ボールが流れる向き)。タップ1回で強さを決めよう',
    '池・OBは1打罰で手前から。風にも注意!時間切れは打数+ペナルティ',
  ],
  format: 'ffa',
  minPlayers: 2,
  maxPlayers: 4,
  init: (players, mode, now) => init(players, mode, now),
  action,
  tick,
  ranking,
  cpu: golfCpu,
  View,
};
