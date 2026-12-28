import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getExpertSession } from '@/lib/experts/auth'
import { createBatch, listBatches } from '@/lib/experts/expert'
import { fail, noStore, zodError } from '@/lib/experts/http'
import { GRADES, MAX_MONTHLY_FEE_RUPEES, MIN_FEE_RUPEES, TUITION_DAYS, toPaise } from '@/lib/experts/rules'

// GET /api/expert/batches — Experts (#666): a tutor's classes with who has paid for this month.
// POST /api/expert/batches — add a group batch, or a one-to-one daily plan (#671: one student, 30, 45 or 60 minutes).
// Who can call: a signed-in tutor.
const body = z.object({
  title: z.string().trim().min(3).max(120),
  subject: z.string().trim().min(2).max(40),
  grades: z.array(z.enum(GRADES)).min(1).max(4),
  days: z.array(z.enum(TUITION_DAYS)).min(1).max(7),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Pick a start time'),
  minutes: z.number().int().min(30).max(120),
  monthlyFeeRupees: z.number().int().min(MIN_FEE_RUPEES).max(MAX_MONTHLY_FEE_RUPEES),
  seats: z.number().int().min(1).max(25),
  joinLink: z.string().trim().max(300).nullable(),
  description: z.string().max(1000).nullable(),
  planType: z.enum(['group', 'personal']).default('group'),
})

export async function GET() {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try { return NextResponse.json({ batches: await listBatches(pool, s.expertId) }, { headers: noStore }) } catch (err) { return fail('expert/batches GET', err) }
}

export async function POST(req: NextRequest) {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  const { monthlyFeeRupees, ...b } = parsed.data
  try {
    const id = await createBatch(pool, s.expertId, s.kind, { ...b, monthlyFeePaise: toPaise(monthlyFeeRupees) })
    return NextResponse.json({ id }, { status: 201 })
  } catch (err) { return fail('expert/batches POST', err) }
}
