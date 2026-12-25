'use client'

import { OUTFITS, type OutfitKey } from './infiOutfits'
import { useWornOutfit } from './outfitStore'
import Shapes from './Shapes'

// Infi, the WLYL Student owl: the same drawing and moods as the Student app (src/components/mascot.tsx there),
// so a child meets one friend in both places. The loops are plain CSS (student-ui.css), which costs no script,
// stops while the page is hidden, and stops under reduced motion.
export type InfiMood = 'idle' | 'wave' | 'happy' | 'cheer' | 'wow' | 'sleepy' | 'think' | 'shy'

const INK = '#1a1430', PURPLE = '#6a4cc0', BELLY = '#8b70db', AMBER = '#f5a623', CORAL = '#ff8a7a'

const BROWS = {
  think: ['M50 60 Q74 50 96 64', 'M104 66 Q126 58 150 66'],
  sleepy: ['M50 66 Q74 62 96 68', 'M104 68 Q126 62 150 66'],
  open: ['M48 64 Q72 50 96 66', 'M104 66 Q128 50 152 64'],
}

function Wing({ side }: { side: 'left' | 'right' }) {
  const x = side === 'left' ? 24 : 142
  return (
    <g className={`infi-wing infi-wing-${side}`}>
      <ellipse cx={x + 17} cy="129" rx="13" ry="27" fill={PURPLE} stroke={INK} strokeWidth="4.5" />
      <path d={`M${x + 9} 138 Q${x + 17} 148 ${x + 25} 138`} stroke={INK} strokeWidth="3" fill="none" strokeLinecap="round" opacity=".35" />
    </g>
  )
}

/** Decorative: whatever Infi reacts to is always said in words next to it. `outfit` shows that one instead of the student's choice. */
export default function Infi({ mood = 'idle', size = 140, className = '', outfit }: { mood?: InfiMood; size?: number; className?: string; outfit?: OutfitKey | null }) {
  const worn = useWornOutfit()
  const wears = OUTFITS.find(o => o.key === (outfit === undefined ? worn : outfit))
  const smiling = mood === 'happy' || mood === 'cheer'
  const [left, right] = BROWS[mood === 'think' || mood === 'sleepy' ? mood : 'open']
  const pupil = mood === 'wow' ? 12 : 9.5
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true" focusable="false" data-mood={mood} data-outfit={wears?.key} data-testid="infi" className={`infi ${className}`}>
      <g className="infi-body">
        {wears?.back && <Shapes of={wears.back} />}
        {mood !== 'shy' && <><Wing side="left" /><Wing side="right" /></>}
        <ellipse cx="82" cy="184" rx="14" ry="7" fill={AMBER} stroke={INK} strokeWidth="4" />
        <ellipse cx="118" cy="184" rx="14" ry="7" fill={AMBER} stroke={INK} strokeWidth="4" />
        <path d="M100 34 C 58 34 42 52 42 96 C 42 146 62 180 100 180 C 138 180 158 146 158 96 C 158 52 142 34 100 34 Z" fill={PURPLE} stroke={INK} strokeWidth="5" />
        <ellipse cx="100" cy="142" rx="36" ry="30" fill={BELLY} />
        {[136, 152].map(y => <path key={y} d={`M84 ${y} Q92 ${y - 6} 100 ${y} Q108 ${y - 6} 116 ${y}`} stroke={INK} strokeWidth="2.5" fill="none" opacity=".3" strokeLinecap="round" />)}
        <ellipse cx="60" cy="122" rx="9" ry="5.5" fill={CORAL} opacity=".75" />
        <ellipse cx="140" cy="122" rx="9" ry="5.5" fill={CORAL} opacity=".75" />
        <path d={mood === 'wow' ? 'M93 114 Q100 108 107 114 Q107 124 100 126 Q93 124 93 114 Z' : 'M91 112 Q100 107 109 112 L100 125 Z'} fill={AMBER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />

        {wears?.head && <Shapes of={wears.head} />}

        {/* The infinity's two loops: left white, right ringed in amber */}
        <g className="infi-eyes">
          <circle cx="72" cy="96" r="25" fill="#fff" stroke={INK} strokeWidth="5" />
          <circle cx="128" cy="96" r="25" fill={AMBER} stroke={INK} strokeWidth="5" />
          <circle cx="128" cy="96" r={smiling ? 15 : 16} fill="#fff" />
          {smiling ? [72, 128].map(x => <path key={x} d={`M${x - 12} 101 Q${x} 86 ${x + 12} 101`} stroke={INK} strokeWidth="6" fill="none" strokeLinecap="round" />) : (
            <g className="infi-pupils">
              {[72, 128].map(x => (
                <g key={x}>
                  <circle cx={x} cy="96" r={pupil} fill={INK} />
                  <circle cx={x - pupil * .3} cy={96 - pupil * .35} r={pupil * .35} fill="#fff" />
                </g>
              ))}
            </g>
          )}
          {mood === 'sleepy' && [47, 103].map(x => <path key={x} d={`M${x} 96 A25 25 0 0 1 ${x + 50} 96 Z`} fill={PURPLE} stroke={INK} strokeWidth="5" strokeLinejoin="round" />)}
        </g>

        {/* The open book's two pages */}
        <g className="infi-brows" fill="none" strokeLinecap="round">
          <path d={left} stroke={INK} strokeWidth="12" /><path d={left} stroke="#fff" strokeWidth="6" />
          <path d={right} stroke={INK} strokeWidth="12" /><path d={right} stroke={AMBER} strokeWidth="6" />
        </g>

        {wears?.front && <Shapes of={wears.front} />}

        {/* Not looking: both wings over the eyes */}
        {mood === 'shy' && (
          <g className="infi-cover">
            <ellipse cx="68" cy="104" rx="17" ry="33" transform="rotate(24 68 104)" fill={PURPLE} stroke={INK} strokeWidth="4.5" />
            <ellipse cx="132" cy="104" rx="17" ry="33" transform="rotate(-24 132 104)" fill={PURPLE} stroke={INK} strokeWidth="4.5" />
          </g>
        )}
      </g>
      {mood === 'sleepy' && <path className="infi-zzz" d="M168 25 H184 L168 41 H184" stroke={INK} strokeWidth="4" fill="none" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  )
}
