'use client'

import { LoopLoader, WlylTile } from '@/components/brand/WlylMark'
import Infi from '@/app/student/components/Infi'
import { PORTAL_THEME, type Portal } from './types'

type FullPageLoaderProps = { portal: Portal; message?: string; sub?: string }
const DEFAULT_MESSAGE: Record<Portal, string> = {
  student: 'Loading your portal', teacher: 'Loading your portal',
  'school-admin': 'Loading your dashboard', parent: 'Loading parent dashboard',
  'platform-admin': 'Loading platform admin',
}

/** Branded, layout-stable progress feedback shared by all workspaces: the outline of the shell to come. */
export default function FullPageLoader({ portal, message, sub = 'Please wait…' }: FullPageLoaderProps) {
  if (portal === 'student') return <StudentPageLoader message={message} sub={sub} />
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="portal-loader" data-portal={portal}>
      <div className="portal-loader-rail" aria-hidden="true">
        <WlylTile />
        {[72, 58, 80, 64, 70, 52].map((w, i) => <span key={i} className="portal-skeleton h-3 rounded-full" style={{ width: `${w}%` }} />)}
      </div>
      <div className="portal-loader-sheet">
        <LoopLoader />
        <p className="wl-eyebrow">{PORTAL_THEME[portal].label}</p>
        <p className="font-display text-xl font-semibold tracking-tight text-foreground">{message ?? DEFAULT_MESSAGE[portal]}</p>
        <p className="text-sm text-muted-foreground">{sub}</p>
      </div>
    </div>
  )
}

/** The student portal keeps its own loading card. */
function StudentPageLoader({ message, sub }: { message?: string; sub: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="portal-loader flex min-h-dvh items-center justify-center bg-[var(--workspace-canvas)] px-6">
      <div className="w-full max-w-md">
        <Infi mood="wave" size={120} className="mx-auto mb-4" />
        <div className="mb-7 flex items-center gap-3">
          <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">W</span>
          <div>
            <p className="text-sm font-semibold text-foreground">WeLearnYouLearn</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{PORTAL_THEME.student.label}</p>
          </div>
        </div>
        <div className="overflow-hidden rounded-lg border border-border bg-background p-5 shadow-[var(--shadow-sm)]">
          <div className="mb-5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="portal-loader-progress block h-full w-2/5 rounded-full bg-primary" />
          </div>
          <p className="text-sm font-semibold text-foreground">{message ?? DEFAULT_MESSAGE.student}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{sub}</p>
          <div className="mt-6 space-y-3" aria-hidden="true">
            <div className="portal-skeleton h-3 w-3/5 rounded-sm" />
            <div className="grid grid-cols-3 gap-3">
              <div className="portal-skeleton h-14 rounded-md" />
              <div className="portal-skeleton h-14 rounded-md" />
              <div className="portal-skeleton h-14 rounded-md" />
            </div>
            <div className="portal-skeleton h-3 w-4/5 rounded-sm" />
          </div>
        </div>
      </div>
    </div>
  )
}
