'use client'

// Celebrations for a student's real wins: a short confetti shower and, with a message, Infi popping up to cheer.
// The confetti library downloads the first time it is needed, and reduced motion leaves it out.
import { useEffect, useState } from 'react'
import Infi from './Infi'

const EVENT = 'wlyl:celebrate'
const COLORS = ['#ffd23f', '#82b6ff', '#c9a8f7', '#7ddfaa', '#ffa3cb', '#ff8474']
const SHOW_MS = 2800

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Pass a message to have Infi say it; leave it out where the screen already shows Infi. */
export function celebrate(message?: string) {
  if (message) window.dispatchEvent(new CustomEvent(EVENT, { detail: message }))
  if (calm()) return
  void import('canvas-confetti').then(({ default: confetti }) => {
    const shot = { colors: COLORS, shapes: ['star' as const, 'circle' as const, 'square' as const], particleCount: 45, spread: 70, startVelocity: 48, ticks: 160, zIndex: 200, disableForReducedMotion: true }
    void confetti({ ...shot, angle: 60, origin: { x: 0, y: .8 } })
    void confetti({ ...shot, angle: 120, origin: { x: 1, y: .8 } })
  }).catch(() => {}) // only decoration: a failed download must not disturb the student
}

/** Sits once in the student portal and shows Infi for each celebrate(message). */
export function CelebrationHost() {
  const [shown, setShown] = useState<{ id: number; message: string } | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onCelebrate = (e: Event) => {
      clearTimeout(timer)
      setShown({ id: Date.now(), message: (e as CustomEvent<string>).detail })
      timer = setTimeout(() => setShown(null), SHOW_MS)
    }
    window.addEventListener(EVENT, onCelebrate)
    return () => { clearTimeout(timer); window.removeEventListener(EVENT, onCelebrate) }
  }, [])
  return (
    <div role="status" aria-live="polite" className="infi-party">
      {shown && (
        <div key={shown.id} className="infi-party-in" data-testid="infi-celebration">
          <span className="infi-bubble" data-tail="down">{shown.message}</span>
          <Infi mood="cheer" size={150} />
        </div>
      )}
    </div>
  )
}
