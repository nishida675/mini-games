import { useEffect, useRef, useState } from 'react';
import { animalInfo } from '../../lib/animals';
import { sfx, vibrate } from '../../lib/sfx';
import type { PlayerInfo } from '../../types';
import { Avatar } from '../../ui/Avatar';
import { Countdown } from '../../ui/common';
import { useNow, useOnChange } from '../../ui/hooks';
import type { GameDef, GameViewProps } from '../types';
import { type A, type Mode, type S, SHOT_CD, action, init, ranking, tick } from './logic';
import { type Cam, type FaceDraw, FLY_MS, type Scene, type ShotDraw, type SplatDraw, drawMinimap, drawScene } from './render';
import { BUILDINGS, R, SPOTS, THINGS, angDiff, clampView, homeYaw, type V3, wallPt } from './town';
import { sniperCpu } from './cpu';
import './sniper.css';

/**
 * かくれんぼスナイパー(全員戦・2〜4人)
 * 円い広場を囲む「ぽかぽか町」のどこかに隠れて、ほかの人をペイント弾で狙う。
 * のぞいている(=顔が見えている)人だけ当てられる。スコープ中はレンズがキラッと光る。
 * 当たり判定はホスト: 撃った時刻と向きを送り、ホストがその時刻に相手が見えていたかを調べる。
 */

const ZOOM = 5;
const FOV_HALF = 0.6;
const LOOK = 1; // ドラッグの感度

type Local = 'hide' | 'peek' | 'scope';

interface Alert {
  i: number;
  side: 'l' | 'r';
  until: number;
}

interface Msg {
  i: number;
  text: string;
  kind: 'hit' | 'miss' | 'ouch' | 'info';
  until: number;
}

/** ペイントの色(参加順)。明るい色だけ */
const PAINT = ['#ff5e9a', '#2fa8ff', '#ffc21a', '#3fd16b'];
const paintOf = (st: S, id: string) => PAINT[Math.max(0, st.players.indexOf(id)) % PAINT.length];

function colorOf(players: PlayerInfo[], id: string) {
  const p = players.find((q) => q.id === id);
  return p ? animalInfo(p.animal).color : '#888';
}

function View({ state, me, players, send, now, spectator }: GameViewProps<S, A>) {
  const t = useNow(now, !state.done);
  const playing = !spectator && !!state.ps[me];
  const host = state.ps[me];
  const hm: Mode | undefined = host?.m;
  const [lm, setLm] = useState<Local>('peek');
  const em: Mode = hm === 'move' || hm === 'dizzy' ? hm : lm;
  const started = t >= state.startAt;
  const [mapOpen, setMapOpen] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [shotN, setShotN] = useState(0);
  const [lastShot, setLastShot] = useState(-1e9);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const avRef = useRef<HTMLDivElement>(null);
  const stRef = useRef(state);
  stRef.current = state;
  const nowRef = useRef(now);
  nowRef.current = now;
  const emRef = useRef<Mode>(em);
  emRef.current = playing ? em : 'peek';
  const playersRef = useRef(players);
  playersRef.current = players;
  const view = useRef({ yaw: host ? homeYaw(host.spot) : 0, pitch: -0.05, drag: null as null | { id: number; x: number; y: number } });

  // ホストが いどう / ピヨピヨ にしたら手元の状態もそろえる
  useOnChange(hm, (v, prev) => {
    if (v === 'move' || v === 'dizzy') setLm('hide');
    else if ((prev === 'move' || prev === 'dizzy') && v) setLm(v as Local);
  });
  // 場所が変わったら正面を向く
  useOnChange(host?.spot, (v) => {
    if (v !== undefined) {
      view.current.yaw = homeYaw(v);
      view.current.pitch = -0.05;
    }
  });
  useOnChange(state.done, (v) => {
    if (v) sfx.whistle();
  });

  const say = (text: string, kind: Msg['kind'], ms = 1400) => setMsg({ i: Math.random(), text, kind, until: performance.now() + ms });

  // 撃った音・当たった音(新しい弾だけ)
  const seen = useRef<Set<number> | null>(null);
  useEffect(() => {
    const first = seen.current === null;
    if (!seen.current) seen.current = new Set();
    for (const sh of state.shots) {
      if (seen.current.has(sh.i)) continue;
      seen.current.add(sh.i);
      if (first || now() - sh.at > 1500) continue;
      const shooter = state.ps[sh.by];
      if (!shooter) continue;
      // 自分から見た撃った人の向き(左右)
      let pan = 0;
      let d = 0;
      let dist = 30;
      if (host) {
        const a = SPOTS[host.spot].pos;
        const b = SPOTS[shooter.spot].pos;
        dist = Math.hypot(b.x - a.x, b.z - a.z);
        d = angDiff(Math.atan2(b.z - a.z, b.x - a.x), view.current.yaw);
        pan = -Math.sin(d);
      }
      if (sh.by === me) {
        setTimeout(() => {
          if (sh.hit) {
            sfx.snHit();
            vibrate([40, 30, 80]);
            say('ヒット!', 'hit', 1600);
          } else {
            if (sh.sp) sfx.snSplat();
            say('はずれ…', 'miss', 900);
          }
        }, FLY_MS);
        continue;
      }
      sfx.snShot(pan, Math.max(0.35, 1 - dist / 80));
      if (sh.hit === me) {
        setTimeout(() => {
          sfx.snDizzy();
          vibrate([120, 60, 200]);
        }, FLY_MS);
      } else if (sh.hit) {
        setTimeout(() => sfx.snPop(pan), FLY_MS);
      }
      // 見えていない方向から撃たれたら、画面のはしに矢印
      if (playing && (Math.abs(d) > FOV_HALF * 0.9 || emRef.current === 'hide' || emRef.current === 'move' || emRef.current === 'scope')) {
        const al: Alert = { i: sh.i, side: d > 0 ? 'l' : 'r', until: performance.now() + 1400 };
        setAlerts((xs) => [...xs.filter((x) => x.until > performance.now()), al]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.shots]);

  // 描画ループ
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext('2d')!;
    let W = 0;
    let Hh = 0;
    let dpr = 1;
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(1, r.width);
      Hh = Math.max(1, r.height);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(Hh * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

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

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const st = stRef.current;
      const tt = nowRef.current();
      const ps = playersRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const mineP = spectator ? undefined : st.ps[me];
      const mode = emRef.current;
      const v = view.current;
      if (spectator && !v.drag) v.yaw += 0.0025;
      const mapR = Math.min(52, W * 0.13);
      if (mineP && (mode === 'hide' || mode === 'move')) {
        ctx.fillStyle = '#2b2230';
        ctx.fillRect(0, 0, W, Hh);
        drawMinimap(ctx, W - mapR - 10, mapR + 64, mapR, mode === 'move' ? null : mineP.spot, v.yaw, colorOf(ps, me));
        return;
      }
      const pos: V3 = mineP ? SPOTS[mineP.spot].pos : { x: 0, y: 11, z: 0 };
      let yaw = v.yaw;
      let pitch = spectator ? -0.22 : v.pitch;
      if (mode === 'dizzy') {
        yaw += Math.sin(tt * 0.004) * 0.12;
        pitch += Math.cos(tt * 0.005) * 0.06;
      }
      const fBase = W / 2 / Math.tan(FOV_HALF);
      const base: Cam = {
        x: pos.x,
        y: pos.y,
        z: pos.z,
        yaw,
        pitch,
        f: fBase,
        cx: W / 2,
        cy: Hh * 0.42,
        skipWall: mineP ? SPOTS[mineP.spot].wall : null,
        skipNear: mineP && SPOTS[mineP.spot].wall === null ? pos : null,
      };
      const facesD: FaceDraw[] = [];
      for (const id of st.players) {
        if (id === me && !spectator) continue;
        const q = st.ps[id];
        if (!q || (q.m !== 'peek' && q.m !== 'scope' && q.m !== 'dizzy')) continue;
        const p = ps.find((x) => x.id === id);
        facesD.push({
          id,
          pos: SPOTS[q.spot].pos,
          mood: q.m === 'dizzy' ? 'dizzy' : 'normal',
          scope: q.m === 'scope',
          color: colorOf(ps, id),
          name: spectator ? (p?.name ?? null) : null,
          animal: p?.animal ?? 'bear',
        });
      }
      const fx = Math.cos(yaw);
      const fz = Math.sin(yaw);
      const shotsD: ShotDraw[] = [];
      for (const sh of st.shots) {
        const age = tt - sh.at;
        if (age < 0 || age > 1200) continue;
        const mine = sh.by === me && !spectator;
        const by = st.ps[sh.by];
        if (!by) continue;
        const from = mine ? { x: pos.x + fx * 1.2, y: pos.y - 0.35, z: pos.z + fz * 1.2 } : SPOTS[by.spot].pos;
        shotsD.push({ from, to: { x: sh.e[0], y: sh.e[1], z: sh.e[2] }, age, color: paintOf(st, sh.by), hit: !!sh.hit, mine });
      }
      const splatsD: SplatDraw[] = st.splats.map((s) => ({ x: s.x, y: s.y, z: s.z, i: s.i, color: PAINT[s.c % PAINT.length] }));
      const scene: Scene = {
        t: tt,
        faces: facesD,
        shots: shotsD,
        splats: splatsD,
        img: (id, mood) => faces.get(`${id}|${mood}`) ?? null,
      };
      drawScene(ctx, W, Hh, base, scene);
      if (mode === 'scope') {
        const rr = Math.min(W, Hh) * 0.46;
        ctx.save();
        ctx.fillStyle = 'rgba(20,16,30,0.88)';
        ctx.beginPath();
        ctx.rect(0, 0, W, Hh);
        ctx.arc(base.cx, base.cy, rr, 0, Math.PI * 2, true);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(base.cx, base.cy, rr, 0, Math.PI * 2);
        ctx.clip();
        drawScene(ctx, W, Hh, { ...base, f: fBase * ZOOM }, scene);
        // 十字
        ctx.strokeStyle = 'rgba(255,60,90,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(base.cx - rr, base.cy);
        ctx.lineTo(base.cx - 14, base.cy);
        ctx.moveTo(base.cx + 14, base.cy);
        ctx.lineTo(base.cx + rr, base.cy);
        ctx.moveTo(base.cx, base.cy - rr);
        ctx.lineTo(base.cx, base.cy - 14);
        ctx.moveTo(base.cx, base.cy + 14);
        ctx.lineTo(base.cx, base.cy + rr);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(base.cx, base.cy, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        // おもちゃっぽいスコープのふち
        ctx.lineWidth = 12;
        ctx.strokeStyle = '#ffb02e';
        ctx.beginPath();
        ctx.arc(base.cx, base.cy, rr + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fff3c4';
        ctx.beginPath();
        ctx.arc(base.cx, base.cy, rr - 1, Math.PI * 1.1, Math.PI * 1.45);
        ctx.stroke();
      } else if (!spectator) {
        // ねらいの印
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(base.cx, base.cy, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,60,90,0.9)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      drawMinimap(ctx, W - mapR - 10, mapR + 64, mapR, mineP ? mineP.spot : null, yaw, mineP ? colorOf(ps, me) : '#888');
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 見回す(ドラッグ)
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    view.current.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* 無視 */
    }
  };
  const move = (e: React.PointerEvent) => {
    const v = view.current;
    if (!v.drag || v.drag.id !== e.pointerId) return;
    const W = wrapRef.current?.clientWidth ?? 390;
    const f = W / 2 / Math.tan(FOV_HALF);
    const z = emRef.current === 'scope' ? ZOOM : 1;
    const dx = e.clientX - v.drag.x;
    const dy = e.clientY - v.drag.y;
    v.drag.x = e.clientX;
    v.drag.y = e.clientY;
    let yaw = v.yaw + (dx * LOOK) / (f * z);
    let pitch = v.pitch + (dy * LOOK) / (f * z);
    if (!spectator && host) [yaw, pitch] = clampView(host.spot, yaw, pitch);
    v.yaw = yaw;
    v.pitch = spectator ? v.pitch : pitch;
  };
  const up = (e: React.PointerEvent) => {
    if (view.current.drag?.id === e.pointerId) view.current.drag = null;
  };

  const canAct = playing && started && !state.done && (em === 'hide' || em === 'peek' || em === 'scope');
  const setMode = (m: Local) => {
    if (!canAct || m === lm) return;
    setLm(m);
    send({ k: 'mode', m, t: now() });
    if (m === 'scope') sfx.snGlint();
    else sfx.tap();
  };
  const reloadLeft = Math.max(0, SHOT_CD - (t - lastShot));
  const canShoot = canAct && (em === 'peek' || em === 'scope') && reloadLeft <= 0;
  const shoot = () => {
    const t0 = now();
    if (!canAct || (em !== 'peek' && em !== 'scope') || t0 - lastShot < SHOT_CD) return;
    setLastShot(t0);
    setShotN((n) => n + 1);
    sfx.snShot(0, 1);
    vibrate(30);
    setTimeout(() => sfx.snReload(), SHOT_CD - 200);
    send({ k: 'shot', t: t0, yaw: view.current.yaw, pitch: view.current.pitch });
  };
  const moveTo = (to: number) => {
    setMapOpen(false);
    if (!canAct || !host || now() < host.moveOk) return;
    sfx.snMove();
    send({ k: 'move', to, t: now() });
  };
  const btn = (fn: () => void) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    fn();
  };

  const left = Math.max(0, Math.ceil((state.endAt - Math.max(t, state.startAt)) / 1000));
  const moveWait = host ? Math.max(0, Math.ceil((host.moveOk - t) / 1000)) : 0;
  const pnow = performance.now();
  const shownAlerts = alerts.filter((a) => a.until > pnow);
  const shownMsg = msg && msg.until > pnow ? msg : null;
  const meP = players.find((p) => p.id === me);

  return (
    <div className={`game sn mode-${playing ? em : 'watch'}`}>
      <div className="sn-view" ref={wrapRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>
        <canvas ref={canvasRef} />
        <div className="sn-av" ref={avRef} aria-hidden>
          {players.flatMap((p) =>
            (['normal', 'sad'] as const).map((m) => (
              <div key={`${p.id}|${m}`} data-k={`${p.id}|${m}`}>
                <Avatar animal={p.animal} mood={m} size={100} />
              </div>
            )),
          )}
        </div>

        {/* 上のスコア */}
        <div className="sn-top">
          <div className={`sn-time ${left <= 10 && started ? 'hurry' : ''}`}>⏱ {left}</div>
          <div className="sn-chips">
            {state.players.map((id) => {
              const p = players.find((x) => x.id === id);
              const q = state.ps[id];
              if (!p || !q) return null;
              return (
                <div key={id} className={`sn-chip ${id === me ? 'me' : ''}`} style={{ borderColor: animalInfo(p.animal).color }}>
                  <Avatar animal={p.animal} size={24} mood={q.m === 'dizzy' ? 'sad' : 'normal'} />
                  <b>{q.hits}</b>
                  <small>/{q.hitBy}</small>
                </div>
              );
            })}
          </div>
        </div>
        <div className="sn-legend">ヒット / 当てられた{state.goal ? `・${state.goal}ヒットで勝ち` : ''}</div>

        {playing && em === 'peek' && meP && <ToyBlaster color={animalInfo(meP.animal).color} shot={shotN} />}

        {playing && (em === 'hide' || em === 'move') && (
          <div className="sn-wall">
            <div className="sn-wall-text">
              {em === 'move' ? (
                <>
                  <div className="sn-run">🏃</div>
                  <b>いどう中…</b>
                  <small>{host ? SPOTS[host.to]?.name : ''} へ</small>
                </>
              ) : (
                <>
                  <b>かくれ中</b>
                  <small>あいてからは見えないよ。「のぞく」で外を見よう</small>
                  {host && <small className="sn-where">いまの場所: {SPOTS[host.spot].name}</small>}
                </>
              )}
            </div>
          </div>
        )}

        {playing && em === 'dizzy' && (
          <div className="sn-dizzy">
            <div className="sn-paint p1" style={{ background: paintOf(state, state.shots.find((s) => s.hit === me)?.by ?? '') }} />
            <div className="sn-paint p2" style={{ background: paintOf(state, state.shots.find((s) => s.hit === me)?.by ?? '') }} />
            <div className="sn-stars">
              <span>★</span>
              <span>★</span>
              <span>★</span>
            </div>
            <div className="sn-dizzy-text">
              ヒットされた〜
              <small>ピヨピヨ… つぎの場所へ</small>
            </div>
          </div>
        )}

        {shownAlerts.map((a) => (
          <div key={a.i} className={`sn-alert ${a.side}`}>
            {a.side === 'l' ? '◀' : ''}
            <span>ポンッ!</span>
            {a.side === 'r' ? '▶' : ''}
          </div>
        ))}
        {shownMsg && (
          <div key={shownMsg.i} className={`sn-msg ${shownMsg.kind}`}>
            {shownMsg.text}
          </div>
        )}
        {state.done && <div className="sn-msg info end">しゅうりょう!</div>}
        {spectator && <div className="sn-watch">観戦中: 街のまんなかから見ているよ(ドラッグで回せる)</div>}
      </div>

      {playing && (
        <div className="sn-controls">
          <button className="sn-btn move" disabled={!canAct || moveWait > 0} onPointerDown={btn(() => canAct && moveWait <= 0 && setMapOpen(true))}>
            🏃
            <span>{moveWait > 0 && canAct ? `${moveWait}` : 'いどう'}</span>
          </button>
          <button className={`sn-btn hide ${em === 'hide' ? 'on' : ''}`} disabled={!canAct} onPointerDown={btn(() => setMode(em === 'hide' ? 'peek' : 'hide'))}>
            {em === 'hide' ? '👀' : '🧱'}
            <span>{em === 'hide' ? 'のぞく' : 'かくれる'}</span>
          </button>
          <button className={`sn-btn scope ${em === 'scope' ? 'on' : ''}`} disabled={!canAct} onPointerDown={btn(() => setMode(em === 'scope' ? 'peek' : 'scope'))}>
            🔭
            <span>{em === 'scope' ? 'もどす' : 'スコープ'}</span>
          </button>
          <button className="sn-btn fire" disabled={!canShoot} onPointerDown={btn(shoot)}>
            <i className="sn-reload" style={{ transform: `scaleY(${reloadLeft / SHOT_CD})` }} />
            🎯
            <span>うつ!</span>
          </button>
        </div>
      )}

      {mapOpen && host && <MoveMap mySpot={host.spot} onPick={moveTo} onClose={() => setMapOpen(false)} />}
      <Countdown startAt={state.startAt} now={t} />
    </div>
  );
}

/** 画面の右下に見える自分のおもちゃのペイント銃 */
function ToyBlaster({ color, shot }: { color: string; shot: number }) {
  return (
    <div className="sn-blaster" key={shot}>
      <svg viewBox="0 0 120 140" width="100%">
        <path d="M70 140 L58 96 L92 86 L120 120 L120 140 Z" fill={color} />
        <ellipse cx="72" cy="96" rx="20" ry="16" fill="#f3d2b3" />
        <rect x="52" y="64" width="34" height="34" rx="10" fill="#3fa7e0" />
        <path d="M56 70 L64 10 L80 10 L84 70 Z" fill="#ffb02e" />
        <rect x="60" y="4" width="24" height="12" rx="5" fill="#ff5e7e" />
        <circle cx="72" cy="40" r="9" fill="#7cc84a" stroke="#fff" strokeWidth="3" />
        <path d="M66 20 L68 62" stroke="#fff6d8" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
      </svg>
    </div>
  );
}

/** いどう先を選ぶ地図 */
function MoveMap({ mySpot, onPick, onClose }: { mySpot: number; onPick: (i: number) => void; onClose: () => void }) {
  const S = R + 5;
  return (
    <div className="sn-map" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sn-map-card">
        <h3>どこへ いどうする?</h3>
        <svg viewBox={`${-S} ${-S} ${S * 2} ${S * 2}`} width="100%">
          <circle cx="0" cy="0" r={R - 6.5} fill="#efe2c6" />
          {BUILDINGS.map((b, i) => {
            const a = wallPt(b.k, b.u0 + 0.3, 0, -1.5);
            const c = wallPt(b.k, b.u1 - 0.3, 0, -1.5);
            return <line key={i} x1={a.x} y1={-a.z} x2={c.x} y2={-c.z} stroke={b.color} strokeWidth="3" strokeLinecap="round" />;
          })}
          {THINGS.filter((th) => th.kind === 'tree').map((th, i) => (
            <circle key={i} cx={th.x} cy={-th.z} r="2" fill="#5fb553" />
          ))}
          <circle cx="0" cy="0" r="2.5" fill="#7fd0f5" />
          {SPOTS.map((s, i) => {
            const mine = i === mySpot;
            const lx = s.pos.x * 0.8;
            const lz = -s.pos.z * 0.8;
            return (
              <g key={i} className={`sn-spot ${mine ? 'mine' : ''}`} onPointerDown={mine ? undefined : () => onPick(i)}>
                <circle cx={s.pos.x} cy={-s.pos.z} r={mine ? 2.6 : 2.2} />
                <text x={mine || s.wall === null ? s.pos.x : lx} y={mine ? -s.pos.z - 3.4 : s.wall === null ? -s.pos.z + 4.2 : lz + 1} textAnchor="middle">
                  {mine ? 'いまここ' : s.name}
                </text>
              </g>
            );
          })}
        </svg>
        <button className="btn" onPointerDown={onClose}>
          やめる
        </button>
      </div>
    </div>
  );
}

export const sniper: GameDef<S, A> = {
  id: 'sniper',
  title: 'かくれんぼスナイパー',
  emoji: '🎯',
  howTo: [
    '街のどこかにかくれて、ほかの人をペイント弾でねらうよ。画面をドラッグして見回そう',
    '「のぞく」と外が見えて撃てるけど、あいてからも顔が見える。「かくれる」と安全',
    '🔭スコープで遠くが大きく見える。でもレンズがキラッと光ってバレやすい!',
    'のぞいている人に当てるとヒット!当てられた人はピヨピヨして別の場所へ',
    '🏃いどうで場所を変えられる。時間内にたくさんヒットした人の勝ち!',
  ],
  format: 'ffa',
  minPlayers: 2,
  maxPlayers: 4,
  init: (players, mode, now) => init(players, mode, now),
  action,
  tick,
  ranking,
  cpu: sniperCpu,
  View,
};
