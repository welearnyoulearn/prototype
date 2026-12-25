'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Counts up to a real value once, when it first appears. Shows the value at once for reduced motion. */
export function CountUp({ value, format = n => n.toLocaleString('en-IN'), duration = 700 }: {
  value: number
  format?: (n: number) => string
  duration?: number
}) {
  const [shown, setShown] = useState(value)
  const from = useRef(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { from.current = value; setShown(value); return }
    const start = performance.now()
    const begin = from.current
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 4)
      setShown(t === 1 ? value : Math.round(begin + (value - begin) * eased))
      if (t < 1) frame = requestAnimationFrame(tick)
      else from.current = value
    }
    frame = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(frame); from.current = value }
  }, [value, duration])
  return <>{format(shown)}</>
}

export type StatTone = 'neutral' | 'role' | 'success' | 'warning' | 'danger' | 'info'

/** One number, what it means, and where it leads. Pass `onClick` to make the whole tile a shortcut. */
export function StatTile({ label, value, hint, icon, tone = 'neutral', meter, onClick, testId, className }: {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
  icon?: ReactNode
  tone?: StatTone
  /** 0–100: draws a thin meter under the number. */
  meter?: number | null
  onClick?: () => void
  testId?: string
  className?: string
}) {
  const body = (
    <>
      <span className="wl-stat-top">
        {icon && <span className="wl-stat-icon" aria-hidden="true">{icon}</span>}
        <span className="wl-stat-label">{label}</span>
        {onClick && <ArrowUpRight className="wl-stat-go" aria-hidden="true" />}
      </span>
      <span className="wl-stat-value">{value}</span>
      {meter !== undefined && meter !== null && (
        <span className="wl-stat-meter" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, meter))}%` }} /></span>
      )}
      {hint && <span className="wl-stat-hint">{hint}</span>}
    </>
  )
  return onClick
    ? <button type="button" onClick={onClick} className={cn('wl-stat', className)} data-tone={tone} data-testid={testId}>{body}</button>
    : <div className={cn('wl-stat', className)} data-tone={tone} data-testid={testId}>{body}</div>
}

/** A ring gauge for one percentage. */
export function RingGauge({ value, size = 92, stroke = 9, label }: { value: number | null; size?: number; stroke?: number; label: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const safe = value === null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <span className="wl-ring" style={{ width: size, height: size }} role="img" aria-label={value === null ? `${label}: no data yet` : `${label}: ${Math.round(safe)}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="wl-ring-track" />
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="wl-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - safe / 100)} style={{ '--ring-c': c } as React.CSSProperties} />
      </svg>
      <b>{value === null ? '–' : <>{Math.round(safe)}<small>%</small></>}</b>
    </span>
  )
}
