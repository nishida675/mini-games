import { animalInfo, type AnimalId } from '../../lib/animals';
import type { PlayerInfo } from '../../types';
import { Avatar } from '../../ui/Avatar';
import { batterOf, clamp, INNINGS, PITCH_INFO, totalRuns, ZONES, type Kind, type Pitch, type S } from './logic';

/**
 * ホームラン対決の見た目(視点ごとの座標・キャラクター・背景)
 * 視点: bat = バッター視点(打席から投手を見る) / pitch = ピッチャー視点(マウンドから本塁を見る) / watch = 観戦用(本塁後方から全体)
 */

export type Pov = 'bat' | 'pitch' | 'watch';

export interface Geo {
  W: number;
  H: number;
  /** ストライクゾーン中心 */
  zc: { x: number; y: number };
  /** ゾーン1単位あたりの px */
  zx: number;
  zy: number;
  /** ボールが手を離れる位置 */
  rel: { x: number; y: number };
  /** true: 球がこちらへ向かってくる / false: 遠ざかる */
  toward: boolean;
}

export const GEO_HOME: Geo = { W: 360, H: 420, zc: { x: 180, y: 300 }, zx: 44, zy: 52, rel: { x: 182, y: 152 }, toward: true };
export const GEO_MOUND: Geo = { W: 360, H: 330, zc: { x: 180, y: 166 }, zx: 27, zy: 32, rel: { x: 268, y: 296 }, toward: false };

export const geoOf = (pov: Pov) => (pov === 'pitch' ? GEO_MOUND : GEO_HOME);

const Z0 = 5;

export const pctX = (g: Geo, x: number) => `${(x / g.W) * 100}%`;
export const pctY = (g: Geo, y: number) => `${(y / g.H) * 100}%`;
export const zoneToScreen = (g: Geo, x: number, y: number) => ({ x: g.zc.x + x * g.zx, y: g.zc.y + y * g.zy });

/** リリースから ms 後のボールの画面位置と半径 */
export function ballScreen(g: Geo, p: Pitch, ms: number) {
  const t = clamp(ms / p.flight, 0, 1);
  const info = PITCH_INFO[p.type];
  const brk = Math.pow(t, 3);
  const aim = zoneToScreen(g, p.x - info.bx, p.y - info.by);
  if (g.toward) {
    // 奥から手前へ(遠近で終盤ほど速く大きく見える)
    const z = Z0 + (1 - Z0) * t;
    const e = (1 / z - 1 / Z0) / (1 - 1 / Z0);
    return { x: g.rel.x + (aim.x - g.rel.x) * e + info.bx * g.zx * brk, y: g.rel.y + (aim.y - g.rel.y) * e + info.by * g.zy * brk, r: 15 / z };
  }
  // 手前から奥へ(すぐ小さくなる)
  const z = 1 + (Z0 - 1) * t;
  const e = (1 / z - 1 / Z0) / (1 - 1 / Z0);
  return { x: aim.x + (g.rel.x - aim.x) * e + info.bx * g.zx * brk, y: aim.y + (g.rel.y - aim.y) * e + info.by * g.zy * brk, r: Math.min(20, (4.6 * Z0) / z) };
}

export function Pitcher({ animal, pose }: { animal: AnimalId; pose: 'set' | 'windup' | 'throw' }) {
  const c = animalInfo(animal).color;
  return (
    <div className={`bb-pitcher pose-${pose}`}>
      <svg className="bb-pitcher-body" viewBox="0 0 80 80" width="100%">
        {/* 脚 */}
        <rect x="27" y="50" width="10" height="24" rx="4" fill="#f4f1ea" />
        <rect x="43" y="50" width="10" height="24" rx="4" fill="#f4f1ea" />
        <rect x="27" y="62" width="10" height="3" fill={c} />
        <rect x="43" y="62" width="10" height="3" fill={c} />
        <ellipse cx="32" cy="75" rx="7" ry="3.5" fill="#2d2d2d" />
        <ellipse cx="48" cy="75" rx="7" ry="3.5" fill="#2d2d2d" />
        {/* ユニフォーム */}
        <path d="M22 22 Q40 14 58 22 L56 54 L24 54 Z" fill="#f4f1ea" stroke="#d8d2c4" strokeWidth="1" />
        <path d="M40 18 L40 54" stroke={c} strokeWidth="2" opacity="0.6" />
        <text x="47" y="42" fontSize="12" fontWeight="bold" fill={c} textAnchor="middle">
          1
        </text>
        <rect x="24" y="50" width="32" height="4" fill="#3a2a20" />
        {/* グローブの腕 */}
        <rect x="10" y="26" width="14" height="8" rx="4" fill="#f4f1ea" />
        <ellipse cx="11" cy="36" rx="8" ry="9" fill="#a0612f" />
        <path d="M6 33 L16 33 M6 37 L16 37" stroke="#6b3e1c" strokeWidth="1.2" />
      </svg>
      {/* 投げる腕(ボールを持つ) */}
      <svg className="bb-pitcher-arm" viewBox="0 0 30 40" width="100%">
        <rect x="11" y="14" width="8" height="24" rx="4" fill="#f4f1ea" stroke="#d8d2c4" strokeWidth="1" />
        <circle cx="15" cy="12" r="6" fill="#fff" stroke="#c44" strokeWidth="1" />
      </svg>
      <div className="bb-pitcher-head">
        <Avatar animal={animal} size={40} />
        <Cap color={c} />
      </div>
    </div>
  );
}

export function Cap({ color }: { color: string }) {
  return (
    <svg className="bb-cap" viewBox="0 0 100 50" width="100%">
      <path d="M18 40 Q20 6 50 6 Q80 6 82 40 Z" fill={color} />
      <path d="M18 40 Q50 32 82 40 L82 44 Q50 36 18 44 Z" fill="#00000033" />
      <path d="M48 40 Q78 36 96 46 Q74 50 48 46 Z" fill={color} stroke="#00000033" strokeWidth="2" />
      <circle cx="50" cy="8" r="3" fill="#ffffffaa" />
    </svg>
  );
}

export function Batter({ animal, swing, mood }: { animal: AnimalId; swing: number; mood: 'normal' | 'happy' | 'sad' }) {
  const c = animalInfo(animal).color;
  return (
    <div className="bb-batter">
      <svg className="bb-batter-body" viewBox="0 0 100 140" width="100%">
        {/* 脚 */}
        <path d="M38 86 L28 132" stroke="#f4f1ea" strokeWidth="13" strokeLinecap="round" />
        <path d="M58 86 L70 132" stroke="#f4f1ea" strokeWidth="13" strokeLinecap="round" />
        <path d="M33 108 L30 116 M63 108 L66 116" stroke={c} strokeWidth="4" />
        <ellipse cx="26" cy="134" rx="10" ry="4.5" fill="#2d2d2d" />
        <ellipse cx="73" cy="134" rx="10" ry="4.5" fill="#2d2d2d" />
        {/* 体 */}
        <path d="M28 44 Q50 34 70 44 L66 90 L32 90 Z" fill="#f4f1ea" stroke="#d8d2c4" strokeWidth="1.2" />
        <path d="M30 60 L68 60" stroke={c} strokeWidth="3" opacity="0.7" />
        <text x="49" y="82" fontSize="15" fontWeight="bold" fill={c} textAnchor="middle">
          7
        </text>
        <rect x="31" y="86" width="36" height="5" fill="#3a2a20" />
      </svg>
      {/* バットを握る腕(スイングで回転) */}
      <div className={`bb-bat-arm ${swing ? 'swing' : ''}`} key={swing}>
        <svg viewBox="0 0 120 40" width="100%">
          <rect x="4" y="14" width="28" height="11" rx="5.5" fill="#f4f1ea" stroke="#d8d2c4" strokeWidth="1" />
          <circle cx="32" cy="19.5" r="7" fill={c} />
          <path d="M30 16 L114 10 Q120 14 114 22 L30 23 Z" fill="#d9a35b" stroke="#9c6b2f" strokeWidth="1.5" />
          <rect x="26" y="15" width="6" height="9" rx="2" fill="#5b3a29" />
        </svg>
      </div>
      <div className="bb-batter-head">
        <Avatar animal={animal} size={58} mood={mood} />
        <Helmet color={c} />
      </div>
    </div>
  );
}

export function Helmet({ color }: { color: string }) {
  return (
    <svg className="bb-helmet" viewBox="0 0 100 60" width="100%">
      <path d="M14 48 Q14 6 50 6 Q86 6 86 48 Z" fill={color} />
      <path d="M86 40 Q98 44 99 52 L84 52 Z" fill={color} />
      <ellipse cx="38" cy="20" rx="14" ry="6" fill="#ffffff55" />
      <circle cx="22" cy="42" r="9" fill="#00000030" />
    </svg>
  );
}

/** 背景のグラウンド(キャッチャー側から見た視点) */
export function Ground() {
  return (
    <svg className="bb-ground" viewBox={`0 0 ${GEO_HOME.W} ${GEO_HOME.H}`} preserveAspectRatio="none">
      <defs>
        <linearGradient id="bbSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5fb8f0" />
          <stop offset="1" stopColor="#bfe6ff" />
        </linearGradient>
        <linearGradient id="bbGrass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4c9e3f" />
          <stop offset="1" stopColor="#68bf55" />
        </linearGradient>
      </defs>
      <rect width={GEO_HOME.W} height={GEO_HOME.H} fill="url(#bbSky)" />
      {/* 雲 */}
      <g fill="#fff" opacity="0.85">
        <ellipse cx="60" cy="28" rx="26" ry="9" />
        <ellipse cx="78" cy="22" rx="16" ry="9" />
        <ellipse cx="290" cy="40" rx="30" ry="9" />
        <ellipse cx="270" cy="34" rx="15" ry="8" />
      </g>
      {/* スタンド */}
      <path d="M0 58 Q180 30 360 58 L360 98 Q180 74 0 98 Z" fill="#7d8fa8" />
      {Array.from({ length: 40 }).map((_, i) => (
        <circle key={i} cx={6 + i * 9} cy={74 - Math.sin((i / 39) * Math.PI) * 18 + (i % 3) * 3} r="2.6" fill={['#ff7a3d', '#ffc93c', '#fff', '#3fa7e0', '#f07aa8'][i % 5]} opacity="0.85" />
      ))}
      {/* フェンス */}
      <path d="M0 96 Q180 72 360 96 L360 110 Q180 86 0 110 Z" fill="#2f6b3a" />
      <path d="M0 96 Q180 72 360 96" stroke="#ffd23f" strokeWidth="2" fill="none" />
      {/* 外野の芝 */}
      <path d="M0 110 Q180 86 360 110 L360 420 L0 420 Z" fill="url(#bbGrass)" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path key={i} d={`M${i * 72 - 40} 420 L${150 + i * 12} 100 L${162 + i * 12} 100 L${i * 72 + 4} 420 Z`} fill="#ffffff" opacity="0.05" />
      ))}
      {/* 内野 */}
      <path d="M180 418 L330 232 L180 134 L30 232 Z" fill="#c98f5a" />
      <path d="M180 384 L292 240 L180 158 L68 240 Z" fill="#5aae49" />
      {/* ファウルライン */}
      <path d="M180 418 L-20 170 M180 418 L380 170" stroke="#fff" strokeWidth="2" opacity="0.9" />
      {/* マウンド */}
      <ellipse cx="180" cy="172" rx="26" ry="8" fill="#c98f5a" />
      <rect x="172" y="170" width="16" height="3" fill="#fff" />
      {/* ベース */}
      <path d="M180 140 l7 4 l-7 4 l-7 -4 Z" fill="#fff" />
      <path d="M322 230 l8 4 l-8 4 l-8 -4 Z" fill="#fff" />
      <path d="M38 230 l8 4 l-8 4 l-8 -4 Z" fill="#fff" />
      {/* バッターボックスとホームベース */}
      <path d="M100 386 L150 386 L146 418 L94 418 Z" fill="none" stroke="#fff" strokeWidth="2" opacity="0.8" />
      <path d="M210 386 L260 386 L266 418 L214 418 Z" fill="none" stroke="#fff" strokeWidth="2" opacity="0.8" />
      <path d="M164 400 L196 400 L196 408 L180 416 L164 408 Z" fill="#fff" />
    </svg>
  );
}

/** ホームランの花火 */
export function Fireworks() {
  const bursts = [
    { x: 22, y: 14, c: '#ff5d8f', d: 0 },
    { x: 74, y: 10, c: '#ffd23f', d: 0.35 },
    { x: 50, y: 22, c: '#5fd3ff', d: 0.7 },
    { x: 34, y: 6, c: '#9dff6a', d: 1.05 },
    { x: 80, y: 26, c: '#ff8a3d', d: 1.4 },
  ];
  return (
    <div className="bb-fireworks">
      {bursts.map((b, i) => (
        <div key={i} className="bb-burst" style={{ left: `${b.x}%`, top: `${b.y}%`, animationDelay: `${b.d}s` }}>
          {Array.from({ length: 12 }).map((_, j) => (
            <i key={j} style={{ '--a': `${j * 30}deg`, background: b.c, animationDelay: `${b.d}s` } as React.CSSProperties} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** ピッチャー視点の背景(マウンドから本塁を見る) */
export function GroundMound() {
  const W = GEO_MOUND.W;
  const H = GEO_MOUND.H;
  return (
    <svg className="bb-ground" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <defs>
        <linearGradient id="bbSky2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5fb8f0" />
          <stop offset="1" stopColor="#bfe6ff" />
        </linearGradient>
        <linearGradient id="bbGrass2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4c9e3f" />
          <stop offset="1" stopColor="#6cc458" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill="url(#bbSky2)" />
      {/* バックネット裏のスタンド */}
      <path d="M0 30 Q180 12 360 30 L360 112 L0 112 Z" fill="#7d8fa8" />
      {Array.from({ length: 64 }).map((_, i) => (
        <circle key={i} cx={6 + (i % 32) * 11.3} cy={40 + Math.floor(i / 32) * 22 + (i % 3) * 4} r="3" fill={['#ff7a3d', '#ffc93c', '#fff', '#3fa7e0', '#f07aa8'][i % 5]} opacity="0.85" />
      ))}
      <rect x="0" y="96" width={W} height="26" fill="#2f6b3a" />
      <g stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1">
        {Array.from({ length: 30 }).map((_, i) => (
          <line key={i} x1={i * 12} y1="20" x2={i * 12} y2="122" />
        ))}
        <line x1="0" y1="60" x2={W} y2="60" />
        <line x1="0" y1="90" x2={W} y2="90" />
      </g>
      {/* グラウンド */}
      <rect x="0" y="122" width={W} height={H - 122} fill="url(#bbGrass2)" />
      {/* 本塁まわりの土 */}
      <ellipse cx="180" cy="214" rx="150" ry="44" fill="#c98f5a" />
      {/* ベースライン(本塁から1塁・3塁へ、手前に広がる) */}
      <path d="M180 214 L410 300 L360 330 L170 222 Z" fill="#c98f5a" />
      <path d="M180 214 L-50 300 L0 330 L190 222 Z" fill="#c98f5a" />
      <path d="M180 214 L400 296 M180 214 L-40 296" stroke="#fff" strokeWidth="2.5" />
      {/* バッターボックス */}
      <path d="M120 200 L160 200 L158 226 L112 226 Z" fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.85" />
      <path d="M200 200 L240 200 L248 226 L202 226 Z" fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.85" />
      {/* ホームベース(投手側から見るので尖りが奥) */}
      <path d="M167 214 L193 214 L193 219 L180 223 L167 219 Z" fill="#fff" transform="rotate(180 180 218)" />
      {/* 手前のマウンド */}
      <ellipse cx="180" cy="372" rx="230" ry="80" fill="#c98f5a" />
    </svg>
  );
}

/** キャッチャー(ピッチャー視点・観戦で使う。防具姿の汎用キャラ) */
export function Catcher() {
  return (
    <svg className="bb-catcher" viewBox="0 0 80 70" width="100%">
      <ellipse cx="40" cy="58" rx="30" ry="10" fill="#2b3550" />
      <path d="M14 58 Q14 24 40 22 Q66 24 66 58 Z" fill="#33406a" />
      <path d="M22 54 Q22 32 40 30 Q58 32 58 54 Z" fill="#4c5d93" />
      <circle cx="40" cy="16" r="14" fill="#2b3550" />
      <g stroke="#9aa3b8" strokeWidth="1.6">
        <line x1="30" y1="12" x2="50" y2="12" />
        <line x1="30" y1="18" x2="50" y2="18" />
        <line x1="34" y1="8" x2="34" y2="26" />
        <line x1="46" y1="8" x2="46" y2="26" />
      </g>
    </svg>
  );
}

export function Mitt({ ball }: { ball: boolean }) {
  return (
    <svg viewBox="0 0 40 40" width="100%">
      <ellipse cx="20" cy="22" rx="17" ry="16" fill="#a0612f" />
      <ellipse cx="20" cy="22" rx="10" ry="9" fill="#7a451d" />
      <path d="M8 12 Q20 4 32 12" stroke="#6b3e1c" strokeWidth="2" fill="none" />
      {ball && <circle cx="20" cy="21" r="7" fill="#fff" stroke="#c44" strokeWidth="1" />}
    </svg>
  );
}

/** ピッチャー視点の手前: ボールを握った自分の手とグローブ */
export function PitchHand({ animal, pose }: { animal: AnimalId; pose: 'set' | 'windup' | 'throw' }) {
  const c = animalInfo(animal).color;
  return (
    <>
      <div className={`bb-glove-fg pose-${pose}`}>
        <svg viewBox="0 0 120 120" width="100%">
          <path d="M-10 130 L40 70 L70 92 L30 140 Z" fill="#f4f1ea" />
          <path d="M18 110 L52 78" stroke={c} strokeWidth="8" />
          <ellipse cx="66" cy="62" rx="40" ry="34" fill="#a0612f" transform="rotate(-25 66 62)" />
          <path d="M38 40 Q66 20 96 44" stroke="#6b3e1c" strokeWidth="4" fill="none" />
          <path d="M50 70 Q66 60 84 72" stroke="#6b3e1c" strokeWidth="3" fill="none" />
        </svg>
      </div>
      <div className={`bb-hand-fg pose-${pose}`}>
        <svg viewBox="0 0 120 140" width="100%">
          {/* 袖 */}
          <path d="M60 150 L36 84 L84 70 L120 150 Z" fill="#f4f1ea" stroke="#d8d2c4" strokeWidth="2" />
          <path d="M40 96 L84 82" stroke={c} strokeWidth="7" />
          {/* 手(自分の動物の色) */}
          <ellipse cx="60" cy="64" rx="28" ry="26" fill={c} />
          <ellipse cx="44" cy="44" rx="9" ry="12" fill={c} />
          <ellipse cx="62" cy="38" rx="9" ry="12" fill={c} />
          {/* ボール */}
          <g className="bb-hand-ball">
            <circle cx="56" cy="34" r="22" fill="#fff" stroke="#ccc" strokeWidth="1.5" />
            <path d="M40 22 Q48 34 40 48 M72 20 Q64 34 72 48" stroke="#d33" strokeWidth="2.2" fill="none" strokeDasharray="3 2" />
            <ellipse cx="42" cy="42" rx="8" ry="10" fill={c} />
            <ellipse cx="70" cy="42" rx="8" ry="10" fill={c} />
          </g>
        </svg>
      </div>
    </>
  );
}

/** バッター視点の手前: 自分の手とバット */
export function BatPov({ animal, swing }: { animal: AnimalId; swing: number }) {
  const c = animalInfo(animal).color;
  return (
    <div className={`bb-batpov ${swing ? 'swing' : ''}`} key={swing}>
      <svg viewBox="0 0 160 260" width="100%">
        {/* バット(根元が手元・先が上) */}
        <path d="M70 200 L62 24 Q66 6 82 8 Q96 12 92 28 L84 200 Z" fill="#d9a35b" stroke="#9c6b2f" strokeWidth="2" />
        <path d="M70 60 Q74 30 80 18" stroke="#fff" strokeOpacity="0.4" strokeWidth="4" fill="none" />
        <rect x="68" y="196" width="18" height="16" rx="4" fill="#5b3a29" />
        {/* 袖 */}
        <path d="M30 270 L50 210 L110 214 L140 270 Z" fill="#f4f1ea" stroke="#d8d2c4" strokeWidth="2" />
        <path d="M44 228 L118 232" stroke={c} strokeWidth="8" />
        {/* 手(自分の動物の色) */}
        <ellipse cx="77" cy="186" rx="22" ry="17" fill={c} />
        <ellipse cx="77" cy="208" rx="24" ry="17" fill={c} />
        <path d="M60 186 L94 186 M58 208 L96 208" stroke="#00000033" strokeWidth="2" />
      </svg>
    </div>
  );
}

/** ピッチャー視点のコース選択(3×3+ボール球) */
export function CourseGrid({ zone, onPick }: { zone: number; onPick: (z: number) => void }) {
  // 5×5 のグリッドに配置: [行, 列, 行の幅, 列の幅]
  const pos: [number, number, number, number][] = [
    [2, 2, 1, 1],
    [2, 3, 1, 1],
    [2, 4, 1, 1],
    [3, 2, 1, 1],
    [3, 3, 1, 1],
    [3, 4, 1, 1],
    [4, 2, 1, 1],
    [4, 3, 1, 1],
    [4, 4, 1, 1],
    [1, 2, 1, 3],
    [5, 2, 1, 3],
    [2, 1, 3, 1],
    [2, 5, 3, 1],
  ];
  return (
    <div className="bb-course">
      {ZONES.map((_, i) => {
        const [r, c, rs, cs] = pos[i];
        return (
          <button
            key={i}
            className={`bb-course-cell ${i >= 9 ? 'ball' : ''} ${zone === i ? 'on' : ''}`}
            style={{ gridRow: `${r} / span ${rs}`, gridColumn: `${c} / span ${cs}` }}
            onPointerDown={(e) => {
              e.preventDefault();
              onPick(i);
            }}
          >
            {i >= 9 ? 'ボール' : ''}
          </button>
        );
      })}
    </div>
  );
}

/** 打球のアニメーション(視点ごとに飛び方が違う) */
export function HitBall({ g, pov, kind, dir, from }: { g: Geo; pov: Pov; kind: Kind; dir: number; from: { x: number; y: number } }) {
  let tx: number;
  let ty: number;
  if (pov === 'pitch') {
    // こちらへ向かってくる/頭上を越えていく
    if (kind === 'hr') [tx, ty] = [180 + dir * 70, -90];
    else if (kind === 'hit') [tx, ty] = [180 + dir * 240, 300];
    else if (kind === 'out') [tx, ty] = [180 + dir * 50, 120];
    else [tx, ty] = [dir < 0 ? -30 : 390, 40];
  } else {
    if (kind === 'hr') [tx, ty] = [180 + dir * 120, 30];
    else if (kind === 'hit') [tx, ty] = [180 + dir * 135, 175];
    else if (kind === 'out') [tx, ty] = [180 + dir * 70, 150];
    else [tx, ty] = [dir < 0 ? -40 : 400, 150];
  }
  const style = {
    left: pctX(g, from.x),
    top: pctY(g, from.y),
    '--dx': `${((tx - from.x) / g.W) * 100}cqw`,
    '--dy': `${((ty - from.y) / g.W) * 100}cqw`,
  } as React.CSSProperties;
  return <div className={`bb-hitball fly-${kind} ${pov === 'pitch' ? 'p' : ''}`} style={style} />;
}

/* ---------- スコアボード ---------- */

function Lamps({ n, max, cls }: { n: number; max: number; cls: string }) {
  return (
    <span className="bb-lamps">
      {Array.from({ length: max }).map((_, i) => (
        <i key={i} className={i < n ? cls : ''} />
      ))}
    </span>
  );
}

export function Scoreboard({ s, players, me }: { s: S; players: PlayerInfo[]; me: string }) {
  const bat = batterOf(s);
  const derby = s.stage === 'derby';
  return (
    <div className="bb-board">
      <div className="bb-board-rows">
        {s.players.map((id, i) => {
          const p = players.find((x) => x.id === id);
          return (
            <div key={id} className={`bb-row ${id === bat ? 'bat' : ''} ${id === me ? 'me' : ''}`}>
              <span className="bb-bat-mark">{id === bat ? '▶' : ''}</span>
              {p && <Avatar animal={p.animal} size={24} />}
              <span className="bb-name">{p?.name ?? '???'}</span>
              {s.mode === 'full' &&
                Array.from({ length: INNINGS }).map((_, k) => {
                  const played = k < s.inning || (k === s.inning && (i <= s.half || s.stage === 'derby'));
                  return (
                    <span key={k} className="bb-cell">
                      {played ? s.runs[id]?.[k] ?? 0 : ''}
                    </span>
                  );
                })}
              {s.mode === 'full' && <b className="bb-cell total">{totalRuns(s, id)}</b>}
              {derby && (
                <span className="bb-derby">
                  <b>{s.derby.hr[id] ?? 0}</b>本
                  <small>
                    {Array.from({ length: s.derby.per }).map((_, k) => (k < (s.derby.done[id] ?? 0) ? '●' : '○'))}
                  </small>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="bb-board-side">
        {derby ? (
          <div className="bb-inning">{s.mode === 'full' ? '延長' : ''}HR競争</div>
        ) : (
          <>
            <div className="bb-inning">
              {s.inning + 1}回{s.half === 0 ? '表' : '裏'}
            </div>
            <div className="bb-bso">
              <span>
                B<Lamps n={s.balls} max={3} cls="b" />
              </span>
              <span>
                S<Lamps n={s.strikes} max={2} cls="s" />
              </span>
              <span>
                O<Lamps n={s.outs} max={2} cls="o" />
              </span>
            </div>
          </>
        )}
      </div>
      {!derby && (
        <div className="bb-diamond">
          <i className={`b2 ${s.runners[1] ? 'on' : ''}`} />
          <i className={`b3 ${s.runners[2] ? 'on' : ''}`} />
          <i className={`b1 ${s.runners[0] ? 'on' : ''}`} />
        </div>
      )}
    </div>
  );
}
