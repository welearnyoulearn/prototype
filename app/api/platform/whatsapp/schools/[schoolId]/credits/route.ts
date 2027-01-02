import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import pool from '@/lib/db'
import { adjustCredits, CreditError, recordManualRecharge } from '@/lib/whatsappCredits/store'
import { creditsSchema, firstError } from '@/lib/whatsappCredits/validation'

const paramsSchema = z.object({ schoolId: z.coerce.number().int().positive() })

// POST /api/platform/whatsapp/schools/[schoolId]/credits — WLYL adds credits by hand (#696):
//  - manual: the school paid another way (bank transfer, cheque). Counts as a recharge and as revenue.
//  - adjust: free credits or a correction, always with a reason. Can't take the balance below zero.
export async function POST(req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  const session = await requirePlatformAdmin('billing')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid school' }, { status: 400 })
  const parsed = creditsSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try {
    const { rowCount } = await pool.query(`SELECT 1 FROM schools WHERE id = $1`, [p.data.schoolId])
    if (!rowCount) return NextResponse.json({ error: 'School not found' }, { status: 404 })
    const actor = { id: session.userId, email: null, name: session.displayName ?? `staff #${session.userId}` }
    if (parsed.data.mode === 'manual') {
      const { credits, bonus, totalPaid, paymentRef, note } = parsed.data
      return NextResponse.json({ recharge: await recordManualRecharge(p.data.schoolId, { credits, bonus, totalPaid, paymentRef, note }, actor) })
    }
    return NextResponse.json({ balance: await adjustCredits(p.data.schoolId, parsed.data.delta, parsed.data.note, actor) })
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status === 402 ? 409 : err.status })
    console.error('[platform/whatsapp/credits]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
