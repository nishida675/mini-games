import { animalInfo, type AnimalId } from '../lib/animals';

export type Mood = 'normal' | 'happy' | 'sad';

const DARK = '#3a2a20';

/** 動物キャラ(SVG)。丸っこい顔だけのシンプルなデザイン */
export function Avatar({ animal, mood = 'normal', size = 48, className }: { animal: AnimalId; mood?: Mood; size?: number; className?: string }) {
  const c = animalInfo(animal).color;
  let head = c;
  let ears: React.ReactNode = null;
  let extra: React.ReactNode = null;
  let muzzle: React.ReactNode = null;
  let eyeColor = DARK;

  switch (animal) {
    case 'bear':
      ears = (
        <>
          <circle cx="24" cy="28" r="13" fill={c} />
          <circle cx="76" cy="28" r="13" fill={c} />
          <circle cx="24" cy="28" r="7" fill="#e3b58c" />
          <circle cx="76" cy="28" r="7" fill="#e3b58c" />
        </>
      );
      muzzle = <ellipse cx="50" cy="68" rx="15" ry="11" fill="#e8c39e" />;
      break;
    case 'rabbit':
      head = '#fff3f7';
      ears = (
        <>
          <ellipse cx="35" cy="20" rx="9" ry="22" fill="#fff3f7" />
          <ellipse cx="65" cy="20" rx="9" ry="22" fill="#fff3f7" />
          <ellipse cx="35" cy="22" rx="4.5" ry="16" fill={c} />
          <ellipse cx="65" cy="22" rx="4.5" ry="16" fill={c} />
        </>
      );
      extra = (
        <>
          <circle cx="30" cy="66" r="6" fill={c} opacity="0.5" />
          <circle cx="70" cy="66" r="6" fill={c} opacity="0.5" />
        </>
      );
      break;
    case 'cat':
      ears = (
        <>
          <path d="M18 40 L22 10 L44 26 Z" fill={c} />
          <path d="M82 40 L78 10 L56 26 Z" fill={c} />
          <path d="M24 34 L26 18 L37 27 Z" fill="#ffd3a3" />
          <path d="M76 34 L74 18 L63 27 Z" fill="#ffd3a3" />
        </>
      );
      extra = (
        <g stroke={DARK} strokeWidth="1.5" strokeLinecap="round">
          <line x1="12" y1="62" x2="30" y2="64" />
          <line x1="12" y1="70" x2="30" y2="68" />
          <line x1="88" y1="62" x2="70" y2="64" />
          <line x1="88" y1="70" x2="70" y2="68" />
        </g>
      );
      break;
    case 'dog':
      ears = (
        <>
          <ellipse cx="18" cy="48" rx="10" ry="20" fill="#9c6b2f" transform="rotate(15 18 48)" />
          <ellipse cx="82" cy="48" rx="10" ry="20" fill="#9c6b2f" transform="rotate(-15 82 48)" />
        </>
      );
      muzzle = <ellipse cx="50" cy="68" rx="14" ry="10" fill="#fff1c9" />;
      break;
    case 'penguin':
      head = '#24476b';
      extra = <ellipse cx="50" cy="60" rx="25" ry="24" fill="#fff" />;
      muzzle = <path d="M42 66 L58 66 L50 75 Z" fill="#f7a531" />;
      break;
    case 'fox':
      ears = (
        <>
          <path d="M16 44 L20 6 L46 26 Z" fill={c} />
          <path d="M84 44 L80 6 L54 26 Z" fill={c} />
          <path d="M22 36 L24 16 L37 26 Z" fill={DARK} opacity="0.7" />
          <path d="M78 36 L76 16 L63 26 Z" fill={DARK} opacity="0.7" />
        </>
      );
      extra = <path d="M16 58 Q34 92 50 72 Q66 92 84 58 Q70 76 50 66 Q30 76 16 58 Z" fill="#fff" />;
      break;
    case 'panda':
      head = '#ffffff';
      ears = (
        <>
          <circle cx="24" cy="28" r="12" fill="#222" />
          <circle cx="76" cy="28" r="12" fill="#222" />
        </>
      );
      extra = (
        <>
          <ellipse cx="36" cy="54" rx="9" ry="11" fill="#222" transform="rotate(-25 36 54)" />
          <ellipse cx="64" cy="54" rx="9" ry="11" fill="#222" transform="rotate(25 64 54)" />
          <circle cx="50" cy="94" r="0" />
        </>
      );
      eyeColor = '#fff';
      break;
    case 'frog':
      ears = (
        <>
          <circle cx="30" cy="26" r="14" fill={c} />
          <circle cx="70" cy="26" r="14" fill={c} />
          <circle cx="30" cy="26" r="9" fill="#fff" />
          <circle cx="70" cy="26" r="9" fill="#fff" />
        </>
      );
      extra = (
        <>
          <circle cx="24" cy="66" r="5" fill="#ff8fa3" opacity="0.6" />
          <circle cx="76" cy="66" r="5" fill="#ff8fa3" opacity="0.6" />
        </>
      );
      break;
  }

  // 目(かえるは頭の上の大きな目に描く)
  const eyeY = animal === 'frog' ? 27 : 54;
  const eyeX = animal === 'frog' ? [30, 70] : [36, 64];
  let eyes: React.ReactNode;
  if (mood === 'happy') {
    eyes = eyeX.map((x) => <path key={x} d={`M${x - 5} ${eyeY + 2} Q${x} ${eyeY - 5} ${x + 5} ${eyeY + 2}`} stroke={eyeColor} strokeWidth="3" fill="none" strokeLinecap="round" />);
  } else {
    eyes = eyeX.map((x) => <circle key={x} cx={x} cy={eyeY} r="4.5" fill={eyeColor} />);
  }
  const mouthY = animal === 'penguin' ? 80 : 74;
  let mouth: React.ReactNode;
  if (mood === 'happy') mouth = <path d={`M42 ${mouthY - 2} Q50 ${mouthY + 10} 58 ${mouthY - 2} Z`} fill="#c0392b" />;
  else if (mood === 'sad') mouth = <path d={`M43 ${mouthY + 4} Q50 ${mouthY - 3} 57 ${mouthY + 4}`} stroke={DARK} strokeWidth="2.5" fill="none" strokeLinecap="round" />;
  else mouth = <path d={`M44 ${mouthY} Q50 ${mouthY + 5} 56 ${mouthY}`} stroke={DARK} strokeWidth="2.5" fill="none" strokeLinecap="round" />;

  const nose = animal === 'penguin' ? null : <ellipse cx="50" cy={animal === 'frog' ? 62 : 64} rx={animal === 'frog' ? 2 : 4.5} ry={animal === 'frog' ? 1.5 : 3.2} fill={DARK} />;

  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" aria-label={animalInfo(animal).name}>
      {ears}
      <circle cx="50" cy="58" r="36" fill={head} stroke={animal === 'panda' || animal === 'rabbit' ? '#ddd' : 'none'} strokeWidth="2" />
      {extra}
      {muzzle}
      {eyes}
      {nose}
      {mouth}
      {mood === 'sad' && <ellipse cx="66" cy="64" rx="2.5" ry="4" fill="#5dade2" />}
    </svg>
  );
}
