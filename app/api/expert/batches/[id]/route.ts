import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getExpertSession } from '@/lib/experts/auth'
import { updateBatch } from '@/lib/experts/expert'
import { fail, idParam, zodError } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// PATCH /api/expert/batches/[id] — Experts (#666): change a batch's class link, description or seats, or close it
// (families who paid for this month are refunded). Who can call: the batch's tutor.
const body = z.object({
  joinLink: z.string().trim().max(300).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  seats: z.number().int().min(1).max(25).optional(),
  close: z.literal(true).optional(),
})

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    await updateBatch(pool, s.expertId, id.data, parsed.data)
    return NextResponse.json({ ok: true })
  } catch (err) { return fail('expert/batches PATCH', err) }
}
