import type { Shape } from './infiOutfits'

/** Paints the shared drawings (infiOutfits.ts, festivals.ts) inside an svg. */
export default function Shapes({ of }: { of: Shape[] }) {
  return of.map((s, i) => (
    <path key={i} d={s.d} fill={s.fill ?? 'none'} stroke={s.line === 0 ? 'none' : s.stroke ?? '#1a1430'} strokeWidth={s.line ?? 4}
      strokeLinejoin="round" strokeLinecap="round" opacity={s.opacity} />
  ))
}
