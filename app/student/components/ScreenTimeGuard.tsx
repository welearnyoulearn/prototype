'use client'

// Screen Time and eye protection (#647), student side. Reports active time about once a minute (only while this tab
// is visible and the student has touched it in the last two minutes), shows the break screen once today's limit is
// used, warns five minutes before, puts a warm filter on the screen when eye protection is on, and reminds the
// student to rest their eyes every 20 minutes of use. The server decides how much time counts.
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Sticker } from './stickers'
import { MAX_TICK_SECONDS, minutesLabel, type ScreenTimeStatus } from '@/lib/screenTime/rules'

const IDLE_AFTER_MS = 2 * 60_000

export default function ScreenTimeGuard({ enabled, onSignOut }: { enabled: boolean; onSignOut: () => void }) {
  const [status, setStatus] = useState<ScreenTimeStatus | null>(null)
  const [eyeBreak, setEyeBreak] = useState<number | null>(null) // seconds left in the rest, or null when not resting
  const lastActive = useRef(0)
  const lastReport = useRef(0)
  const activeRun = useRef(0) // seconds of use since the last eye rest
  const warned = useRef(false)
  const signOutRef = useRef<HTMLButtonElement>(null)

  // Any touch, key or scroll counts as use.
  useEffect(() => {
    if (!enabled) return
    const mark = () => { lastActive.current = Date.now() }
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const
    events.forEach(e => window.addEventListener(e, mark, { passive: true, capture: true }))
    return () => events.forEach(e => window.removeEventListener(e, mark, { capture: true }))
  }, [enabled])

  const apply = useCallback((next: ScreenTimeStatus) => {
    setStatus(next)
    if (next.warn && !warned.current) {
      warned.current = true
      toast(`${minutesLabel(next.remainingSeconds ?? 0)} of screen time left today`, { id: 'screen-time-warning' })
    }
    if (!next.warn && !next.locked) warned.current = false
  }, [])

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    lastActive.current = Date.now()
    lastReport.current = Date.now()
    fetch('/api/student/screen-time', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then((s: ScreenTimeStatus | null) => { if (s && !stopped) apply(s) })
      .catch(() => {})

    // Seconds of use since the last report, or 0 when the tab was hidden or left alone. When the page is being
    // hidden or closed it already counts as hidden, so that check is skipped then; time away is never counted.
    const takeUnreported = (now: number, leaving = false) => {
      const elapsed = Math.round((now - lastReport.current) / 1000)
      lastReport.current = now
      const inUse = (leaving || document.visibilityState === 'visible') && now - lastActive.current < IDLE_AFTER_MS
      if (!inUse) {
        // A long pause counts as an eye rest too.
        if (now - lastActive.current > 5 * 60_000) activeRun.current = 0
        return 0
      }
      return Math.min(Math.max(elapsed, 0), MAX_TICK_SECONDS)
    }

    const tick = () => {
      const seconds = takeUnreported(Date.now())
      if (!seconds) return
      activeRun.current += seconds
      fetch('/api/student/screen-time/tick', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seconds }),
      })
        .then(r => r.ok ? r.json() : null)
        .then((s: ScreenTimeStatus | null) => {
          if (!s || stopped) return
          apply(s)
          if (s.enabled && s.eyeMode !== 'off' && !s.locked && activeRun.current >= s.eyeBreakEveryMinutes * 60) {
            activeRun.current = 0
            setEyeBreak(s.eyeBreakSeconds)
          }
        })
        .catch(() => {})
    }

    // Hiding, leaving or refreshing the page reports the time used since the last report, so a refresh before the
    // minute is up still counts. sendBeacon survives the page closing; fetch with keepalive is the fallback.
    const flush = () => {
      const seconds = takeUnreported(Date.now(), true)
      if (!seconds) return
      activeRun.current += seconds
      const payload = JSON.stringify({ seconds })
      const sent = typeof navigator.sendBeacon === 'function'
        && navigator.sendBeacon('/api/student/screen-time/tick', new Blob([payload], { type: 'application/json' }))
      if (!sent) {
        fetch('/api/student/screen-time/tick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(() => {})
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
      else lastReport.current = Date.now()
    }
    const interval = setInterval(tick, 60_000)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      clearInterval(interval)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, apply])

  // The rest countdown.
  useEffect(() => {
    if (eyeBreak == null) return
    if (eyeBreak <= 0) { const t = setTimeout(() => setEyeBreak(null), 1500); return () => clearTimeout(t) }
    const t = setTimeout(() => setEyeBreak(s => (s == null ? null : s - 1)), 1000)
    return () => clearTimeout(t)
  }, [eyeBreak])

  // When the break screen is up, check again at midnight (and every few minutes, in case a parent raised the limit).
  useEffect(() => {
    if (!enabled || !status?.locked) return
    const wait = Math.min(status.resetsInSeconds + 5, 5 * 60) * 1000
    const t = setTimeout(() => {
      fetch('/api/student/screen-time', { cache: 'no-store' })
        .then(r => r.ok ? r.json() : null)
        .then((s: ScreenTimeStatus | null) => { if (s) apply(s) })
        .catch(() => {})
    }, wait)
    return () => clearTimeout(t)
  }, [enabled, status, apply])

  // The break screen keeps keyboard focus: it starts on Sign out, and Tab can't move to the page behind it.
  const locked = enabled && !!status?.enabled && !!status?.locked
  useEffect(() => {
    if (!locked) return
    signOutRef.current?.focus()
    const keep = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      e.preventDefault()
      signOutRef.current?.focus()
    }
    const pull = (e: FocusEvent) => {
      if (signOutRef.current && e.target !== signOutRef.current) signOutRef.current.focus()
    }
    document.addEventListener('keydown', keep, true)
    document.addEventListener('focusin', pull, true)
    return () => {
      document.removeEventListener('keydown', keep, true)
      document.removeEventListener('focusin', pull, true)
    }
  }, [locked])

  if (!enabled || !status?.enabled) return null

  return (
    <>
      {status.eyeProtection && (
        <div
          aria-hidden="true"
          data-testid="eye-protection-filter"
          className="pointer-events-none fixed inset-0 z-[90]"
          style={{ background: 'rgba(255, 147, 41, 0.16)', mixBlendMode: 'multiply' }}
        />
      )}

      {eyeBreak != null && !status.locked && (
        <div role="status" aria-live="polite" data-testid="eye-break" className="fixed bottom-24 left-4 z-[95] max-w-xs rounded-2xl border-2 border-[#2b2118] bg-[#fff8e8] p-4 shadow-[4px_4px_0_#2b2118] lg:bottom-6">
          <div className="flex items-start gap-3">
            <Sticker name="sparkles" size="md" />
            <div className="min-w-0">
              <p className="font-extrabold">Rest your eyes</p>
              <p className="mt-1 text-sm">
                {eyeBreak > 0 ? `Look at something far away for ${eyeBreak} seconds.` : 'Well done. Back to it!'}
              </p>
              <button type="button" onClick={() => setEyeBreak(null)} className="mt-2 text-sm font-bold underline" data-testid="eye-break-skip">
                {eyeBreak > 0 ? 'Skip' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {status.locked && (
        <div role="dialog" aria-modal="true" aria-labelledby="screen-time-done-title" data-testid="screen-time-locked" className="fixed inset-0 z-[100] flex items-center justify-center bg-[#fff8e8] p-6">
          <div className="max-w-md text-center">
            <div className="flex justify-center"><Sticker name="sleeping-face" size="xl" /></div>
            <h2 id="screen-time-done-title" className="sb-display mt-4 text-3xl">That’s your screen time for today</h2>
            <p className="mt-3 text-base">
              You’ve used your {status.limitMinutes != null ? minutesLabel(status.limitMinutes * 60) : 'time'} for today.
              WLYL opens again after midnight. Time to read a book, play outside or rest your eyes.
            </p>
            <p className="mt-2 text-sm text-[#6b604f]">Your parent set this limit. Ask them if you need more time for homework.</p>
            <button ref={signOutRef} type="button" onClick={onSignOut} className="mt-6 min-h-11 rounded-xl border-2 border-[#2b2118] bg-white px-5 font-bold" data-testid="screen-time-sign-out">
              Sign out
            </button>
          </div>
        </div>
      )}
    </>
  )
}
