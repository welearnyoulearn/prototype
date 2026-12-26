import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { reserveCount } from '@/lib/authRateLimit'
import { SUPPORT_ROLES } from '@/lib/support/rules'
import { supportActor } from '@/lib/support/service'

const body = z.object({
  role: z.enum(SUPPORT_ROLES),
  question: z.string().trim().min(1).max(200),
  answer: z.string().trim().min(1).max(4000),
  reason: z.enum(['harmful', 'inappropriate', 'wrong', 'other']),
})

// POST /api/help/report — a signed-in person flags an answer the help assistant gave. Only the school and portal are kept.
export async function POST(req: NextRequest) {
  try {
    const b = body.safeParse(await req.json().catch(() => null))
    if (!b.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    await ensureDB()
    const actor = await supportActor(b.data.role)
    if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await reserveCount(`help-report:${actor.role}:${actor.id}:${new Date().toISOString().slice(0, 13)}`, 20)) return NextResponse.json({ error: 'Too many reports. Try again later.' }, { status: 429 })
    await pool.query(`INSERT INTO help_ai_reports (school_id, role, question, answer, reason) VALUES ($1, $2, $3, $4, $5)`,
      [actor.schoolId, actor.role, b.data.question, b.data.answer, b.data.reason])
    return NextResponse.json({ ok: true }, { status: 201 })
  } catch (err) {
    console.error('[help/report]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
