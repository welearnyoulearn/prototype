import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getExpertSession } from '@/lib/experts/auth'
import { actOnBooking } from '@/lib/experts/expert'
import { fail, idParam, zodError } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// PATCH /api/expert/bookings/[id] — Experts (#666): set the join link, mark a session done, or cancel it before it
// starts (the family gets a full refund). Who can call: the booking's psychologist.
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('link'), meetingLink: z.string().trim().max(300) }),
  z.object({ action: z.literal('complete') }),
  z.object({ action: z.literal('cancel'), reason: z.string().max(300).optional() }),
])

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    await actOnBooking(pool, s.expertId, id.data, parsed.data)
    return NextResponse.json({ ok: true })
  } catch (err) { return fail('expert/bookings PATCH', err) }
}
