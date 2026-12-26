// Small UI pieces the games use, copied from brain-arcade core (ui/components.tsx, ui/icons.tsx, ui/medals.tsx).
import { useId, useState, type CSSProperties, type SVGProps } from 'react'
import type { MedalTier } from './types'

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

export function Confetti({ colors, count = 60 }: { colors: string[]; count?: number }) {
  // Random once per mount (a lazy initializer, so render stays pure).
  const [pieces] = useState(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: Math.random() * 100,
        dx: (Math.random() - 0.5) * 160,
        rot: (Math.random() - 0.5) * 1440,
        dur: 1.6 + Math.random() * 1.4,
        delay: Math.random() * 0.5,
        color: colors[i % colors.length],
        w: 7 + Math.random() * 6,
        round: Math.random() < 0.3,
      })),
  );
  if (prefersReducedMotion()) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <i
          key={i}
          style={
            {
              left: `${p.left}%`,
              width: p.w,
              height: p.round ? p.w : p.w * 1.5,
              borderRadius: p.round ? '50%' : 3,
              background: p.color,
              '--dx': `${p.dx}px`,
              '--rot': `${p.rot}deg`,
              '--dur': `${p.dur}s`,
              '--delay': `${p.delay}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

export const StarIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...p}>
    <path d="m12 3.2 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.6l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8L12 3.2Z" fill="currentColor" />
  </svg>
)

/** light, mid, dark, edge (text on the coin) per metal. */
const METAL: Record<'bronze' | 'silver' | 'gold', [string, string, string, string]> = {
  bronze: ['#F6C08F', '#CD7F32', '#8A4B1C', '#5E3210'],
  silver: ['#FFFFFF', '#C9D1DB', '#7D8794', '#4B5562'],
  gold: ['#FFF4B0', '#F5C518', '#B07800', '#7A5200'],
}

const TIER_METAL = ['bronze', 'bronze', 'silver', 'gold'] as const

/** A gradient id that is valid inside url(#…) whatever useId returns. */
function useSvgId(): string {
  return 'm' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
}

/**
 * A medal coin. `tier` 0 draws an empty slot (not earned). `shine` sweeps a highlight across the face once
 * (the ceremony); `label` makes it an image for screen readers, otherwise it is decorative.
 */
export function Medal({
  tier,
  size = 28,
  shine = false,
  label,
  className,
  style,
}: {
  tier: MedalTier;
  size?: number;
  shine?: boolean;
  label?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const id = useSvgId();
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const };
  const cls = ['medal', `medal-${tier}`, shine && 'medal-shine', className].filter(Boolean).join(' ');
  if (tier === 0) {
    return (
      <svg className={cls} width={size} height={size} viewBox="0 0 48 48" style={style} {...a11y}>
        <circle cx="24" cy="24" r="20" fill="currentColor" fillOpacity="0.07" stroke="currentColor" strokeOpacity="0.28" strokeWidth="3" strokeDasharray="5 4" />
      </svg>
    );
  }
  const [light, mid, dark, edge] = METAL[TIER_METAL[tier]];
  return (
    <svg className={cls} width={size} height={size} viewBox="0 0 48 48" style={style} {...a11y}>
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset="0.5" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`${id}f`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor={light} />
          <stop offset="0.55" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </radialGradient>
        <clipPath id={`${id}c`}>
          <circle cx="24" cy="24" r="17" />
        </clipPath>
      </defs>
      <circle cx="24" cy="25.5" r="22" fill={edge} opacity="0.35" />
      <circle cx="24" cy="24" r="22" fill={`url(#${id}r)`} />
      <circle cx="24" cy="24" r="17" fill={`url(#${id}f)`} stroke={edge} strokeOpacity="0.35" strokeWidth="1.2" />
      {/* embossed star: shadow, then face */}
      <path d={STAR} transform="translate(0 1)" fill={edge} opacity="0.35" />
      <path d={STAR} fill={light} opacity="0.9" />
      <path d={STAR} fill="none" stroke={dark} strokeOpacity="0.5" strokeWidth="0.8" />
      <g clipPath={`url(#${id}c)`}>
        <g transform="rotate(25 24 24)">
          <rect className="medal-glint" x="-30" y="-6" width="10" height="60" fill="#fff" opacity="0.55" />
        </g>
      </g>
      <ellipse cx="17" cy="13" rx="6" ry="3" fill="#fff" opacity="0.35" transform="rotate(-30 17 13)" />
    </svg>
  );
}

const STAR = 'M24 13.2l3.1 6.4 7 1-5.1 4.9 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-4.9 7-1z';
