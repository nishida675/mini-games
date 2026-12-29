import { animalInfo, type AnimalId } from '../../lib/animals';
import type { PlayerInfo } from '../../types';
import { Ball, Crowd, DIVE_POSE, Goal, Keeper, Kicker, SideField } from './art';
import { clamp, goalPtG, KICK_G, lerp, mirrorZone, SIDE_G, zoneGoal, type GoalGeom, type Kick, type Outcome, type Zone } from './geom';

/** 1フレーム分の表示に必要な値(View で計算して各視点に渡す) */
export interface Frame {
  t: number;
  cur: Kick;
  playing: boolean;
  kickAt: number | null;
  contactAt: number;
  arriveAt: number;
  feinting: boolean;
  dive: { zone: Zone; at: number } | null;
  outcome: Outcome | null;
  /** 助走の進み具合 0..1 */
  kp: number;
  kpose: 'stand' | 'run' | 'kick' | 'stop';
  kicker?: PlayerInfo;
  keeper?: PlayerInfo;
  mood: (id: string) => 'normal' | 'happy' | 'sad';
  /** キッカーがドラッグ中のねらい(ゴール座標) */
  aim: { x: number; y: number } | null;
  /** キッカーが蹴れる状態(ボールのまわりに目印) */
  canKick: boolean;
  /** キーパーに方向の目印を出す */
  showZones: boolean;
}

type BallPos = { x: number; y: number; r: number; spin: number; op: number };

/** 飛行中・結果後のボール(ゴールを正面から見る視点 = 観戦・キッカー視点) */
function ballFromBehind(f: Frame, g: GoalGeom, r0: number, r1: number): BallPos {
  const { t, cur, contactAt, arriveAt, outcome } = f;
  const S = { x: g.sx, y: g.sy };
  if (cur.kickAt == null || t < contactAt) return { ...S, r: r0, spin: 0, op: 1 };
  const k = (g.gbot - g.gtop) / 24;
  const T = goalPtG(g, cur.shot.x, cur.shot.y);
  const fl = clamp((t - contactAt) / Math.max(1, arriveAt - contactAt), 0, 1);
  const e = 1 - Math.pow(1 - fl, 1.6);
  const arc = Math.sin(fl * Math.PI) * (2 + cur.shot.y * 4) * k;
  let b: BallPos = { x: lerp(S.x, T.x, e), y: lerp(S.y, T.y, e) - arc, r: r0 / (1 + e * (r0 / r1 - 1)), spin: fl * 720, op: 1 };
  if (outcome) {
    const q = clamp((t - cur.judgedAt) / 700, 0, 1);
    const qe = 1 - Math.pow(1 - q, 2);
    const side = cur.shot.x < 0 ? -1 : 1;
    if (outcome === 'goal') b = { x: T.x + side * 1.5 * k * qe, y: T.y - 2.5 * k * qe + (q > 0.5 ? (q - 0.5) * 6 * k : 0), r: r1 * (1 - 0.2 * qe), spin: 720 + q * 90, op: 1 };
    else if (outcome === 'save') b = { x: T.x + side * 14 * k * qe, y: T.y + 26 * k * qe - Math.sin(q * Math.PI) * 8 * k, r: lerp(r1, r1 * 1.5, qe), spin: 720 - q * 400, op: 1 };
    else if (outcome === 'post') b = { x: T.x - side * 10 * k * qe, y: T.y + 20 * k * qe - Math.sin(q * Math.PI) * 6 * k, r: lerp(r1, r1 * 1.4, qe), spin: 720 - q * 500, op: 1 };
    else b = { x: T.x + (T.x - S.x) * 0.6 * qe, y: T.y + (T.y - S.y) * 0.35 * qe, r: r1 * (1 - 0.4 * qe), spin: 720 + q * 300, op: 1 - q };
  }
  return b;
}

/** ゴールの中のキーパー(正面向き) */
function KeeperInGoal({ f, g }: { f: Frame; g: GoalGeom }) {
  if (!f.keeper) return null;
  const sc = (g.gbot - g.gtop) / 24;
  let tr = `translate(${g.gx} ${g.gbot}) scale(${sc})`;
  let pose: 'idle' | 'dive' | 'jump' = 'idle';
  if (f.dive) {
    const p = clamp((f.t - f.dive.at) / 280, 0, 1);
    const dp = DIVE_POSE[f.dive.zone];
    tr = `translate(${g.gx + dp.dx * sc * p} ${g.gbot + dp.dy * sc * p}) rotate(${dp.rot * p}) scale(${sc})`;
    pose = f.dive.zone === 'C' ? 'jump' : 'dive';
  } else if (f.playing) {
    tr = `translate(${g.gx + Math.sin(f.t / 260) * 0.9 * sc} ${g.gbot}) scale(${sc})`;
  }
  return (
    <g transform={tr}>
      <Keeper animal={f.keeper.animal} pose={pose} />
    </g>
  );
}

function AimPreview({ f, g }: { f: Frame; g: GoalGeom }) {
  if (!f.aim) return null;
  const P = goalPtG(g, f.aim.x, f.aim.y);
  const out = Math.abs(f.aim.x) > 1 || f.aim.y > 1;
  const k = (g.gbot - g.gtop) / 24;
  return (
    <g className="pk-aim">
      <line x1={g.sx} y1={g.sy} x2={P.x} y2={P.y} stroke={out ? '#ff6b5a' : '#fff'} strokeWidth={0.8} strokeDasharray="2 2" />
      <circle cx={P.x} cy={P.y} r={3 * k} fill="none" stroke={out ? '#ff6b5a' : '#ffd23f'} strokeWidth={0.9} />
      <circle cx={P.x} cy={P.y} r={0.8 * k} fill={out ? '#ff6b5a' : '#ffd23f'} />
    </g>
  );
}

/* ================= 観戦者(俯瞰) ================= */

export function SideScene({ f }: { f: Frame }) {
  const g = SIDE_G;
  const runFrom = { x: 37, y: 136 };
  const runTo = { x: 45.5, y: 116.5 };
  const kx = lerp(runFrom.x, runTo.x, f.kp);
  const ky = lerp(runFrom.y, runTo.y, f.kp);
  const kScale = lerp(1.08, 1, f.kp);
  const ball = ballFromBehind(f, g, 3.6, 1.9);
  const ballEl = <Ball x={ball.x} y={ball.y} r={ball.r} spin={ball.spin} opacity={ball.op} />;
  return (
    <>
      <Crowd cheer={f.outcome === 'goal'} />
      <SideField />
      <Goal g={g} shake={f.outcome === 'goal'}>
        <KeeperInGoal f={f} g={g} />
      </Goal>
      {ky >= ball.y && ballEl}
      {f.kicker && (
        <g transform={`translate(${kx} ${ky}) scale(${kScale})`}>
          <Kicker animal={f.kicker.animal} pose={f.kpose} step={(f.t - (f.kickAt ?? 0)) / 70} mood={f.mood(f.cur.kicker)} />
          {f.feinting && <FeintMark x={8} y={-36} size={6} />}
        </g>
      )}
      {ky < ball.y && ballEl}
    </>
  );
}

function FeintMark({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight="bold" fill="#ffd23f" stroke="#3a2a20" strokeWidth={size * 0.07}>
      !?
    </text>
  );
}

/* ================= キッカー視点(ボールの真後ろ) ================= */

function KickerField() {
  const stripes = [];
  let y = 32;
  let h = 4;
  for (let i = 0; y < 150; i++) {
    stripes.push(<rect key={i} x={-20} y={y} width={140} height={h} fill={i % 2 ? '#4caf50' : '#43a047'} />);
    y += h;
    h *= 1.2;
  }
  const gb = KICK_G.gbot;
  return (
    <g>
      {stripes}
      <g stroke="#fff" strokeWidth={0.8} fill="none" opacity={0.85}>
        <line x1={-20} y1={gb} x2={120} y2={gb} />
        <path d={`M2 ${gb} L-8 78 L108 78 L98 ${gb}`} />
        <path d="M-30 112 L130 112" opacity={0.5} />
      </g>
    </g>
  );
}

/** 自分の足(手前に見える。ソックスは自分の動物の色) */
function MyLegs({ animal, f }: { animal: AnimalId; f: Frame }) {
  const c = animalInfo(animal).color;
  const step = (f.t - (f.kickAt ?? 0)) / 75;
  let lx = 33;
  let ly = 126;
  let rx = 67;
  let ry = 128;
  let rRot = 0;
  if (f.kpose === 'run') {
    ly += Math.max(0, Math.sin(step)) * 9 - 2;
    ry += Math.max(0, -Math.sin(step)) * 9 - 2;
  } else if (f.kpose === 'kick') {
    // 右足でボールの真後ろを蹴り抜く
    const q = clamp((f.t - f.contactAt + 120) / 380, 0, 1);
    const sw = q < 0.35 ? q / 0.35 : 1;
    const fol = q < 0.35 ? 0 : (q - 0.35) / 0.65;
    rx = lerp(67, 53, sw);
    ry = lerp(128, 123, sw) - fol * 26;
    rRot = -25 * sw;
    ly = 124;
  } else if (f.kpose === 'stop') {
    ly = 121;
    ry = 127;
  }
  const leg = (x: number, y: number, side: 1 | -1, rot: number) => (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <path d={`M${side * 7} 30 L0 2`} stroke={c} strokeWidth={10} strokeLinecap="round" />
      <path d={`M${side * 5.5} 22 L${side * 1.2} 9`} stroke="#fff" strokeWidth={10.5} strokeLinecap="butt" opacity={0.9} />
      <ellipse cx={0} cy={0} rx={6.5} ry={4.6} fill="#222" />
      <path d="M-4 -1 L4 -1" stroke="#fff" strokeWidth={1} opacity={0.8} />
    </g>
  );
  return (
    <g className="pk-mylegs">
      {leg(lx, ly, -1, 0)}
      {leg(rx, ry, 1, rRot)}
    </g>
  );
}

export function KickerScene({ f, me }: { f: Frame; me?: PlayerInfo }) {
  const g = KICK_G;
  // 助走でゴールに近づく(ボールのまわりを中心に少し拡大)、走りで少し揺れる
  const z = 1 + 0.08 * f.kp;
  const bob = f.kpose === 'run' ? Math.sin((f.t - (f.kickAt ?? 0)) / 75) * 1.4 : 0;
  const shake = f.outcome === 'goal' ? shakeOf(f.t - f.cur.judgedAt, 1.2) : { x: 0, y: 0 };
  const ball = ballFromBehind(f, g, 7.5, 2.4);
  const kicked = f.cur.kickAt != null && f.t >= f.contactAt;
  return (
    <>
      <g transform={`translate(${shake.x} ${shake.y + bob}) translate(50 60) scale(${z}) translate(-50 -60)`}>
        <g transform="translate(0 4) scale(1 1.3)">
          <Crowd cheer={f.outcome === 'goal'} />
        </g>
        <KickerField />
        <Goal g={g} shake={f.outcome === 'goal'}>
          <KeeperInGoal f={f} g={g} />
        </Goal>
        <AimPreview f={f} g={g} />
        {!kicked && <ellipse cx={g.sx} cy={g.sy + 7} rx={7} ry={2} fill="#000" opacity={0.18} />}
        {f.canKick && (
          <g className="pk-ball-hint">
            <circle cx={g.sx} cy={g.sy} r={11} fill="none" stroke="#ffd23f" strokeWidth={1} />
            <text x={g.sx} y={g.sy - 13} textAnchor="middle" fontSize={4.5} fill="#fff" fontWeight="bold">
              ↑ ゴールへはらう
            </text>
          </g>
        )}
        {kicked && <Ball x={ball.x} y={ball.y} r={ball.r} spin={ball.spin} opacity={ball.op} />}
      </g>
      {/* ボールが足元にある間は足より奥 */}
      {!kicked && (
        <g transform={`translate(0 ${bob}) translate(50 60) scale(${z}) translate(-50 -60)`}>
          <Ball x={g.sx} y={g.sy} r={7.5} spin={0} />
        </g>
      )}
      {me && <MyLegs animal={me.animal} f={f} />}
      {f.feinting && <FeintMark x={58} y={110} size={9} />}
    </>
  );
}

/* ================= キーパー視点(ゴールマウスから) ================= */

/**
 * キーパー視点のカメラ(単位: m)。横 X は画面の右が正(= キッカーから見て左)、高さ Y、奥行き z はゴールラインから前方。
 * ゴールは画面より広く(ポストは画面の外)、奥のキッカーは自然な遠近で見える画角にしている。
 */
const CAM = { f: 131, back: 4.1, eye: 1.25, horizon: 50 };
/** ボールは小さすぎると見えないので少し大きめに描く */
const BALL_R = 0.11 * 1.8;

function proj(X: number, Y: number, z: number) {
  const d = Math.max(0.6, z + CAM.back);
  const s = CAM.f / d;
  return { x: 50 + X * s, y: CAM.horizon + (CAM.eye - Y) * s, s };
}
/** ゴール座標(キッカーから見た x) → キーパー視点の横位置(m) */
const latOf = (gx: number) => -gx * 3.66;

function KeeperField() {
  const bands = [];
  // 奥から手前へ芝の縞を描く
  const zs = [70, 50, 40, 32, 26, 21, 17, 14, 11.5, 9.5, 7.5, 5.8, 4.3, 3, 1.8, 0.8, 0, -1, -2.2, -3.5];
  for (let i = 0; i < zs.length - 1; i++) {
    const a = proj(0, 0, zs[i]).y;
    const b = proj(0, 0, zs[i + 1]).y;
    const inGoal = zs[i] <= 0;
    bands.push(<rect key={i} x={-260} y={a} width={620} height={b - a + 0.3} fill={inGoal ? (i % 2 ? '#3b8f3f' : '#36873a') : i % 2 ? '#4caf50' : '#43a047'} />);
  }
  const L = (X: number, z: number) => {
    const p = proj(X, 0, z);
    return `${p.x} ${p.y}`;
  };
  const stand = proj(0, 0, 45).y;
  return (
    <g>
      <rect x={-260} y={-60} width={620} height={stand + 60} fill="#8fd0ff" />
      {[-200, -100, 0, 100, 200].map((x) => (
        <g key={x} transform={`translate(${x} ${stand - 22})`}>
          <Crowd cheer={false} />
        </g>
      ))}
      {bands}
      <g stroke="#fff" strokeWidth={0.6} fill="none" opacity={0.9}>
        {/* ペナルティエリア */}
        <path d={`M${L(-20.16, 16.5)} L${L(20.16, 16.5)}`} />
        <path d={`M${L(-20.16, 16.5)} L${L(-20.16, 0)} M${L(20.16, 16.5)} L${L(20.16, 0)}`} />
        {/* ゴールエリア */}
        <path d={`M${L(-9.16, 5.5)} L${L(9.16, 5.5)} M${L(-9.16, 5.5)} L${L(-9.16, 0)} M${L(9.16, 5.5)} L${L(9.16, 0)}`} strokeWidth={0.8} />
        {/* ゴールライン */}
        <path d={`M${L(-40, 0)} L${L(40, 0)}`} strokeWidth={1.2} />
      </g>
      {(() => {
        const p = proj(0, 0, 11);
        return <ellipse cx={p.x} cy={p.y + 0.2} rx={0.25 * p.s} ry={0.07 * p.s} fill="#fff" />;
      })()}
    </g>
  );
}

/** ゴールの枠(ゴールライン上。左右のポストは普段は画面の外) */
function GoalFrame() {
  const w = 0.12;
  const tl = proj(-3.66 - w, 2.44 + w, 0);
  const br = proj(3.66 + w, 0, 0);
  const t = w * tl.s;
  return (
    <g fill="#fff" stroke="#c9d1d6" strokeWidth={0.4}>
      <rect x={tl.x} y={tl.y} width={t} height={br.y - tl.y} />
      <rect x={br.x - t} y={tl.y} width={t} height={br.y - tl.y} />
      <rect x={tl.x} y={tl.y} width={br.x - tl.x} height={t} />
    </g>
  );
}

/** キーパー視点のボール(m 単位の位置) */
function ballWorld(f: Frame): { X: number; Y: number; z: number; spin: number; op: number } {
  const { t, cur, contactAt, arriveAt, outcome } = f;
  if (cur.kickAt == null || t < contactAt) return { X: 0, Y: 0.11, z: 11, spin: 0, op: 1 };
  const Xt = latOf(cur.shot.x);
  const Yt = cur.shot.y * 2.44;
  const fl = clamp((t - contactAt) / Math.max(1, arriveAt - contactAt), 0, 1);
  const arc = Math.sin(fl * Math.PI) * 0.4;
  let b = { X: Xt * fl, Y: lerp(0.11, Yt, fl) + arc, z: lerp(11, 0, fl), spin: fl * 900, op: 1 };
  if (outcome) {
    const q = clamp((t - cur.judgedAt) / 650, 0, 1);
    const qe = 1 - Math.pow(1 - q, 2);
    const sx = Xt < 0 ? -1 : 1;
    if (outcome === 'goal') b = { X: Xt * (1 + 0.15 * qe), Y: Yt + 0.1 * qe, z: lerp(0, -2.9, qe), spin: 900 + q * 200, op: 1 - q * q };
    else if (outcome === 'save') b = { X: Xt + sx * 2.5 * qe, Y: Yt + 2.2 * qe - (q > 0.6 ? (q - 0.6) * 3 : 0), z: lerp(0, 2.5, qe), spin: 900 - q * 600, op: 1 };
    else if (outcome === 'post') b = { X: lerp(Xt, sx * 2.2, qe), Y: Yt * (1 - 0.6 * qe), z: lerp(0, 4.5, qe), spin: 900 - q * 700, op: 1 };
    else b = { X: Xt * (1 + 0.5 * qe), Y: Yt + 0.6 * qe, z: lerp(0, -2.9, qe), spin: 900, op: 1 - qe };
  }
  return b;
}

function Glove({ x, y, s, side, color, rot }: { x: number; y: number; s: number; side: 1 | -1; color: string; rot: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s * side} ${s})`}>
      {/* 腕 */}
      <path d="M-1 10 L-9 44" stroke={color} strokeWidth={9} strokeLinecap="round" />
      <rect x={-6.5} y={4} width={13} height={6} rx={2} fill="#fff" />
      {/* 手のひら・指 */}
      <rect x={-7} y={-8} width={14} height={14} rx={5} fill={color} stroke="#2a1d14" strokeWidth={0.6} />
      {[-5, -1.7, 1.6, 4.9].map((fx, i) => (
        <rect key={i} x={fx - 1.6} y={-15 + Math.abs(i - 1.5) * 1.2} width={3.2} height={10} rx={1.6} fill={color} stroke="#2a1d14" strokeWidth={0.5} />
      ))}
      <rect x={-11} y={-4} width={5} height={9} rx={2.5} fill={color} stroke="#2a1d14" strokeWidth={0.5} transform="rotate(-25 -8 0)" />
      <rect x={-5} y={-3} width={10} height={6} rx={2} fill="#fff" opacity={0.5} />
    </g>
  );
}

function shakeOf(dt: number, amp: number) {
  if (dt < 0 || dt > 600) return { x: 0, y: 0 };
  const a = amp * (1 - dt / 600);
  return { x: Math.sin(dt / 17) * a, y: Math.cos(dt / 23) * a };
}

/** 奥(11m先)から手前へ飛んでくるボール */

export function KeeperScene({ f, me }: { f: Frame; me?: PlayerInfo }) {
  const color = me ? animalInfo(me.animal).color : '#ff8c1a';
  // ダイブの向き(画面上): ゴール座標を左右反転
  let p = 0;
  let screenZone: Zone | null = null;
  if (f.dive) {
    p = clamp((f.t - f.dive.at) / 260, 0, 1);
    screenZone = mirrorZone(f.dive.zone);
  }
  const side = screenZone ? (screenZone[0] === 'L' ? -1 : screenZone[0] === 'R' ? 1 : 0) : 0;
  const high = screenZone ? screenZone[1] === 'H' : false;

  // カメラの横の向き: 蹴った後はボールの方を目で追い、ダイブするとその方向へ大きく流れる(端のポストが見えてくる)
  const shotKnown = f.cur.kickAt != null && f.t >= f.contactAt;
  const fl = shotKnown ? clamp((f.t - f.contactAt) / Math.max(1, f.arriveAt - f.contactAt), 0, 1) : 0;
  const ballLat = shotKnown ? latOf(f.cur.shot.x) * proj(0, 0, 0).s : 0;
  let pan = -ballLat * 0.7 * (1 - Math.pow(1 - fl, 2));
  let lift = 0;
  if (f.dive && screenZone) {
    const zg = zoneGoal(f.dive.zone);
    const zLat = latOf(zg.x) * proj(0, 0, 0).s;
    pan = lerp(pan, -zLat * 0.95 + pan * 0.2, p);
    lift = (screenZone === 'C' ? 10 : high ? 8 : -6) * p;
  }
  pan = clamp(pan, -100, 100);
  const tilt = side * -10 * p;
  let sh = { x: 0, y: 0 };
  if (f.outcome === 'goal') sh = shakeOf(f.t - f.cur.judgedAt, 3.2);
  else if (f.outcome === 'save') sh = shakeOf(f.t - f.cur.judgedAt, 1.6);
  else if (f.outcome === 'post') sh = shakeOf(f.t - f.cur.judgedAt - 80, 2.2);

  const bw = ballWorld(f);
  const bp = proj(bw.X, bw.Y, bw.z);
  const ball = { x: bp.x, y: bp.y, r: BALL_R * bp.s };

  // キッカーの助走(スポットの斜め後ろからボールへ)
  const kz = lerp(13.6, 11.5, f.kp);
  const kX = lerp(-1.9, -0.45, f.kp);
  const kpj = proj(kX, 0, kz);
  const ks = (1.6 * 1.25 * kpj.s) / 36;

  // 世界の点 → 画面の点(カメラの揺れ・上下・傾き・横の流れを反映)
  const rad = (tilt * Math.PI) / 180;
  const toScreen = (q: { x: number; y: number }) => {
    const x = q.x + pan - 50;
    const y = q.y - 90;
    return { x: 50 + x * Math.cos(rad) - y * Math.sin(rad) + sh.x, y: 90 + x * Math.sin(rad) + y * Math.cos(rad) + sh.y + lift };
  };

  // グローブ: 待機は左右、ダイブでゾーンの中心へ伸びる。セーブしたらボールへ
  const sway = f.playing && !f.dive ? Math.sin(f.t / 260) * 1.5 : 0;
  let L = { x: 20 + sway, y: 114, rot: -12 };
  let R = { x: 80 + sway, y: 114, rot: 12 };
  if (f.dive && screenZone) {
    const zg = zoneGoal(f.dive.zone);
    let T = toScreen(proj(latOf(zg.x), zg.y * 2.44, 0));
    T = { x: T.x + side * 6, y: T.y };
    if (f.outcome === 'save') {
      const B = toScreen(proj(latOf(f.cur.shot.x), f.cur.shot.y * 2.44, 0));
      const q = clamp((f.t - f.cur.judgedAt + 150) / 150, 0, 1);
      T = { x: lerp(T.x, B.x, q), y: lerp(T.y, B.y, q) };
    }
    const spread = screenZone === 'C' ? 14 : 9;
    L = { x: lerp(L.x, T.x - spread, p), y: lerp(L.y, T.y + side * 3 + 6, p), rot: lerp(L.rot, side * 20 - 8, p) };
    R = { x: lerp(R.x, T.x + spread, p), y: lerp(R.y, T.y - side * 3 + 6, p), rot: lerp(R.rot, side * 20 + 8, p) };
  }
  const gloveScale = f.dive ? lerp(1, 0.85, p) : 1;
  const nearBall = bw.z < 3;

  return (
    <>
      <g transform={`translate(${sh.x} ${sh.y + lift}) rotate(${tilt} 50 90) translate(${pan} 0)`}>
        <KeeperField />
        {f.kicker && (
          <g transform={`translate(${kpj.x} ${kpj.y}) scale(${ks})`}>
            <Kicker animal={f.kicker.animal} pose={f.kpose} step={(f.t - (f.kickAt ?? 0)) / 70} mood={f.mood(f.cur.kicker)} />
            {f.feinting && <FeintMark x={7} y={-38} size={12} />}
          </g>
        )}
        {!nearBall && <Ball x={ball.x} y={ball.y} r={ball.r} spin={bw.spin} opacity={bw.op} />}
        <GoalFrame />
        {nearBall && <Ball x={ball.x} y={ball.y} r={ball.r} spin={bw.spin} opacity={bw.op} />}
        {f.outcome === 'save' && f.t - f.cur.judgedAt < 400 && (
          <g transform={`translate(${proj(latOf(f.cur.shot.x), f.cur.shot.y * 2.44, 0).x} ${proj(latOf(f.cur.shot.x), f.cur.shot.y * 2.44, 0).y})`}>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
              <line key={a} x1={0} y1={-10} x2={0} y2={-18} stroke="#ffd23f" strokeWidth={2} strokeLinecap="round" transform={`rotate(${a})`} />
            ))}
          </g>
        )}
      </g>
      {/* ゴールを決められた: 後ろのネットが目の前に */}
      {f.outcome === 'goal' && <NetFlash dt={f.t - f.cur.judgedAt} />}
      {/* ダイブ方向の目印(画面に固定) */}
      {f.playing && !f.dive && (
        <g className="pk-zones" fill="#fff" stroke="#1b3a22" strokeWidth={0.5} fontSize={12} fontWeight="bold" textAnchor="middle" opacity={f.showZones ? 0.75 : 0.35}>
          <text x={14} y={42}>↖</text>
          <text x={14} y={96}>↙</text>
          <text x={50} y={30}>↑</text>
          <text x={86} y={42}>↗</text>
          <text x={86} y={96}>↘</text>
        </g>
      )}
      <Glove x={L.x} y={L.y} s={gloveScale} side={1} color={color} rot={L.rot} />
      <Glove x={R.x} y={R.y} s={gloveScale} side={-1} color={color} rot={R.rot} />
    </>
  );
}

function NetFlash({ dt }: { dt: number }) {
  const op = dt < 0 ? 0 : dt < 150 ? dt / 150 : Math.max(0, 1 - (dt - 150) / 1400);
  const lines = [];
  for (let x = -10; x <= 110; x += 7) lines.push(<line key={`v${x}`} x1={x} y1={0} x2={x + 4} y2={140} />);
  for (let y = -5; y <= 145; y += 7) lines.push(<line key={`h${y}`} x1={0} y1={y} x2={100} y2={y + 3} />);
  return (
    <g stroke="#ffffff" strokeWidth={0.8} opacity={op * 0.7} pointerEvents="none">
      <rect x={0} y={0} width={100} height={140} fill="#000" opacity={0.15} stroke="none" />
      {lines}
    </g>
  );
}
