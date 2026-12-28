import { NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requireSchoolPermission, schoolHasFeature } from '@/lib/auth'
import { FEATURE, getResponder, markHandled, saveResponder, schoolAlerts } from '@/lib/mood/service'

// Wellbeing (#656): the school's named responder and the children's alerts. Who can call: school admin or principal
// (the `wellbeing` permission) of the school in the session; never another school. Daily answers are never shown.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

async function who() {
  const session = await requireSchoolPermission('wellbeing')
  if (!session?.schoolId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const schoolId = Number(session.schoolId)
  if (!await schoolHasFeature(schoolId, FEATURE)) {
    return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: FEATURE }, { status: 403 })
  }
  return { schoolId, userId: Number(session.userId) || null }
}

// GET /api/school/mood — { responder, alerts }
export async function GET() {
  try {
    const w = await who()
    if (w instanceof NextResponse) return w
    const [responder, alerts] = await Promise.all([getResponder(pool, w.schoolId), schoolAlerts(pool, w.schoolId)])
    return NextResponse.json({ responder, alerts }, NO_STORE)
  } catch (err) {
    console.error('[school/mood GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

const bodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('responder'),
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(255).nullable(),
    phone: z.string().trim().regex(/^[0-9+\- ]{6,20}$/).nullable(),
  }).strict(),
  z.object({ action: z.literal('handled'), alert_id: z.number().int().positive(), note: z.string().trim().max(300).nullable() }).strict(),
])

// POST /api/school/mood
//   { action: "responder", name, email, phone }   name who answers alerts (switches the check-in on for students)
//   { action: "handled", alert_id, note }         someone talked with the child
export async function POST(req: Request) {
  try {
    const w = await who()
    if (w instanceof NextResponse) return w
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    const b = parsed.data
    if (b.action === 'responder') {
      return NextResponse.json({ responder: await saveResponder(pool, w.schoolId, w.userId, { name: b.name, email: b.email || null, phone: b.phone || null }) })
    }
    if (!await markHandled(pool, w.schoolId, b.alert_id, w.userId, b.note || null)) {
      return NextResponse.json({ error: 'Alert not found or already handled' }, { status: 404 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[school/mood POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
