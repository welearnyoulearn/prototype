import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { CashfreeError } from '@/lib/cashfree'
import { FeePayError, startFeePayment } from '@/lib/feePayLinks'

// POST /api/parent/fees/pay-online — a parent starts paying fees online, into the school's own Cashfree account (#652).
// Body: { school_id, student_id, ledger_ids: number[], amount }. Answers { url, amount, expires_at }: the browser
// goes to url (Cashfree's page, which opens a UPI app on a phone). Nothing is recorded as paid here: the payment
// is recorded only once Cashfree's API shows it paid (webhook, the return page or the daily cron).
export async function POST(req: NextRequest) {
  try {
    const parent = await getParentSession()
    if (!parent) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = await req.json().catch(() => null) as { school_id?: unknown; student_id?: unknown; ledger_ids?: unknown; amount?: unknown } | null
    const schoolId = Number(body?.school_id)
    const studentId = Number(body?.student_id)
    const amount = Number(body?.amount)
    const ledgerIds = Array.isArray(body?.ledger_ids) ? body.ledger_ids.map(Number) : []
    if (!schoolId || !studentId) return NextResponse.json({ error: 'school_id, student_id required' }, { status: 400 })
    if (parent.schoolId !== schoolId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const link = await pool.query('SELECT 1 FROM student_parents WHERE student_id = $1 AND parent_id = $2', [studentId, parent.parentId])
    if (!link.rowCount) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!await schoolHasFeature(schoolId, 'online-payments')) {
      return NextResponse.json({ error: 'Online payments is not enabled for this school' }, { status: 403 })
    }
    if (!Number.isFinite(amount) || amount <= 0) return NextResponse.json({ error: 'Enter an amount to pay.' }, { status: 400 })

    const out = await startFeePayment({ schoolId, studentId, parentId: parent.parentId, ledgerIds, amount })
    return NextResponse.json({ url: out.url, amount: out.amount, expires_at: out.expiresAt })
  } catch (err) {
    if (err instanceof FeePayError) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof CashfreeError) {
      console.error('[parent/fees/pay-online] Cashfree', err.status, err.code, err.message)
      return NextResponse.json({ error: 'Cashfree could not start the payment just now. Try again in a minute.' }, { status: 502 })
    }
    console.error('[parent/fees/pay-online]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
