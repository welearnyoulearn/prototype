/**
 * The 20 card glyphs (GDD Appendix A). Index order is part of the daily-board contract: never reorder.
 * Glyph g is drawn in COLOURS[g % 10]; g and g + 10 share a colour but have very different silhouettes,
 * so shape alone tells every pair apart (colour is only a shortcut; palette checked for colour-blindness).
 * No glyph is a cross: a red or crimson cross on a white card reads as the protected Red Cross emblem.
 */
import { memo, type ReactNode } from 'react';

/** v2 palette (CVD-checked, ≥ 3.6:1 on white). */
export const COLOURS = ['#DE3453', '#B33302', '#A68300', '#1E7A42', '#1E8CC6', '#2C66D6', '#4B22E6', '#D53F8C', '#97176F', '#343A40'];

/** English ids; the translated names are strings `glyph.<id>`. */
export const GLYPH_IDS = [
  'heart',
  'sun',
  'star',
  'leaf',
  'ring',
  'drop',
  'moon',
  'clover',
  'house',
  'dot',
  'bell',
  'square',
  'bolt',
  'triangle',
  'fish',
  'cloud',
  'note',
  'crown',
  'hourglass',
  'diamond',
] as const;

const SUN_RAYS: Array<[number, number, number, number]> = [
  [80, 50, 92, 50],
  [71.2, 71.2, 79.7, 79.7],
  [50, 80, 50, 92],
  [28.8, 71.2, 20.3, 79.7],
  [20, 50, 8, 50],
  [28.8, 28.8, 20.3, 20.3],
  [50, 20, 50, 8],
  [71.2, 28.8, 79.7, 20.3],
];

function shape(g: number, c: string): ReactNode {
  const poly = (points: string) => <polygon points={points} stroke={c} strokeWidth={6} strokeLinejoin="round" />;
  switch (g) {
    case 0:
      return <path d="M50 88 C22 68 8 52 8 34 C8 20 19 10 32 10 C40 10 46 14 50 21 C54 14 60 10 68 10 C81 10 92 20 92 34 C92 52 78 68 50 88 Z" />;
    case 1:
      return (
        <>
          <circle cx="50" cy="50" r="22" />
          <g stroke={c} strokeWidth={9} strokeLinecap="round">
            {SUN_RAYS.map(([x1, y1, x2, y2], i) => (
              <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
            ))}
          </g>
        </>
      );
    case 2:
      return poly('50,11 60.6,39.4 90.9,40.7 67.1,59.6 75.3,88.8 50,72 24.7,88.8 32.9,59.6 9.1,40.7 39.4,39.4');
    case 3:
      return (
        <>
          <path d="M12 88 C12 44 40 12 90 10 C88 60 56 88 12 88 Z" />
          <path d="M24 76 L72 28" stroke="#fff" strokeWidth={5} strokeLinecap="round" />
        </>
      );
    case 4:
      return <path fillRule="evenodd" d="M50 12 A38 38 0 1 1 49.99 12 Z M50 32 A18 18 0 1 0 50.01 32 Z" />;
    case 5:
      return <path d="M50 6 C50 6 16 46 16 64 C16 82 31 94 50 94 C69 94 84 82 84 64 C84 46 50 6 50 6 Z" />;
    case 6:
      return <path d="M42.3 16 A38 38 0 1 0 80.9 63.2 A31 31 0 0 1 42.3 16 Z" />;
    case 7:
      return (
        <>
          <circle cx="50" cy="28" r="19" />
          <circle cx="72" cy="50" r="19" />
          <circle cx="50" cy="72" r="19" />
          <circle cx="28" cy="50" r="19" />
          <circle cx="50" cy="50" r="14" />
        </>
      );
    case 8:
      return poly('50,10 92,46 80,46 80,90 20,90 20,46 8,46');
    case 9:
      return <circle cx="50" cy="50" r="36" />;
    case 10:
      // Was a plus until v3: a red "+" on a white card reads as the protected Red Cross emblem.
      return (
        <>
          <path d="M50 8 C30 8 22 24 22 44 V62 L12 76 H88 L78 62 V44 C78 24 70 8 50 8 Z" />
          <circle cx="50" cy="86" r="9" />
        </>
      );
    case 11:
      return <rect x="14" y="14" width="72" height="72" rx="14" />;
    case 12:
      return poly('60,6 18,56 46,56 38,94 84,40 56,40 70,6');
    case 13:
      return poly('50,12 92,86 8,86');
    case 14:
      return (
        <>
          <ellipse cx="42" cy="50" rx="32" ry="22" />
          {poly('64,50 94,28 94,72')}
          <circle cx="28" cy="45" r="5" fill="#fff" />
        </>
      );
    case 15:
      return (
        <>
          <circle cx="34" cy="56" r="20" />
          <circle cx="56" cy="44" r="26" />
          <circle cx="74" cy="60" r="16" />
          <rect x="14" y="56" width="76" height="24" rx="12" />
        </>
      );
    case 16:
      return (
        <>
          <circle cx="32" cy="74" r="16" />
          <rect x="38" y="12" width="11" height="64" rx="3" />
          <path d="M45 12 C60 16 78 22 82 42 C72 34 60 32 45 32 Z" />
        </>
      );
    case 17:
      return poly('10,80 10,26 32,50 50,18 68,50 90,26 90,80');
    case 18:
      return poly('14,10 86,10 56,50 86,90 14,90 44,50');
    default:
      return poly('50,6 92,50 50,94 8,50');
  }
}

export const Glyph = memo(function Glyph({ g, size }: { g: number; size: number }) {
  const c = COLOURS[g % COLOURS.length] as string;
  return (
    <svg className="fp-glyph" width={size} height={size} viewBox="0 0 100 100" fill={c} aria-hidden="true" focusable="false">
      {shape(g, c)}
    </svg>
  );
});

/** Levels: the key pair's face (a gold key; the bow's hole and the bit's teeth make it read without colour). */
export const KeyFace = memo(function KeyFace({ size }: { size: number }) {
  return (
    <svg className="fp-glyph fp-keyface" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <path
        fill="#C98A00"
        fillRule="evenodd"
        d="M30 14a22 22 0 1 1 0 44 22 22 0 0 1 0-44Zm0 12a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z"
      />
      <path fill="#C98A00" d="M48 31h40a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-4v14h-11V45h-6v10H56V45h-8Z" />
      <path fill="#FFE08A" opacity="0.7" d="M17 26a16 16 0 0 1 12-7v5a11 11 0 0 0-8 5Z" />
    </svg>
  );
});

/** Levels: the joker's face (a jester's star in four colours: it goes with anything). */
export const JokerFace = memo(function JokerFace({ size }: { size: number }) {
  return (
    <svg className="fp-glyph fp-jokerface" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <path fill="#4B22E6" d="M50 50 50 4 61 39Z" />
      <path fill="#DE3453" d="M50 50 96 50 61 61Z" />
      <path fill="#1E7A42" d="M50 50 50 96 39 61Z" />
      <path fill="#C98A00" d="M50 50 4 50 39 39Z" />
      <path fill="#2C66D6" d="M50 50 61 39 96 50Z" />
      <path fill="#D53F8C" d="M50 50 61 61 50 96Z" />
      <path fill="#B33302" d="M50 50 39 61 4 50Z" />
      <path fill="#1E8CC6" d="M50 50 39 39 50 4Z" />
      <circle cx="50" cy="50" r="11" fill="#fff" stroke="#2D2424" strokeWidth="4" />
    </svg>
  );
});

/** Levels: the padlock on a locked card's back (round body + shackle: a shape cue, not only colour). */
export function Padlock({ size }: { size: number }) {
  return (
    <svg className="fp-padlock" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <circle cx="20" cy="20" r="19" fill="#2D2424" opacity="0.28" />
      <path d="M13 18v-4a7 7 0 0 1 14 0v4" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
      <rect x="10" y="17" width="20" height="15" rx="4" fill="#FFC53D" stroke="#fff" strokeWidth="2" />
      <circle cx="20" cy="24" r="2.4" fill="#5A3D00" />
      <path d="M20 25v3.5" stroke="#5A3D00" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
