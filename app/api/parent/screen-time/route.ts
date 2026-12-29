import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { EYE_MODES, MAX_LIMIT_MINUTES, MIN_LIMIT_MINUTES, type EyeMode } from '@/lib/screenTime/rules'
import { getSettings, getStatus, history, saveSettings } from '@/lib/screenTime/service'
import { parentOwnsChild } from '@/lib/studentSearch/service'

// A parent's Screen Time settings for one child, with today's use and the last 7 days.
// Who can call: a signed-in parent, only for a child linked to them. Saving needs the school's feature on.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const studentId = z.coerce.number().int().positive()
const update = z.object({
  student_id: studentId,
  daily_limit_minutes: z.number().int().min(MIN_LIMIT_MINUTES).max(MAX_LIMIT_MINUTES).nullable(),
  eye_mode: z.enum(EYE_MODES as [EyeMode, ...EyeMode[]]),
}).strict()

async function childOf(rawStudentId: unknown) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = studentId.safeParse(rawStudentId)
  if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
  const child = { studentId: id.data, schoolId: session.schoolId }
  if (!await parentOwnsChild(pool, session.parentId, child)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return { parentId: session.parentId, child }
}

const failed = (err: unknown) => {
  console.error('[parent/screen-time]', err)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

async function view(child: { studentId: number; schoolId: number }) {
  const enabled = await schoolHasFeature(child.schoolId, 'screen-time')
  const [settings, today, week] = await Promise.all([getSettings(pool, child), getStatus(pool, child, enabled), history(pool, child, 7)])
  return { enabled, settings, today: { usedSeconds: today.usedSeconds, remainingSeconds: today.remainingSeconds, locked: today.locked }, week }
}

export async function GET(req: NextRequest) {
  try {
    const who = await childOf(req.nextUrl.searchParams.get('student_id'))
    if (who instanceof NextResponse) return who
    return NextResponse.json(await view(who.child), NO_STORE)
  } catch (err) { return failed(err) }
}

export async function PUT(req: NextRequest) {
  try {
    const parsed = update.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    const who = await childOf(parsed.data.student_id)
    if (who instanceof NextResponse) return who
    if (!await schoolHasFeature(who.child.schoolId, 'screen-time')) {
      return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: 'screen-time' }, { status: 403 })
    }
    await saveSettings(pool, who.parentId, who.child, { limitMinutes: parsed.data.daily_limit_minutes, eyeMode: parsed.data.eye_mode })
    return NextResponse.json(await view(who.child), NO_STORE)
  } catch (err) { return failed(err) }
}
