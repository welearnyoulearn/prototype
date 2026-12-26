import { cn } from '@/lib/utils'

/**
 * The WLYL mark: an open book above an infinity loop, one half in the current text colour and one
 * half in WLYL amber. Same drawing as the mobile app icons, as a vector so it stays sharp at 16px.
 */
export function WlylMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="20 82 472 344" fill="none" className={className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <path d="M256 207C237 140 162 98 63 93a7 7 0 0 0-2 14c71 8 131 43 195 100Z" fill="currentColor" />
      <path d="M256 207c19-67 94-109 193-114a7 7 0 0 1 2 14c-71 8-131 43-195 100Z" fill="var(--sun, #f5a623)" />
      <path d="M256 314C212 262 162 235 122 235c-46 0-70 36-70 79s24 78 70 78c40 0 90-26 134-78Z" stroke="currentColor" strokeWidth="52" strokeLinejoin="round" />
      <path d="M256 314c44-52 94-79 134-79 46 0 70 36 70 79s-24 78-70 78c-40 0-90-26-134-78Z" stroke="var(--sun, #f5a623)" strokeWidth="52" strokeLinejoin="round" />
    </svg>
  )
}

/** The mark on its role-coloured tile. */
export function WlylTile({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn('wl-tile', className)}>
      <WlylMark />
    </span>
  )
}

/** WLYL's loading signature: a bright segment travels round the infinity loop. */
export function LoopLoader({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 64" fill="none" className={cn('wl-loop', className)} aria-hidden="true">
      <path className="wl-loop-track" d={LOOP} pathLength={100} />
      <path className="wl-loop-run" d={LOOP} pathLength={100} />
    </svg>
  )
}
const LOOP = 'M60 32C48 17 38 10 27 10 15 10 8 20 8 32s7 22 19 22c11 0 21-7 33-22 12-15 22-22 33-22 12 0 19 10 19 22s-7 22-19 22c-11 0-21-7-33-22Z'
