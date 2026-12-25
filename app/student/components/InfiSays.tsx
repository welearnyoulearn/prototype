import type { ReactNode } from 'react'
import Infi, { type InfiMood } from './Infi'

/** Infi with a line to say, for the top of a page or a quiet moment in it. */
export default function InfiSays({ mood = 'wave', size = 84, children, testId }: { mood?: InfiMood; size?: number; children: ReactNode; testId?: string }) {
  return (
    <div className="flex items-center gap-4" data-testid={testId}>
      <Infi mood={mood} size={size} />
      <div className="infi-bubble infi-bubble-sm min-w-0" data-tail="left">{children}</div>
    </div>
  )
}
