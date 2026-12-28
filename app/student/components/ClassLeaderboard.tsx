'use client'

// Class Circle → Leaderboard: everyone in the student's own grade and section, ranked by all the reward points they
// have earned. Fresh when the page is opened or returned to, and every minute while it is on screen.

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Trophy } from 'lucide-react'
import type { ClassLeaderboard as Board } from '@/lib/classLeaderboard'
import Podium from './Podium'
import { StudentAlert } from './StudentExperience'

const REFRESH_MS = 60_000

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'
  return `${n}${suffix}`
}

export default function ClassLeaderboard({ active }: { active: boolean }) {
  const [board, setBoard] = useState<Board | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/student/class-circle/leaderboard', { cache: 'no-store' })
      if (!res.ok) throw new Error('failed')
      setBoard(await res.json() as Board)
      setFailed(false)
    } catch { setFailed(true) }
  }, [])

  // The portal keeps visited pages in the background, so only the page on screen asks.
  useEffect(() => {
    if (!active) return
    const refresh = () => { if (!document.hidden) void load() }
    const first = setTimeout(refresh, 0)
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [active, load])

  const nobodyYet = board?.rows.every(r => r.points === 0)
  return (
    <section aria-labelledby="class-leaderboard-title" className="rounded-3xl border-2 border-gray-900 bg-white p-5 shadow-[4px_4px_0_#111] sm:p-6" data-testid="class-leaderboard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="class-leaderboard-title" className="flex items-center gap-2 text-xl font-extrabold"><Trophy className="h-5 w-5 shrink-0 text-amber-500" aria-hidden="true" /> Leaderboard</h2>
        {board && <span className="rounded-full border-2 border-gray-300 px-3 py-0.5 text-sm font-bold" data-testid="class-leaderboard-class">Class {board.grade}{board.section && `-${board.section}`}</span>}
      </div>
      <p className="mt-1 text-sm text-gray-600">All the reward points your classmates have earned. Spending points in the store doesn’t change your rank.</p>

      {/* A failed refresh keeps the last ranking on screen. */}
      {!board && failed && <div className="mt-4"><StudentAlert testId="class-leaderboard-error" onRetry={() => { setFailed(false); void load() }}>We couldn’t load the leaderboard.</StudentAlert></div>}
      {!board && !failed && <p className="mt-4 flex items-center gap-2 text-sm text-gray-600" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the leaderboard…</p>}
      {board && nobodyYet && <p className="mt-4 text-sm text-gray-700" data-testid="class-leaderboard-empty">No one in your class has earned points yet. Be the first!</p>}
      {board && !nobodyYet && (
        <>
          <p className="mt-3 font-extrabold" data-testid="class-leaderboard-me">You are {ordinal(board.me.rank)} of {board.rows.length} · {board.me.points} points earned</p>
          <Podium rows={board.rows.filter(r => r.points > 0).map(r => ({ rank: r.rank, name: r.name, score: `${r.points} pts`, isMe: r.isMe }))} />
          <table className="mt-4 w-full text-left text-sm" data-testid="class-leaderboard-table">
            <thead className="text-xs uppercase text-gray-600"><tr><th scope="col" className="px-3 py-2">Rank</th><th scope="col" className="px-2 py-2">Student</th><th scope="col" className="px-3 py-2 text-right">Points earned</th></tr></thead>
            <tbody className="divide-y divide-gray-200">
              {board.rows.map((r, i) => (
                <tr key={i} className={r.isMe ? 'bg-yellow-100 font-extrabold' : ''} aria-current={r.isMe || undefined}>
                  <td className="px-3 py-2.5 tabular-nums">{r.rank}</td>
                  <td className="px-2 py-2.5 [overflow-wrap:anywhere]">{r.name}{r.isMe && ' (you)'}</td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums">{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-gray-600">Students with the same points share a rank.</p>
        </>
      )}
    </section>
  )
}
