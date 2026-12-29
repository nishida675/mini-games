import { useMemo } from 'react';
import { animalInfo, type AnimalId } from '../../lib/animals';
import { mulberry32 } from '../../lib/rng';
import { Avatar } from '../../ui/Avatar';
import { SIDE_G, type GoalGeom, type Zone } from './geom';

/** PK戦の絵(すべて SVG で自作) */

/** キーパー(足元が原点、上に約27) */
export function Keeper({ animal, pose }: { animal: AnimalId; pose: 'idle' | 'dive' | 'jump' }) {
  const c = animalInfo(animal).color;
  const up = pose !== 'idle';
  return (
    <g className="pk-keeper">
      {/* 脚 */}
      <rect x={-4} y={-8} width={3} height={8} rx={1.2} fill="#2b2b3a" />
      <rect x={1} y={-8} width={3} height={8} rx={1.2} fill="#2b2b3a" />
      <rect x={-4.4} y={-1.6} width={3.6} height={1.8} rx={0.8} fill="#111" />
      <rect x={0.8} y={-1.6} width={3.6} height={1.8} rx={0.8} fill="#111" />
      {/* 腕 */}
      {up ? (
        <>
          <path d="M-3.5 -14 L-4.5 -27" stroke={c} strokeWidth={2.6} strokeLinecap="round" />
          <path d="M3.5 -14 L4.5 -27" stroke={c} strokeWidth={2.6} strokeLinecap="round" />
          <circle cx={-4.6} cy={-28} r={2.4} fill="#ff8c1a" stroke="#fff" strokeWidth={0.6} />
          <circle cx={4.6} cy={-28} r={2.4} fill="#ff8c1a" stroke="#fff" strokeWidth={0.6} />
        </>
      ) : (
        <>
          <path d="M-4 -14 L-9 -10" stroke={c} strokeWidth={2.6} strokeLinecap="round" />
          <path d="M4 -14 L9 -10" stroke={c} strokeWidth={2.6} strokeLinecap="round" />
          <circle cx={-9.6} cy={-9.6} r={2.4} fill="#ff8c1a" stroke="#fff" strokeWidth={0.6} />
          <circle cx={9.6} cy={-9.6} r={2.4} fill="#ff8c1a" stroke="#fff" strokeWidth={0.6} />
        </>
      )}
      {/* 体(キーパーユニフォーム) */}
      <rect x={-5} y={-16.5} width={10} height={9.5} rx={2.5} fill={c} stroke="#2a1d14" strokeWidth={0.5} />
      <rect x={-5} y={-12.5} width={10} height={1.6} fill="#fff" opacity={0.85} />
      <rect x={-4.6} y={-8.4} width={9.2} height={2.6} rx={0.8} fill="#2b2b3a" />
      {/* 頭 */}
      <svg x={-6.5} y={-28.5} width={13} height={13} viewBox="0 0 100 100" overflow="visible">
        <Avatar animal={animal} size={100} mood={pose === 'idle' ? 'normal' : 'normal'} />
      </svg>
    </g>
  );
}

/** キッカー(足元が原点、上に約36。こちらに顔を向けて走ってくる) */
export function Kicker({ animal, pose, step, mood }: { animal: AnimalId; pose: 'stand' | 'run' | 'kick' | 'stop'; step: number; mood: 'normal' | 'happy' | 'sad' }) {
  const c = animalInfo(animal).color;
  const sw = pose === 'run' ? Math.sin(step) * 3 : 0;
  return (
    <g className="pk-kicker">
      <ellipse cx={0} cy={0.5} rx={7} ry={1.8} fill="#000" opacity={0.18} />
      {/* 脚 */}
      {pose === 'kick' ? (
        <>
          <rect x={-4.5} y={-11} width={3.6} height={11} rx={1.5} fill="#fff" />
          <path d="M2.5 -10 L9 -4" stroke="#fff" strokeWidth={3.6} strokeLinecap="round" />
          <ellipse cx={10} cy={-3.4} rx={2.6} ry={1.6} fill="#222" />
          <ellipse cx={-2.7} cy={-0.4} rx={2.6} ry={1.4} fill="#222" />
        </>
      ) : (
        <>
          <rect x={-4.5} y={-11 + Math.max(0, sw)} width={3.6} height={11 - Math.max(0, sw)} rx={1.5} fill="#fff" />
          <rect x={0.9} y={-11 + Math.max(0, -sw)} width={3.6} height={11 - Math.max(0, -sw)} rx={1.5} fill="#fff" />
          <ellipse cx={-2.7} cy={-0.4} rx={2.6} ry={1.4} fill="#222" />
          <ellipse cx={2.7} cy={-0.4} rx={2.6} ry={1.4} fill="#222" />
        </>
      )}
      {/* パンツ */}
      <rect x={-5.5} y={-15} width={11} height={5.5} rx={1.5} fill="#24324a" />
      {/* 腕 */}
      <path d={`M-5 -21 L${-9 - (pose === 'kick' ? 2 : 0)} ${-14 - sw}`} stroke={c} strokeWidth={3} strokeLinecap="round" />
      <path d={`M5 -21 L${9 + (pose === 'kick' ? 2 : 0)} ${-14 + sw}`} stroke={c} strokeWidth={3} strokeLinecap="round" />
      <circle cx={-9 - (pose === 'kick' ? 2 : 0)} cy={-14 - sw} r={1.7} fill="#f3d2b3" />
      <circle cx={9 + (pose === 'kick' ? 2 : 0)} cy={-14 + sw} r={1.7} fill="#f3d2b3" />
      {/* ユニフォーム */}
      <rect x={-6} y={-23.5} width={12} height={10} rx={3} fill={c} stroke="#2a1d14" strokeWidth={0.5} />
      <path d="M-6 -19 L6 -19" stroke="#fff" strokeWidth={1.3} opacity={0.85} />
      <text x={0} y={-15.2} textAnchor="middle" fontSize={5} fontWeight="bold" fill="#fff">
        10
      </text>
      {/* 頭 */}
      <svg x={-8.5} y={-38} width={17} height={17} viewBox="0 0 100 100" overflow="visible">
        <Avatar animal={animal} size={100} mood={mood} />
      </svg>
    </g>
  );
}

export function Crowd({ cheer }: { cheer: boolean }) {
  const dots = useMemo(() => {
    const r = mulberry32(7);
    const cols = ['#ff7a3d', '#ffc93c', '#3fa7e0', '#f07aa8', '#7cc84a', '#ffffff', '#e5533d'];
    const out: { x: number; y: number; c: string; d: number }[] = [];
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 22; i++) out.push({ x: i * 4.7 + (row % 2) * 2.3 + r() * 1.2, y: 3 + row * 4 + r() * 0.8, c: cols[Math.floor(r() * cols.length)], d: Math.floor(r() * 4) });
    }
    return out;
  }, []);
  return (
    <g className={`pk-crowd ${cheer ? 'cheer' : ''}`}>
      <rect x={0} y={0} width={100} height={20} fill="#2c3550" />
      {dots.map((p, i) => (
        <g key={i} className={`fan d${p.d}`}>
          <circle cx={p.x} cy={p.y} r={1.5} fill={p.c} />
          <rect x={p.x - 1.6} y={p.y + 1.3} width={3.2} height={2.4} rx={1} fill={p.c} opacity={0.7} />
        </g>
      ))}
      <rect x={0} y={17} width={100} height={5} fill="#3fa7e0" />
      <rect x={0} y={17} width={100} height={0.6} fill="#fff" opacity={0.6} />
      {[10, 36, 62, 88].map((x) => (
        <text key={x} x={x} y={20.8} textAnchor="middle" fontSize={3} fontWeight="bold" fill="#fff" opacity={0.9}>
          ANIMAL CUP
        </text>
      ))}
    </g>
  );
}

export function SideField() {
  const GBOT = SIDE_G.gbot;
  const SPOT = { x: SIDE_G.sx, y: SIDE_G.sy };
  const stripes = [];
  let y = GBOT - 24;
  let h = 5;
  for (let i = 0; y < 140; i++) {
    stripes.push(<rect key={i} x={0} y={y} width={100} height={h} fill={i % 2 ? '#4caf50' : '#43a047'} />);
    y += h;
    h *= 1.22;
  }
  return (
    <g>
      {stripes}
      {/* ゴールエリア・ペナルティエリアの線 */}
      <g stroke="#fff" strokeWidth={0.7} fill="none" opacity={0.85}>
        <line x1={0} y1={GBOT} x2={100} y2={GBOT} />
        <path d={`M8 ${GBOT} L3 58 L97 58 L92 ${GBOT}`} />
        <path d={`M-10 ${GBOT} L-20 96 L120 96 L110 ${GBOT}`} />
        <path d="M30 96 Q50 106 70 96" />
      </g>
      <ellipse cx={SPOT.x} cy={SPOT.y + 1.5} rx={2.4} ry={1} fill="#fff" opacity={0.9} />
    </g>
  );
}

export function Goal({ g = SIDE_G, shake, children }: { g?: GoalGeom; shake: boolean; children?: React.ReactNode }) {
  const GX = g.gx;
  const GHW = g.ghw;
  const GTOP = g.gtop;
  const GBOT = g.gbot;
  const GH = GBOT - GTOP;
  const k = GH / 24;
  const lines = [];
  for (let x = GX - GHW + 3 * k; x < GX + GHW - k; x += 3.2 * k) lines.push(<line key={`v${x}`} x1={x} y1={GTOP + 2 * k} x2={x} y2={GBOT} />);
  for (let y = GTOP + 3 * k; y < GBOT; y += 3 * k) lines.push(<line key={`h${y}`} x1={GX - GHW + 2 * k} y1={y} x2={GX + GHW - 2 * k} y2={y} />);
  const w = 1.6 * k;
  return (
    <g>
      <rect x={GX - GHW} y={GTOP} width={GHW * 2} height={GH} fill="#1d2a20" opacity={0.35} />
      <g className={`pk-net ${shake ? 'shake' : ''}`} stroke="#f4f7f4" strokeWidth={0.35 * k} opacity={0.75}>
        {lines}
      </g>
      {children}
      {/* 枠 */}
      <g fill="#fff" stroke="#c9d1d6" strokeWidth={0.3}>
        <rect x={GX - GHW - w + 0.2} y={GTOP - w + 0.2} width={w} height={GH + w} />
        <rect x={GX + GHW - 0.2} y={GTOP - w + 0.2} width={w} height={GH + w} />
        <rect x={GX - GHW - w + 0.2} y={GTOP - w + 0.2} width={GHW * 2 + 2 * w - 0.4} height={w} />
      </g>
    </g>
  );
}

export function Ball({ x, y, r, spin, opacity = 1 }: { x: number; y: number; r: number; spin: number; opacity?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} opacity={opacity}>
      <ellipse cx={0} cy={r * 0.95} rx={r * 0.9} ry={r * 0.3} fill="#000" opacity={0.15} />
      <g transform={`rotate(${spin})`}>
        <circle r={r} fill="#fff" stroke="#333" strokeWidth={r * 0.08} />
        <path d={`M0 ${-r * 0.35} L${r * 0.33} ${-r * 0.1} L${r * 0.2} ${r * 0.3} L${-r * 0.2} ${r * 0.3} L${-r * 0.33} ${-r * 0.1} Z`} fill="#333" />
        <path d={`M0 ${-r} L0 ${-r * 0.35} M${r * 0.95} ${-r * 0.2} L${r * 0.33} ${-r * 0.1} M${-r * 0.95} ${-r * 0.2} L${-r * 0.33} ${-r * 0.1} M${r * 0.6} ${r * 0.8} L${r * 0.2} ${r * 0.3} M${-r * 0.6} ${r * 0.8} L${-r * 0.2} ${r * 0.3}`} stroke="#333" strokeWidth={r * 0.1} />
      </g>
    </g>
  );
}

/** キーパーのダイブ後の姿勢(足元の移動量と回転) */
export const DIVE_POSE: Record<Zone, { dx: number; dy: number; rot: number }> = {
  LH: { dx: -6, dy: -4, rot: -60 },
  LL: { dx: -8, dy: -1, rot: -85 },
  C: { dx: 0, dy: -5, rot: 0 },
  RH: { dx: 6, dy: -4, rot: 60 },
  RL: { dx: 8, dy: -1, rot: 85 },
};
