import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { bookSession, kindOfSlot, listBookings } from '@/lib/experts/family'
import { cashfreeGateway } from '@/lib/experts/payments'
import { appUrl, fail, idParam, noStore, paymentsOff, zodError } from '@/lib/experts/http'
import { EXPERT_KINDS, KIND_FEATURE } from '@/lib/experts/rules'

// GET /api/parent/experts/bookings?student_id=&kind= — Experts (#666, #671): the child's one-to-one sessions (all kinds,
// or one kind), with the join link once it opens.
// POST /api/parent/experts/bookings — hold a time for 20 minutes and get the Cashfree payment page. The parent must
// give consent for their child. Who can call: a signed-in parent, for their own child. Booking needs the feature for
// the expert's kind: expert-sessions (psychologist), tuitions (tutor's doubt session) or careers (career counsellor).
const body = z.object({
  studentId: z.number().int().positive(),
  slotId: z.number().int().positive(),
  note: z.string().max(500).nullable().optional(),
  consent: z.literal(true, { message: 'Please confirm you agree to the session for your child.' }),
})

export async function GET(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse(req.nextUrl.searchParams.get('student_id'))
  if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
  const kind = z.enum(EXPERT_KINDS).nullable().safeParse(req.nextUrl.searchParams.get('kind'))
  if (!kind.success) return NextResponse.json({ error: 'Invalid kind' }, { status: 400 })
  try {
    const bookings = await listBookings(pool, { parentId: session.parentId, studentId: id.data, schoolId: session.schoolId }, new Date(), kind.data)
    return NextResponse.json({ bookings }, { headers: noStore })
  } catch (err) { return fail('parent/experts/bookings GET', err) }
}

export async function POST(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    const kind = await kindOfSlot(pool, parsed.data.slotId)
    if (!kind) return NextResponse.json({ error: 'This time is no longer available.' }, { status: 409 })
    if (!await schoolHasFeature(session.schoolId, KIND_FEATURE[kind])) return NextResponse.json({ error: 'This feature is not on for your school.', code: 'FEATURE_DISABLED' }, { status: 403 })
    const gw = cashfreeGateway()
    if (!gw) return paymentsOff()
    const f = { parentId: session.parentId, studentId: parsed.data.studentId, schoolId: session.schoolId }
    const out = await bookSession(pool, gw, f, parsed.data.slotId, parsed.data.note ?? null, { appUrl: appUrl() })
    return NextResponse.json(out, { status: 201, headers: noStore })
  } catch (err) { return fail('parent/experts/bookings POST', err) }
}
