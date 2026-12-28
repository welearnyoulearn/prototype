import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSchoolPermission } from '@/lib/auth'
import pool from '@/lib/db'
import { BillError } from '@/lib/bills'
import { ensurePayLink, payLinkView } from '@/lib/billPayLinks'
import { CashfreeError } from '@/lib/cashfree'

const paramsSchema = z.object({ billId: z.coerce.number().int().positive() })

// POST /api/plan/bills/[billId]/pay — the Cashfree link to pay one of the signed-in school's own bills (#650).
// Under /api/plan/ so a school whose plan has run out can still pay (proxy.ts lets /api/plan/ through a lock).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ billId: string }> }) {
  const session = await requireSchoolPermission('plan')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid bill id' }, { status: 400 })
  try {
    // The bill must be this school's: the school comes from the session only.
    const own = await pool.query(`SELECT 1 FROM saas_invoices WHERE id = $1 AND school_id = $2`, [p.data.billId, session.schoolId])
    if (!own.rowCount) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
    const link = await ensurePayLink(p.data.billId, session.displayName ?? `user #${session.userId}`)
    if (!link) return NextResponse.json({ error: 'Online payment isn’t available yet. Pay by bank transfer or UPI and tell WLYL.' }, { status: 409 })
    return NextResponse.json(await payLinkView(link))
  } catch (err) {
    if (err instanceof BillError) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof CashfreeError) {
      console.error('[plan/bills/pay] cashfree', err.status, err.code, err.message)
      return NextResponse.json({ error: 'The payment page couldn’t be opened just now. Try again in a minute.' }, { status: 502 })
    }
    console.error('[plan/bills/pay]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
