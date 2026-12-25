'use client'

import { useEffect, useRef } from 'react'
import Infi from './Infi'
import PlaySticker from './PlaySticker'
import { Sticker } from './stickers'
import { mapStops } from './studentFun'

const STEP = 150, FIRST = 90, HIGH = 104, LOW = 160
const at = (i: number) => ({ x: FIRST + i * STEP, y: i % 2 ? LOW : HIGH })

/** A smooth trail through stops 0…last. */
function trail(last: number) {
  let d = `M${at(0).x - 60} ${HIGH + 30} Q${at(0).x - 30} ${HIGH} ${at(0).x} ${at(0).y}`
  for (let i = 1; i <= last; i++) {
    const a = at(i - 1), b = at(i), mid = (a.x + b.x) / 2
    d += ` C${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`
  }
  return d
}

/** The subject as a treasure map: one stop for each chapter, Infi where the class is now, the treasure at the end. */
export default function SyllabusMap({ subject, chapters, onOpen }: {
  subject: string; chapters: { chapter_name: string; covered: number; topics: unknown[] }[]; onOpen: (index: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const { states, infiAt } = mapStops(chapters)
  const end = chapters.length
  const found = infiAt === end && end > 0
  const width = at(end).x + 90

  // A long map opens where Infi is standing.
  useEffect(() => { const el = box.current; if (el) el.scrollLeft = at(infiAt).x - el.clientWidth / 2 }, [subject, infiAt, end])

  if (end === 0) return null
  return (
    <section className="sb-map" aria-label={`${subject} treasure map`} data-testid="syllabus-map" data-infi-at={infiAt}>
      <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
        <Sticker name="world-map" size="md" tilt={-8} />
        <h3 className="sb-display text-2xl">Treasure map</h3>
        <p className="sb-hand">{found ? 'You reached the treasure!' : 'tap a stop to jump to it'}</p>
      </div>
      <div ref={box} className="sb-map-scroll" tabIndex={0} role="group" aria-label="Chapters on the map">
        <div className="relative mx-auto" style={{ width, height: 244 }}>
          <svg width={width} height="244" className="absolute inset-0" aria-hidden="true">
            <path d={trail(end)} className="sb-trail" />
            <path d={trail(infiAt)} className="sb-trail-walked" pathLength={1} key={`${subject}-${infiAt}`} />
          </svg>
          {chapters.map((c, i) => i % 3 === 1 && <Sticker key={`s${i}`} name={i % 2 ? 'seedling' : 'glowing-star'} size="sm" style={{ position: 'absolute', left: at(i).x + 60, top: i % 2 ? 60 : 200 }} />)}
          {chapters.map((c, i) => (
            <button key={c.chapter_name} type="button" onClick={() => onOpen(i)} className="sb-stop" data-state={states[i]} data-testid={`syllabus-stop-${i}`}
              aria-label={`${c.chapter_name}: ${c.covered} of ${c.topics.length} topics taught`} style={{ left: at(i).x, top: at(i).y }}>
              <span className="sb-stop-dot">{states[i] === 'done' ? '✓' : i + 1}</span>
              <span className="sb-stop-name">{c.chapter_name}</span>
            </button>
          ))}
          <span className="sb-treasure" data-found={found || undefined} style={{ left: at(end).x, top: at(end).y }}>
            <PlaySticker name={found ? 'trophy' : 'wrapped-gift'} size="xl" tilt={-6} />
          </span>
          <span className="sb-map-infi" style={{ left: at(infiAt).x - (found ? 60 : 0), top: at(infiAt).y - 22 }}><Infi mood={found ? 'cheer' : 'wave'} size={70} /></span>
        </div>
      </div>
    </section>
  )
}
