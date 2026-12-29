import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getExpertSession } from '@/lib/experts/auth'
import { addSlots, listSlots } from '@/lib/experts/expert'
import { fail, noStore, zodError } from '@/lib/experts/http'

// GET /api/expert/slots — Experts (#666): an expert's one-to-one session times and whether each is booked.
// POST /api/expert/slots — add up to 20 times, up to 30 days ahead, none overlapping. A tutor's times are one-hour doubt
// sessions (#671). Who can call: a signed-in psychologist, tutor or career counsellor.
const body = z.object({
  startsAt: z.array(z.string().datetime({ offset: true })).min(1).max(20),
  minutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
})

export async function GET() {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try { return NextResponse.json({ slots: await listSlots(pool, s.expertId) }, { headers: noStore }) } catch (err) { return fail('expert/slots GET', err) }
}

export async function POST(req: NextRequest) {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    await addSlots(pool, s.expertId, s.kind, parsed.data.startsAt.map(t => new Date(t)), parsed.data.minutes)
    return NextResponse.json({ slots: await listSlots(pool, s.expertId) })
  } catch (err) { return fail('expert/slots POST', err) }
}
