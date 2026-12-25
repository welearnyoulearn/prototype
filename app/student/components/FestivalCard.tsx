'use client'

import { useEffect, useState } from 'react'
import { todayIST } from '@/lib/attendanceRules'
import { readJson } from '@/lib/network/readJson'
import { celebrate } from './celebrate'
import { FESTIVAL_PIECES, festivalFor, type Festival, type FestivalLook } from './festivals'
import Infi from './Infi'
import Shapes from './Shapes'
import type { Tone } from './stickers'

const TONE: Record<FestivalLook, Tone> = { lamps: 'violet', colours: 'pink', kites: 'blue', snow: 'mint', moon: 'violet', tricolour: 'orange', flowers: 'yellow', party: 'coral' }

/** Today's festival: the school's calendar when the school uses it, and the days whose date never changes. */
export function useFestival(calendarOn: boolean): Festival | null {
  const [festival, setFestival] = useState<Festival | null>(null)
  useEffect(() => {
    let live = true
    const today = todayIST()
    const show = (events: Parameters<typeof festivalFor>[1]) => { if (live) setFestival(festivalFor(today, events)) }
    void (calendarOn ? fetch(`/api/school-calendar?from=${today}&to=${today}`).then(readJson).then(d => show(d?.events ?? [])) : Promise.reject(new Error('off'))).catch(() => show([]))
    return () => { live = false }
  }, [calendarOn])
  return festival
}

function Piece({ look, n, size }: { look: FestivalLook; n: number; size: number }) {
  const pieces = FESTIVAL_PIECES[look]
  return <svg viewBox="0 0 40 56" width={size} height={size * 1.4}><Shapes of={pieces[n % pieces.length]} /></svg>
}

/** A string of festival decorations along a top edge. Decorative. */
export function Garland({ look, count, size }: { look: FestivalLook; count: number; size: number }) {
  return (
    <div className="sb-garland" aria-hidden="true" data-testid={`garland-${look}`}>
      {Array.from({ length: count }, (_, i) => <span key={i} style={{ animationDelay: `${(i % 5) * -.7}s` }}><Piece look={look} n={i} size={size} /></span>)}
    </div>
  )
}

export default function FestivalCard({ festival }: { festival: Festival }) {
  return (
    <section className="sb-card sb-festival" data-tone={TONE[festival.look]} data-testid="festival-card" data-festival={festival.key}>
      <Garland look={festival.look} count={14} size={34} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 pb-5">
        <Infi mood="cheer" size={104} />
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="sb-display text-3xl">{festival.title}</h2>
          <p className="mt-1 text-sm font-semibold">{festival.line}</p>
        </div>
        <button type="button" className="sb-btn" data-tone="yellow" onClick={() => celebrate(festival.title)} data-testid="festival-celebrate">Celebrate! 🎉</button>
      </div>
    </section>
  )
}
