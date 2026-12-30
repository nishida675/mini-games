import { useEffect, useRef, useState } from 'react';
import { animalInfo } from '../../lib/animals';
import { sfx, vibrate } from '../../lib/sfx';
import { Avatar, type Mood } from '../../ui/Avatar';
import type { PlayerInfo } from '../../types';
import type { GameDef, GameViewProps } from '../types';
import { type A, type S, THROW_MS, action, deadline, init, ranking, tick } from './logic';
import { Renderer, CAM_D, type Frame, type KartView } from './render';
import { ITEM_NAME, type ItemId, Kart, MAXV, type SimEvent } from './sim';
import { BOXES, CARROTS, gridPos } from './track';
import { raceCpu } from './cpu';
import './race.css';

/**
 * どうぶつカートGP「こもれびサーキット」
 * 自分のカートの真後ろから見る擬似3Dのカートレース(全員戦・2〜4人)。
 * 物理は各端末で計算し、位置をホストに 0.15 秒ごとに送る。ほかの人のカートは受け取った値を補間して描く。
 */

const MOODS: Mood[] = ['normal', 'happy', 'sad'];
const SEND_MS = 150;

interface Ghost {
  id: string;
  x: number;
  y: number;
  h: number;
  v: number;
  p: number;
  f: number;
  rx: number;
  ry: number;
  rh: number;
  rv: number;
  rp: number;
  rt: number;
  key: string;
  lean: number;
}

interface UiState {
  item: ItemId | null;
  count: number;
  rolling: ItemId | null;
}

const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const avRef = useRef<HTMLDivElement>(null);
  const stRef = useRef(state);
  stRef.current = state;
  const sendRef = useRef(send);
  sendRef.current = send;
  const nowRef = useRef(now);
  nowRef.current = now;
  const playersRef = useRef<PlayerInfo[]>(players);
  playersRef.current = players;

  const [ui, setUi] = useState<UiState>({ item: null, count: 0, rolling: null });
  const [tilt, setTilt] = useState(false);
  const itemFn = useRef<() => void>(() => {});
  const ctl = useRef({ ptrs: new Map<number, number>(), keyL: false, keyR: false, tilt: false, tiltV: 0, item: false, cycle: 0 });

  // メインループ
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const renderer = new Renderer(canvas);
    const ro = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) renderer.resize(r.width, r.height);
    });
    ro.observe(wrap);
    const r0 = wrap.getBoundingClientRect();
    renderer.resize(Math.max(1, r0.width), Math.max(1, r0.height));

    // 顔の画像(Avatar の SVG を画像にする)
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
    const face = (id: string, mood: Mood) => faces.get(`${id}|${mood}`) ?? null;
    const colorOf = (id: string) => {
      const p = playersRef.current.find((q) => q.id === id);
      return p ? animalInfo(p.animal).color : '#888';
    };
    const nameOf = (id: string) => playersRef.current.find((q) => q.id === id)?.name ?? '???';

    const s0 = stRef.current;
    const kart = spectator ? null : new Kart(Math.max(0, s0.players.indexOf(me)), s0.laps);
    let myFinT: number | null = null;
    const ghosts = new Map<string, Ghost>();
    s0.players.forEach((id, i) => {
      if (id === me && kart) return;
      const g = gridPos(i);
      ghosts.set(id, { id, x: g.x, y: g.y, h: g.h, v: 0, p: g.s, f: 0, rx: g.x, ry: g.y, rh: g.h, rv: 0, rp: g.s, rt: 0, key: '', lean: 0 });
    });

    let camH = kart ? kart.h : gridPos(0).h;
    let camX = 0;
    let camY = 0;
    let lastPerf = performance.now();
    let lastSend = 0;
    let lastRoll = 0;
    let lastCount = -1;
    let engine: ReturnType<typeof sfx.rcEngine> = null;
    let msg: { text: string; sub: string | null; until: number } | null = null;
    let lastUi: UiState = { item: null, count: 0, rolling: null };
    const hitsDone = new Set<number>();
    const say = (text: string, ms = 1400, sub: string | null = null) => {
      msg = { text, sub, until: performance.now() + ms };
    };
    let myRank = 1;

    const emit = (e: SimEvent) => {
      switch (e) {
        case 'boost':
          sfx.rcBoost();
          break;
        case 'carrot':
          sfx.rcCarrot();
          vibrate(25);
          break;
        case 'slip':
          sfx.rcSlip();
          vibrate([60, 40, 60]);
          break;
        case 'box':
          sfx.rcBox();
          break;
        case 'item':
          sfx.rcItem();
          break;
        case 'hit':
          sfx.rcHit();
          vibrate(200);
          say('どんぐりが当たった!');
          break;
        case 'splat':
          sfx.rcSplat();
          vibrate(120);
          say('ねばねば〜!');
          break;
        case 'shield':
          sfx.rcShield();
          break;
        case 'pop':
          sfx.rcPop();
          say('バリアでふせいだ!');
          break;
        case 'bump':
          sfx.rcBump();
          break;
        case 'wall':
          sfx.rcBump();
          vibrate(30);
          break;
        case 'lap':
          sfx.rcLap(false);
          say(`LAP ${kart?.lap ?? ''}`);
          break;
        case 'final':
          sfx.rcLap(true);
          say('ファイナルラップ!', 1800);
          break;
        case 'goal': {
          const t = nowRef.current();
          myFinT = t;
          sfx.rcGoal();
          vibrate([80, 60, 160]);
          sendRef.current({ k: 'fin', t });
          break;
        }
        case 'drift1':
          sfx.rcCharge(1);
          break;
        case 'drift2':
          sfx.rcCharge(2);
          break;
        case 'throw':
          sfx.rcThrow();
          break;
        case 'trap':
          sfx.rcDrop();
          break;
        case 'roll':
          break;
      }
    };

    const useItem = () => {
      if (!kart) return;
      const t = nowRef.current();
      const s = stRef.current;
      if (t < s.startAt || t >= deadline(s) || kart.finished) return;
      const r = kart.useItem(t, emit);
      if (r === 'throw') sendRef.current({ k: 'throw' });
      else if (r) sendRef.current({ k: 'trap', x: r.x, y: r.y });
    };
    itemFn.current = useItem;

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const perf = performance.now();
      const dt = Math.min(0.05, (perf - lastPerf) / 1000);
      lastPerf = perf;
      const t = nowRef.current();
      const s = stRef.current;
      const started = t >= s.startAt;
      const dl = deadline(s);
      const timeUp = t >= dl || s.done;
      const c = ctl.current;

      // ほかの人のカート(受け取った値から少し先を予測してなめらかに追う)
      const a = 1 - Math.exp(-dt * 12);
      for (const g of ghosts.values()) {
        const car = s.cars[g.id];
        if (car) {
          const key = `${car.x},${car.y},${car.p},${car.f}`;
          if (key !== g.key) {
            g.key = key;
            g.rx = car.x;
            g.ry = car.y;
            g.rh = car.h;
            g.rv = car.v;
            g.rp = car.p;
            g.f = car.f;
            g.rt = perf;
          }
        }
        const age = g.rt ? Math.min(0.3, (perf - g.rt) / 1000) : 0;
        const tx = g.rx + Math.cos(g.rh) * g.rv * age;
        const ty = g.ry + Math.sin(g.rh) * g.rv * age;
        if (Math.hypot(tx - g.x, ty - g.y) > 90) {
          g.x = tx;
          g.y = ty;
        } else {
          g.x += (tx - g.x) * a;
          g.y += (ty - g.y) * a;
        }
        const dh = angDiff(g.rh, g.h) * a;
        g.h += dh;
        g.lean += (Math.max(-1, Math.min(1, (dh / Math.max(dt, 0.001)) / 1.6)) - g.lean) * a;
        g.v = g.rv;
        g.p = g.rp + g.rv * age;
      }

      // 自分のカート
      if (kart) {
        if (timeUp && !kart.finished) kart.frozen = true;
        let input = 0;
        if (c.tilt) input = c.tiltV;
        else {
          let l = c.keyL;
          let r = c.keyR;
          for (const side of c.ptrs.values()) {
            if (side < 0) l = true;
            else r = true;
          }
          input = (r ? 1 : 0) - (l ? 1 : 0);
        }
        if (started) {
          const rivals = [...ghosts.values()];
          kart.step(dt, input, t, kart.finished, rivals, emit);
          for (const b of kart.bumps) {
            sendRef.current({ k: 'bump', to: b.id, hard: b.hard });
            say(b.hard ? `${nameOf(b.id)} をはじきとばした!` : `${nameOf(b.id)} にドーン!`, 1000);
          }
          if (!kart.finished && !timeUp) {
            const n = s.players.length;
            kart.checkBoxes(t, myRank, n, emit);
            if (kart.rollItem && perf - lastRoll > 90) {
              lastRoll = perf;
              sfx.rcRoll();
            }
            // はちみつ
            for (const tr of s.traps) {
              if (kart.done.has(tr.i)) continue;
              if (tr.by === me && t - tr.at < 1500) continue;
              if (Math.hypot(tr.x - kart.x, tr.y - kart.y) < 11) {
                kart.done.add(tr.i);
                kart.takeHit(t, 'honey', emit);
                sendRef.current({ k: 'trapHit', i: tr.i });
              }
            }
          }
          // どんぐり
          for (const h of s.hits) {
            if (hitsDone.has(h.i) || t < h.at) continue;
            hitsDone.add(h.i);
            if (h.k) {
              // 体当たりでスリップ
              if (h.to === me && !kart.finished && !timeUp && kart.takeHit(t, h.k === 2 ? 'bumpHard' : 'bump', emit)) say('スリップ!', 1300, `${nameOf(h.fr)} にぶつけられた`);
            } else if (h.to === me && !kart.finished && !timeUp) kart.takeHit(t, 'acorn', emit);
            else if (h.fr === me && h.to) say(`${nameOf(h.to)} にどんぐり!`, 1100);
          }
          // エンジン音
          if (!engine && !kart.finished && !timeUp) engine = sfx.rcEngine();
          if (engine) {
            if (kart.finished || timeUp) {
              engine.stop();
              engine = null;
            } else engine.set(kart.v / MAXV);
          }
        }
        // 位置を送る
        if (!s.done && perf - lastSend > (started ? SEND_MS : 600)) {
          lastSend = perf;
          sendRef.current({ k: 'pos', x: kart.x, y: kart.y, h: kart.h, v: kart.v, p: kart.progress, f: kart.flags(t) });
        }
        // アイテム表示
        const nu: UiState = { item: kart.item, count: kart.count, rolling: kart.rollItem ? lastUi.rolling : null };
        if (kart.rollItem && (!lastUi.rolling || perf - lastRoll < 20)) {
          const ids = Object.keys(ITEM_NAME) as ItemId[];
          nu.rolling = ids[Math.floor(Math.random() * ids.length)];
        }
        if (nu.item !== lastUi.item || nu.count !== lastUi.count || nu.rolling !== lastUi.rolling) {
          lastUi = nu;
          setUi(nu);
        }
      }

      // 順位
      const entries: { id: string; fin: number | null; p: number }[] = s.players.map((id) => {
        if (kart && id === me) return { id, fin: myFinT !== null ? myFinT - s.startAt : (s.fin[id] ?? null), p: kart.progress };
        const g = ghosts.get(id);
        return { id, fin: s.fin[id] ?? null, p: g ? g.p : -999 };
      });
      entries.sort((x, y) => {
        if (x.fin !== null && y.fin !== null) return x.fin - y.fin;
        if (x.fin !== null) return -1;
        if (y.fin !== null) return 1;
        return y.p - x.p;
      });
      if (kart) myRank = entries.findIndex((e) => e.id === me) + 1;

      // カメラ
      let target: { x: number; y: number; h: number };
      let watching: string | null = null;
      if (kart) target = kart;
      else {
        const id = entries[c.cycle % entries.length]?.id ?? s.players[0];
        const g = ghosts.get(id);
        target = g ?? { x: 0, y: 0, h: 0 };
        watching = nameOf(id);
      }
      const ca = 1 - Math.exp(-dt * 7);
      camH += angDiff(target.h, camH) * ca;
      camX = target.x - Math.cos(camH) * CAM_D;
      camY = target.y - Math.sin(camH) * CAM_D;

      // 描画データ
      const karts: KartView[] = [];
      for (const g of ghosts.values()) {
        const spin = g.f & 4 ? t * 0.012 : 0;
        karts.push({
          x: g.x,
          y: g.y,
          color: colorOf(g.id),
          img: face(g.id, g.f & 4 ? 'sad' : g.f & 2 ? 'happy' : 'normal'),
          lean: g.lean,
          spin,
          boost: !!(g.f & 2),
          shield: !!(g.f & 1),
          sparks: 0,
          offroad: false,
          v: g.v,
          me: false,
          name: nameOf(g.id),
        });
      }
      if (kart) {
        const spinning = t < kart.spinUntil;
        const boosting = t < kart.boostUntil;
        karts.push({
          x: kart.x,
          y: kart.y,
          color: colorOf(me),
          img: face(me, spinning || t < kart.slowUntil ? 'sad' : boosting || kart.finished ? 'happy' : 'normal'),
          lean: kart.steer,
          spin: spinning ? ((kart.spinUntil - t) / 1100) * Math.PI * 4 : 0,
          boost: boosting,
          shield: t < kart.shieldUntil,
          sparks: kart.drift >= 1.5 ? 2 : kart.drift >= 0.7 ? 1 : 0,
          offroad: kart.offroad,
          v: kart.v,
          me: true,
          name: nameOf(me),
        });
      }
      const pos = (id: string) => (kart && id === me ? kart : ghosts.get(id));
      const acorns: Frame['acorns'] = [];
      for (const h of s.hits) {
        if (h.k) continue;
        const k = 1 - (h.at - t) / THROW_MS;
        if (k < 0 || k > 1) continue;
        const from = pos(h.fr);
        if (!from) continue;
        const to = h.to ? pos(h.to) : null;
        const ex = to ? to.x : from.x + Math.cos(from.h) * 200;
        const ey = to ? to.y : from.y + Math.sin(from.h) * 200;
        acorns.push({ x: from.x + (ex - from.x) * k, y: from.y + (ey - from.y) * k, hgt: 6 + Math.sin(k * Math.PI) * 16 });
      }
      const boxes = kart ? BOXES.filter((b) => (kart.boxHidden[b.n] ?? 0) <= t) : BOXES;
      const carrots = kart ? CARROTS.filter((b) => (kart.boxHidden[b.n] ?? 0) <= t) : CARROTS;

      // メッセージ
      let text: string | null = null;
      let sub: string | null = null;
      if (msg && perf < msg.until) {
        text = msg.text;
        sub = msg.sub;
      }
      if (kart?.finished) {
        text = 'ゴール!!';
        sub = `${myRank}位`;
      } else if (timeUp) {
        text = 'タイムアップ!';
        sub = null;
      }
      const left = started ? dl - t : dl - s.startAt;
      const count = !started ? Math.min(3, Math.ceil((s.startAt - t) / 1000)) : 0;
      if (count !== lastCount) {
        if (count > 0) sfx.count();
        else if (lastCount > 0) sfx.go();
        lastCount = count;
      }
      const lap = kart ? kart.lap : 1;
      const fr: Frame = {
        t: perf / 1000,
        cam: { x: camX, y: camY, h: camH },
        karts,
        boxes,
        carrots,
        traps: s.traps,
        acorns,
        speedFx: kart && t < kart.boostUntil ? 1 : 0,
        hud: {
          rank: kart ? myRank : 0,
          n: s.players.length,
          lap,
          laps: s.laps,
          left: Math.max(0, left),
          count,
          go: started && t - s.startAt < 900,
          msg: text,
          sub,
          steerL: c.keyL || [...c.ptrs.values()].some((v) => v < 0) || (c.tilt && c.tiltV < -0.15),
          steerR: c.keyR || [...c.ptrs.values()].some((v) => v > 0) || (c.tilt && c.tiltV > 0.15),
          watching,
          dots: karts.map((k) => ({ x: k.x, y: k.y, color: k.color, me: k.me })),
        },
      };
      renderer.frame(fr);
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'a') ctl.current.keyL = down;
      else if (k === 'ArrowRight' || k === 'd') ctl.current.keyR = down;
      else if ((k === ' ' || k === 'ArrowUp') && down) useItem();
      else return;
      e.preventDefault();
    };
    const kd = (e: KeyboardEvent) => onKey(e, true);
    const ku = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      engine?.stop();
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
    // 開始時に一度だけ作る(状態は ref で読む)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // かたむけ操作
  useEffect(() => {
    if (!tilt) return;
    const on = (e: DeviceOrientationEvent) => {
      const g = e.gamma ?? 0;
      ctl.current.tiltV = Math.max(-1, Math.min(1, g / 20));
    };
    window.addEventListener('deviceorientation', on);
    ctl.current.tilt = true;
    return () => {
      window.removeEventListener('deviceorientation', on);
      ctl.current.tilt = false;
      ctl.current.tiltV = 0;
    };
  }, [tilt]);

  const toggleTilt = async (e: React.PointerEvent) => {
    e.stopPropagation();
    if (tilt) {
      setTilt(false);
      return;
    }
    const DOE = (window as any).DeviceOrientationEvent;
    try {
      if (DOE && typeof DOE.requestPermission === 'function') {
        const r = await DOE.requestPermission();
        if (r !== 'granted') return;
      }
      setTilt(true);
    } catch {
      /* 使えない端末 */
    }
  };

  const side = (e: React.PointerEvent) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return e.clientX - r.left < r.width / 2 ? -1 : 1;
  };
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    if (spectator) {
      ctl.current.cycle++;
      return;
    }
    ctl.current.ptrs.set(e.pointerId, side(e));
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* 無視 */
    }
  };
  const move = (e: React.PointerEvent) => {
    if (ctl.current.ptrs.has(e.pointerId)) ctl.current.ptrs.set(e.pointerId, side(e));
  };
  const up = (e: React.PointerEvent) => {
    ctl.current.ptrs.delete(e.pointerId);
  };

  const shown = ui.rolling ?? ui.item;
  return (
    <div className="game rc" ref={wrapRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>
      <canvas ref={canvasRef} />
      <div className="rc-av" ref={avRef} aria-hidden>
        {players.flatMap((p) =>
          MOODS.map((m) => (
            <div key={`${p.id}|${m}`} data-k={`${p.id}|${m}`}>
              <Avatar animal={p.animal} mood={m} size={96} />
            </div>
          )),
        )}
      </div>
      {!spectator && (
        <>
          <button
            className={`rc-item ${shown ? '' : 'empty'} ${ui.rolling ? 'rolling' : ''}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              itemFn.current();
            }}
            aria-label="アイテムを使う"
          >
            {shown ? <ItemIcon id={shown} /> : <span className="rc-item-q">アイテム</span>}
            {ui.item && ui.count > 1 && !ui.rolling && <span className="cnt">×{ui.count}</span>}
          </button>
          {ui.item && !ui.rolling && <div className="rc-item-name">{ITEM_NAME[ui.item]}</div>}
          <button className={`rc-tilt ${tilt ? 'on' : ''}`} onPointerDown={toggleTilt}>
            📱 かたむけ{tilt ? 'ON' : 'OFF'}
          </button>
        </>
      )}
    </div>
  );
}

/** アイテムの絵(すべてオリジナル) */
function ItemIcon({ id }: { id: ItemId }) {
  const carrot = (dx = 0, dy = 0, s = 1) => (
    <g transform={`translate(${dx} ${dy}) scale(${s})`}>
      <path d="M30 18 Q50 22 48 30 L22 74 Q18 78 16 72 Z" fill="#ff8a1f" stroke="#c45a00" strokeWidth="2" />
      <path d="M26 40 L34 42 M22 54 L29 56" stroke="#c45a00" strokeWidth="2" strokeLinecap="round" />
      <path d="M40 22 Q44 6 52 4 Q48 14 46 22 M42 22 Q56 12 62 16 Q52 20 46 26" fill="#4caf50" stroke="#2e7d32" strokeWidth="2" />
      <path d="M16 76 Q8 88 14 96 Q18 86 22 80 Q24 90 30 92 Q26 82 22 74 Z" fill="#ffd23f" />
    </g>
  );
  return (
    <svg viewBox="0 0 100 100" width="64" height="64">
      {id === 'carrot' && carrot(14, 0)}
      {id === 'carrot3' && (
        <>
          {carrot(-2, 10, 0.8)}
          {carrot(42, 10, 0.8)}
          {carrot(20, 0, 0.85)}
        </>
      )}
      {id === 'acorn' && (
        <g>
          <ellipse cx="50" cy="60" rx="24" ry="30" fill="#c27b34" stroke="#7a4a1c" strokeWidth="3" />
          <path d="M22 46 Q50 14 78 46 Q50 54 22 46 Z" fill="#6b4423" stroke="#4a2e16" strokeWidth="3" />
          <path d="M30 40 L70 40 M34 33 L66 33" stroke="#8a5a33" strokeWidth="2" />
          <rect x="47" y="14" width="6" height="12" rx="2" fill="#4a2e16" />
          <ellipse cx="40" cy="62" rx="5" ry="9" fill="#e0a060" opacity="0.7" />
          <path d="M70 70 L86 64 M72 80 L88 78" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {id === 'honey' && (
        <g>
          <path d="M26 34 Q24 86 50 88 Q76 86 74 34 Z" fill="#f5a623" stroke="#a8650a" strokeWidth="3" />
          <rect x="24" y="24" width="52" height="12" rx="5" fill="#8a5a33" />
          <path d="M30 36 Q34 50 38 40 Q42 56 46 40 Q52 52 56 40 Q62 50 70 36 Z" fill="#ffd25a" />
          <text x="50" y="72" fontSize="18" textAnchor="middle" fill="#a8650a" fontWeight="bold">
            みつ
          </text>
        </g>
      )}
      {id === 'bubble' && (
        <g>
          <circle cx="50" cy="52" r="34" fill="rgba(160,220,255,0.45)" stroke="#5ab4e8" strokeWidth="3" />
          <path d="M30 40 Q36 26 50 24" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M62 74 Q72 68 76 58" stroke="#ff9ad5" strokeWidth="4" fill="none" strokeLinecap="round" />
          <circle cx="78" cy="22" r="7" fill="rgba(160,220,255,0.5)" stroke="#5ab4e8" strokeWidth="2" />
        </g>
      )}
    </svg>
  );
}

export const race: GameDef<S, A> = {
  id: 'race',
  title: 'どうぶつカートGP',
  emoji: '🏎️',
  howTo: [
    'アクセルは自動。画面の左半分/右半分を押している間ハンドルを切るよ',
    'カーブで大きく曲がり続けると火花が出て、離すとダッシュ!',
    'カプセルを取るとアイテム。まんなかのボタンで使おう(順位が低いほどいい物が出やすい)',
    'コースのにんじんを取るとダッシュ!ダッシュ中に体当たりすると相手がスリップするよ',
    '先にゴールした人の勝ち!時間切れのときは進んでいる順',
  ],
  format: 'ffa',
  minPlayers: 2,
  maxPlayers: 4,
  init: (players, mode, now) => init(players, mode, now),
  action,
  tick,
  ranking,
  cpu: raceCpu,
  View,
};
