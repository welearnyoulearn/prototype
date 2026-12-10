import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import StudentGames from '../components/StudentGames'

// The games list on its own URL (the portal also shows it as its Games tab). The student session is enforced by proxy.ts.
export default function StudentGamesPage() {
  return (
    <main data-student-ui="" className="min-h-dvh px-4 pb-16 pt-5 sm:px-8" style={{ background: 'var(--sb-canvas)' }}>
      <div className="mx-auto max-w-4xl pb-6">
        <Link href="/student" className="sb-btn" data-variant="ghost" data-size="sm" data-testid="games-back-to-portal">
          <ArrowLeft size={16} aria-hidden="true" />Back to my portal
        </Link>
      </div>
      <StudentGames />
    </main>
  )
}
