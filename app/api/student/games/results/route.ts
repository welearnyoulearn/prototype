import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { reserveCount } from '@/lib/authRateLimit'
import { todayIST } from '@/lib/istDate'
import { gameResultSchema } from '@/lib/games/schema'
import { saveGameResult } from '@/lib/games/service'

const MAX_RESULTS_PER_DAY = 500

// POST /api/student/games/results { gameKey, mode, score, level, durationMs, meta?, playedAt? } — saves one finished game
// (playedAt: when a run played offline in the Student app was played; it counts on that IST day).
// The student and school come from the session, never from the body.
export async function POST(req: Request) {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await schoolHasFeature(session.schoolId, 'student-games')) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: 'student-games' }, { status: 403 })
    }
    const body = gameResultSchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: 'Invalid game result' }, { status: 400 })
    if (!await reserveCount(`student-games:${session.studentId}:${todayIST()}`, MAX_RESULTS_PER_DAY)) {
      return NextResponse.json({ error: 'Too many games saved today' }, { status: 429 })
    }

    const result = await saveGameResult(pool, { ...body.data, studentId: session.studentId, schoolId: session.schoolId })
    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      return NextResponse.json({ error: 'Daily already played', code: 'DAILY_DONE' }, { status: 409 })
    }
    console.error('[student/games/results]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
