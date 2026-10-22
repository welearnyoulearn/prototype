import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { getBills } from '@/lib/bills'
import { monthBoundsIST, nextMonth } from '@/lib/usage'
import type { BillingAlerts, BillsResponse } from '@/lib/billingTypes'
import { todayIST } from '@/lib/istDate'

// What Platform Admin must act on: schools locked for an unpaid plan bill, renewals waiting for payment,
// and online payments whose automatic refund failed (DOCS/PAYMENTS-WORKFLOW.md §2.4).
async function billingAlerts(): Promise<BillingAlerts> {
  const today = todayIST()
  const [due, refunds] = await Promise.all([
    pool.query<{ school_id: number; school_name: string; id: number; number: string; left: number; lock_from: string }>(
      `SELECT i.school_id, s.name AS school_name, i.id, i.invoice_number AS number, (i.total_amount - i.paid_amount)::float8 AS left,
              i.lock_from::text AS lock_from
         FROM saas_invoices i JOIN schools s ON s.id = i.school_id
        WHERE i.kind = 'plan' AND i.requires_payment AND i.cancelled_at IS NULL AND i.paid_amount < i.total_amount
          AND i.lock_from IS NOT NULL AND s.deleted_at IS NULL
        ORDER BY i.lock_from, s.name`),
    pool.query<{ school_id: number; school_name: string; invoice_id: number; order_id: string; amount: number; problem: string }>(
      `SELECT o.school_id, s.name AS school_name, o.invoice_id, o.order_id, o.amount::float8 AS amount, COALESCE(o.failure_reason, 'Check in Cashfree') AS problem
         FROM bill_payment_orders o JOIN schools s ON s.id = o.school_id
        WHERE o.refund_status = 'failed' OR (o.status = 'failed' AND o.failure_reason LIKE 'Amount mismatch%')
        ORDER BY o.id DESC LIMIT 50`),
  ])
  return {
    lockedForPayment: due.rows.filter(r => r.lock_from <= today)
      .map(r => ({ schoolId: r.school_id, schoolName: r.school_name, billId: r.id, number: r.number, left: r.left, since: r.lock_from })),
    renewalsDue: due.rows.filter(r => r.lock_from > today)
      .map(r => ({ schoolId: r.school_id, schoolName: r.school_name, billId: r.id, number: r.number, left: r.left, lockFrom: r.lock_from })),
    refundProblems: refunds.rows.map(r => ({ schoolId: r.school_id, schoolName: r.school_name, billId: r.invoice_id, orderId: r.order_id, amount: r.amount, problem: r.problem })),
  }
}

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional()

// GET /api/platform/billing?month=YYYY-MM — bills dated that month plus every unpaid older bill, and the last automatic run.
export async function GET(req: NextRequest) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const m = monthSchema.safeParse(req.nextUrl.searchParams.get('month') ?? undefined)
  if (!m.success) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 })

  try {
    const { month } = monthBoundsIST(m.data)
    const [bills, run, alerts] = await Promise.all([
      getBills({ month }),
      pool.query<{ at: string; month: string; created: number; failed: NonNullable<BillsResponse['lastRun']>['failed'] }>(
        `SELECT ran_at AS at, to_char(bill_month, 'YYYY-MM') AS month, created, failed FROM billing_runs ORDER BY ran_at DESC, id DESC LIMIT 1`),
      billingAlerts(),
    ])
    // Next run: the 1st at 06:00 IST of this IST month if still ahead, else of next month.
    const current = monthBoundsIST().month
    const thisRun = new Date(`${current}-01T06:00:00+05:30`)
    const nextRun = (Date.now() < thisRun.getTime() ? thisRun : new Date(`${nextMonth(current)}-01T06:00:00+05:30`)).toISOString()
    const r = run.rows[0]
    const body: BillsResponse = {
      month,
      lastRun: r ? { at: new Date(r.at).toISOString(), month: r.month, created: r.created, failed: r.failed } : null,
      nextRun,
      gstDetailsPending: !process.env.BILLING_GSTIN,
      bills,
      alerts,
    }
    return NextResponse.json(body)
  } catch (err) {
    console.error('[platform/billing GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
