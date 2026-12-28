import { NextRequest, NextResponse, after } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { dispatchPendingPushes } from '@/lib/push'
import { HELPLINE, MOODS, REASONS } from '@/lib/mood/rules'
import { FEATURE, purgeNowAndThen, saveCheckin, today } from '@/lib/mood/service'
import { FEATURE_SESSIONS } from '@/lib/experts/rules'

// The student's daily mood check-in (#656). Shown when the school has the feature on. An alert goes to the child's
// parents only (#671); "do you want to talk to someone?" tells the parents too.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const body = z.object({
  mood: z.enum(MOODS),
  reason: z.enum(REASONS).nullable().default(null),
  wants_talk: z.boolean().nullable().default(null),
}).strict()

const ready = (schoolId: number) => schoolHasFeature(schoolId, FEATURE)

// GET /api/student/mood — whether to ask today, and today's answer if there is one.
export async function GET() {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const child = { studentId: session.studentId, schoolId: session.schoolId }
    if (!await ready(child.schoolId)) return NextResponse.json({ enabled: false }, NO_STORE)
    return NextResponse.json({ enabled: true, helpline: HELPLINE, ...await today(pool, child) }, NO_STORE)
  } catch (err) {
    console.error('[student/mood GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/student/mood { mood, reason?, wants_talk? } — saves today's answer. The reply says nothing about alerts:
// the child is never told that their answer went to anyone, beyond the question they answered themselves.
export async function POST(req: NextRequest) {
  try {
    const session = await getStudentSession()
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    const child = { studentId: session.studentId, schoolId: session.schoolId }
    if (!await ready(child.schoolId)) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: FEATURE }, { status: 403 })
    }
    const canBook = await schoolHasFeature(child.schoolId, FEATURE_SESSIONS)
    const r = await saveCheckin(pool, child, { mood: parsed.data.mood, reason: parsed.data.reason, wantsTalk: parsed.data.wants_talk }, new Date(), { canBook })
    if (r.alertIsNew || r.talkIsNew) after(() => dispatchPendingPushes().catch(err => console.error('[student/mood] push failed', err)))
    void purgeNowAndThen(pool)
    return NextResponse.json({ enabled: true, helpline: HELPLINE, day: r.day, answered: true, mood: r.mood, wantsTalk: r.wantsTalk }, NO_STORE)
  } catch (err) {
    console.error('[student/mood POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

