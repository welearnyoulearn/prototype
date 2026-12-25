import { Garland } from './FestivalCard'
import type { FestivalLook } from './festivals'

export type SkyTime = 'morning' | 'afternoon' | 'evening' | 'night'

/** The same hours as the Student app's hello. */
export function skyTime(hour = new Date().getHours()): SkyTime {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 17) return 'afternoon'
  if (hour >= 17 && hour < 21) return 'evening'
  return 'night'
}

const INK = '#1b1611'
const STARS = [[6, 30], [15, 58], [24, 20], [35, 44], [47, 16], [55, 52], [64, 26], [72, 60], [90, 62]]

function Cloud({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 90 44" className={`sb-cloud ${className}`}>
      <path d="M20 40 A13 13 0 0 1 20 15 A18 18 0 0 1 53 11 A14 14 0 0 1 72 40 Z" fill="#fffdf7" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
    </svg>
  )
}

/** The strip of sky along the top of the home card: sun and clouds by day, moon and stars after dark. Decorative. */
export default function HomeSky({ time, festival }: { time: SkyTime; festival?: FestivalLook }) {
  const dark = time === 'evening' || time === 'night'
  return (
    <div className="sb-sky" data-time={time} aria-hidden="true" data-testid="student-sky">
      {dark && STARS.map(([x, y], i) => <i key={x} className="sb-star" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * .37}s` }} />)}
      {time === 'night' && <i className="sb-shooting-star" />}
      <svg viewBox="0 0 120 120" className="sb-sky-body">
        {dark
          ? <path d="M78 18 A44 44 0 1 0 102 82 A36 36 0 1 1 78 18 Z" fill="#ffd23f" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
          : <>
              <g className="sb-sun-rays">{Array.from({ length: 10 }, (_, i) => <path key={i} d="M60 20 V5" transform={`rotate(${i * 36} 60 60)`} stroke={INK} strokeWidth="6" strokeLinecap="round" />)}</g>
              <circle cx="60" cy="60" r="32" fill={time === 'morning' ? '#fffdf7' : '#ffd23f'} stroke={INK} strokeWidth="4" />
            </>}
      </svg>
      <Cloud className="sb-cloud-a" /><Cloud className="sb-cloud-b" />
      {festival && <Garland look={festival} count={18} size={24} />}
      <svg viewBox="0 0 400 40" preserveAspectRatio="none" className="sb-hills">
        <path d="M0 40 V24 Q50 2 110 20 T230 18 T330 16 T400 22 V40 Z" fill="var(--sky-hill)" />
        <path d="M0 40 V33 Q70 14 150 30 T300 28 T400 32 V40 Z" fill="var(--sb-night)" />
      </svg>
    </div>
  )
}
