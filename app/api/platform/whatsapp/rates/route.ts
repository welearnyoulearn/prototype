import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'

const rate = z.object({ ourCost: z.number().min(0).max(1000), price: z.number().min(0).max(1000) }).strict()
const schema = z.object({
  rates: z.object({ authentication: rate, utility: rate, marketing: rate }).partial().strict().optional(),
  // WLYL's fee on every online recharge, in percent (₹100 recharge → ₹95 credit at 5).
  rechargeFeePercent: z.number().min(0).max(50).optional(),
  grants: z.array(z.object({ tier: z.enum(['basic', 'standard', 'premium']), monthlyCredit: z.number().min(0).max(1_000_000) }).strict()).max(3).optional(),
}).strict().refine(b => b.rates || b.grants || b.rechargeFeePercent !== undefined, { message: 'Nothing to update' })

// PUT /api/platform/whatsapp/rates — change what a message costs us (Meta's rate card) and what a school
// pays, per category, the monthly credit each plan includes, and the fee on online recharges. Applies to messages sent from now on.
export async function PUT(req: NextRequest) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = schema.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const by = session.displayName ?? `platform admin #${session.userId}`
  try {
    for (const [category, r] of Object.entries(body.data.rates ?? {})) {
      await pool.query(
        `UPDATE whatsapp_rates SET our_cost = $2, price = $3, updated_by = $4, updated_at = NOW() WHERE category = $1`,
        [category, r.ourCost, r.price, by])
    }
    if (body.data.rechargeFeePercent !== undefined) {
      await pool.query(
        `INSERT INTO whatsapp_settings (key, value, updated_by) VALUES ('recharge_fee_percent', $1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [body.data.rechargeFeePercent, by])
    }
    for (const g of body.data.grants ?? []) {
      await pool.query(
        `INSERT INTO whatsapp_plan_grants (tier, monthly_credit, updated_by) VALUES ($1,$2,$3)
         ON CONFLICT (tier) DO UPDATE SET monthly_credit = EXCLUDED.monthly_credit, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [g.tier, g.monthlyCredit, by])
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[API] platform/whatsapp/rates', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
