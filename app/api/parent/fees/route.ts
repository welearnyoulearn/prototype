import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { resolveAcademicYear } from '@/lib/academicYear'
import { claimIdempotencyKey, saveIdempotentResponse } from '@/lib/idempotency'
import { oldestBillFirstSql } from '@/lib/feeBillOrder'
import { schoolCashfreeStatus } from '@/lib/schoolCashfree'

// GET /api/parent/fees?school_id=X&student_id=Y&academic_year=2025-26
export async function GET(req: NextRequest) {
  try {
    // Parent-only endpoint: resolve the parent login directly. getAnySession() prefers a school-admin
    // cookie, so an admin signed in on the same browser would be rejected here as a non-parent.
    const parent = await getParentSession()
    if (!parent) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const p = req.nextUrl.searchParams
    const school_id   = p.get('school_id')
    const student_id  = p.get('student_id')
    if (!school_id || !student_id) return NextResponse.json({ error: 'school_id, student_id required' }, { status: 400 })
    if (parent.schoolId !== parseInt(school_id)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const linkRes = await pool.query(
      'SELECT 1 FROM student_parents WHERE student_id = $1 AND parent_id = $2',
      [student_id, parent.parentId]
    )
    if (linkRes.rowCount === 0) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const academic_year = p.get('academic_year') || await resolveAcademicYear(school_id)

    try {
      // Auto-mark overdue for this student only (targeted, not full table scan).
      // A bill only becomes overdue once its academic year has ended — matches the
      // rule used everywhere else (generate.ts, stats.ts) — not merely once its
      // due_date has passed, since due_date alone no longer distinguishes "this
      // month's installment" from "the whole year is over."
      await pool.query(
        `UPDATE student_fee_ledger l SET status = 'overdue'
         WHERE l.school_id = $1 AND l.student_id = $2 AND l.status = 'pending'
           AND EXISTS (
             SELECT 1 FROM academic_years ay
             WHERE ay.school_id = l.school_id AND ay.label = l.academic_year
               AND ay.end_date < CURRENT_DATE
           )`,
        [school_id, student_id]
      )
      // Symmetric revert — if an admin reopens/extends a year after a bill was marked
      // overdue, this student's view shouldn't stay stuck showing Overdue forever.
      await pool.query(
        `UPDATE student_fee_ledger l SET status = 'pending'
         WHERE l.school_id = $1 AND l.student_id = $2 AND l.status = 'overdue'
           AND EXISTS (
             SELECT 1 FROM academic_years ay
             WHERE ay.school_id = l.school_id AND ay.label = l.academic_year
               AND ay.end_date >= CURRENT_DATE
           )`,
        [school_id, student_id]
      )

      const { rows: ledger } = await pool.query(
        `SELECT l.*, fc.name AS category_name, fc.frequency,
                 GREATEST(l.amount_due - COALESCE(l.waiver_amount, 0) - l.amount_paid, 0) AS balance,
                 -- Payments the parent already submitted for this bill that the school hasn't verified
                 -- yet. balance only drops on approval, so without this the app kept asking the parent
                 -- to pay a bill they had just paid (POST below refuses that second payment anyway).
                 COALESCE((
                   SELECT SUM(fp.amount) FROM fee_payments fp
                   WHERE fp.ledger_id = l.id AND fp.payment_status = 'pending_verification'
                 ), 0)::float8 AS pending_amount
         FROM student_fee_ledger l
         JOIN fee_categories fc ON fc.id = l.fee_category_id
         WHERE l.school_id = $1 AND l.student_id = $2 AND l.academic_year = $3
         ORDER BY ${oldestBillFirstSql('l')}, fc.name`,
        [school_id, student_id, academic_year]
      )

      const { rows: payments } = await pool.query(
        `SELECT fp.id, fp.receipt_number, fp.amount, fp.payment_mode, fp.payment_status,
                fp.paid_date, fp.transaction_ref, fp.notes,
                fp.rejection_reason, fp.verified_at,
                fc.name AS category_name, l.period_label
         FROM fee_payments fp
         JOIN student_fee_ledger l ON l.id = fp.ledger_id
         JOIN fee_categories fc ON fc.id = l.fee_category_id
         WHERE fp.school_id = $1 AND fp.student_id = $2
         ORDER BY fp.paid_date DESC, fp.created_at DESC`,
        [school_id, student_id]
      )

      // Fetch waivers so parent sees the full picture of what was reduced/waived —
      // excludes revoked waivers so a revoked waiver doesn't keep showing as active
      // and inflating total_waived below, same filter as reports/stats/passbook.
      // Scoped to the SAME academic_year as `ledger` above — without this, a
      // waiver from a different year (most commonly a carry_forward bookkeeping
      // waiver on last year's now-closed bill) still showed here and inflated
      // total_waived, even though every other summary figure (total_due,
      // total_paid, total_outstanding) is scoped to the selected year only.
      const { rows: waivers } = await pool.query(
        `SELECT w.id, w.waiver_type, w.waiver_amount, w.reason, w.granted_by_name, w.created_at,
                fc.name AS category_name, l.period_label, l.amount_due
         FROM fee_waivers w
         JOIN student_fee_ledger l ON l.id = w.ledger_id
         JOIN fee_categories fc ON fc.id = l.fee_category_id
         WHERE w.school_id = $1 AND w.student_id = $2 AND l.academic_year = $3
           AND COALESCE(w.is_revoked, FALSE) = FALSE
         ORDER BY w.created_at DESC`,
        [school_id, student_id, academic_year]
      ).catch(() => ({ rows: [] }))

      // Bills from EARLIER years that are still unpaid (e.g. dues the school left open at year-end).
      // The selected-year figures above don't include them, so a parent would never see them —
      // return them separately, for display only (paying them is still done at the school office).
      const { rows: priorRows } = await pool.query(
        `SELECT l.id, l.academic_year, fc.name AS category_name, l.period_label, l.due_date,
                GREATEST(l.amount_due - COALESCE(l.waiver_amount, 0) - l.amount_paid, 0) AS balance
         FROM student_fee_ledger l
         JOIN fee_categories fc ON fc.id = l.fee_category_id
         WHERE l.school_id = $1 AND l.student_id = $2
           AND (l.academic_year = 'passout' OR (l.academic_year ~ '^[0-9]{4}-[0-9]{2}$' AND l.academic_year < $3))
           AND GREATEST(l.amount_due - COALESCE(l.waiver_amount, 0) - l.amount_paid, 0) > 0
         ORDER BY l.academic_year, ${oldestBillFirstSql('l')}`,
        [school_id, student_id, academic_year]
      ).catch(() => ({ rows: [] as Array<{ id: number; academic_year: string; category_name: string; period_label: string; due_date: string; balance: string }> }))
      const prior_dues = {
        total: priorRows.reduce((s, r) => s + Number(r.balance), 0),
        items: priorRows,
      }

      const total_due         = ledger.reduce((s, r) => s + Number(r.amount_due), 0)
      const total_paid        = ledger.reduce((s, r) => s + Number(r.amount_paid), 0)
      const total_outstanding = ledger.reduce((s, r) => s + Number(r.balance), 0)
      // Part of this year's outstanding that was carried in from an earlier year
      const carried_outstanding = ledger.filter(r => r.source_academic_year).reduce((s, r) => s + Number(r.balance), 0)
      const total_waived      = (waivers as Array<{waiver_amount: number}>).reduce((s, r) => s + Number(r.waiver_amount), 0)
      const overdue_count     = ledger.filter(r => r.status === 'overdue').length

      // The school takes fees online through its own Cashfree account (#652): the parent pays on Cashfree's page and
      // the payment is recorded by itself. Otherwise the parent pays by UPI QR and the school checks it.
      const pay_online = await schoolCashfreeStatus(Number(school_id)).then(s => s.ready).catch(() => false)

      return NextResponse.json({ ledger, payments, waivers, prior_dues, pay_online, summary: { total_due, total_paid, total_outstanding, carried_outstanding, total_waived, overdue_count } })
    } catch (e) { console.error(e); return NextResponse.json({ error: 'Failed' }, { status: 500 }) }
} catch (err: unknown) {
    console.error('[API]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/parent/fees — parent initiates online payment (pending_verification)
//
// Single-entry:  { school_id, student_id, ledger_id, amount, transaction_ref?, upi_id? }
// Multi-entry:   { school_id, student_id, ledger_ids: [1,2,3], total_amount, transaction_ref?, upi_id? }
//   Multi-entry uses FIFO allocation — same as admin payments API.
//
// ============================================================================
// FUTURE: Payment Gateway Integration (Cashfree)
// ----------------------------------------------------------------------------
// Today: this is a self-reported payment. The parent pays via the school's
// static UPI ID/QR (see /api/fees/upi-qr) in their own UPI app, then types the
// resulting transaction ID back in here as `transaction_ref` — landing as
// payment_status='pending_verification' until a school admin manually
// reviews and approves/rejects it (see POST /api/fees/payments/verify).
//
// Planned: once Cashfree is wired up, this whole self-report step goes away.
// Instead: this endpoint (or a Cashfree-specific sibling) creates a real
// Cashfree order tied to the exact bill(s)/amount, the parent completes
// payment inside Cashfree's own checkout, and Cashfree's webhook callback —
// not the parent — is what actually creates the fee_payments row, already
// verified (payment_status='completed' from the start, no pending_verification
// state at all). The receipt then generates and delivers automatically
// (email/WhatsApp) the moment the webhook lands, and the school admin's
// Collect → Online queue becomes a live settled-payments feed rather than a
// review queue. See the matching comment in app/api/fees/upi-qr/route.ts for
// the full planned flow.
// ============================================================================
//
export async function POST(req: NextRequest) {
  try {
    // Parent-only endpoint: resolve the parent login directly. getAnySession() prefers a school-admin
    // cookie, so an admin signed in on the same browser would be rejected here as a non-parent.
    const parent = await getParentSession()
    if (!parent) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { school_id, student_id, ledger_id, ledger_ids, amount, total_amount, transaction_ref, upi_id, idempotency_key } = await req.json()
    if (!school_id || !student_id) {
      return NextResponse.json({ error: 'school_id, student_id required' }, { status: 400 })
    }
    if (parent.schoolId !== Number(school_id)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const linkRes = await pool.query(
      'SELECT 1 FROM student_parents WHERE student_id = $1 AND parent_id = $2',
      [student_id, parent.parentId]
    )
    if (linkRes.rowCount === 0) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    // Server-side plan gate — this is the actual write path that creates a
    // fee_payments row; the QR/upi-id endpoints are gated too, but a caller
    // could skip straight here. Without this, a school whose plan doesn't
    // include online-payments could still have parents self-report payments
    // that land in the admin's verification queue.
    if (!await schoolHasFeature(Number(school_id), 'online-payments')) {
      return NextResponse.json({ error: 'Online payments is not enabled for this school' }, { status: 403 })
    }

    // Both pool.query gates above must run BEFORE pool.connect() below — on
    // Vercel's max:1 pool, a client held via pool.connect() plus a nested
    // pool.query() call (as these were, inline in the try block) request two
    // connections from a pool of one and deadlock until connectionTimeoutMillis
    // fails the whole request. See the matching fix in payments/verify/route.ts.
    const client = await pool.connect()
    try {
      const isMulti = Array.isArray(ledger_ids) && ledger_ids.length > 0
      const payAmount = isMulti ? parseFloat(String(total_amount)) : parseFloat(String(amount))

      if (!payAmount || payAmount <= 0) {
        return NextResponse.json({ error: 'amount must be greater than 0' }, { status: 400 })
      }
      if (!isMulti && !ledger_id) {
        return NextResponse.json({ error: 'ledger_id required for single-entry payment' }, { status: 400 })
      }

      await client.query('BEGIN')

      // Duplicate-submission guard — see lib/idempotency.ts. A parent's flaky
      // mobile connection retrying a submit is exactly the scenario this exists
      // for; the balance/pending checks below only catch a retry once the
      // remaining balance has shrunk below the amount, not before.
      const claim = await claimIdempotencyKey(client, { schoolId: school_id, key: idempotency_key, endpoint: '/api/parent/fees' })
      if (!claim.proceed) {
        await client.query('ROLLBACK')
        return NextResponse.json(claim.body as object, { status: claim.status })
      }

      const { rows: [seq] } = await client.query(`SELECT nextval('receipt_number_seq') AS n`)
      const schoolCode = String(school_id).padStart(3, '0')
      const receipt_number = `RCP-${schoolCode}-${new Date().getFullYear()}-${String(seq.n).padStart(6, '0')}`
      const notes = upi_id ? `Parent UPI: ${upi_id}` : 'Parent online payment'

      const createdPayments = []

      if (!isMulti) {
        // Verify ledger_id belongs to this student, lock the row, and validate the
        // amount against the true balance (amount_due - waiver_amount - amount_paid)
        // — mirrors the admin payments route's excess-payment guard.
        const { rows: [ledgerRow] } = await client.query(
          `SELECT amount_due, amount_paid, COALESCE(waiver_amount, 0) AS waiver_amount
           FROM student_fee_ledger
           WHERE id = $1 AND school_id = $2 AND student_id = $3
             AND status NOT IN ('paid', 'waived')
           FOR UPDATE`,
          [ledger_id, school_id, student_id]
        )
        if (!ledgerRow) {
          await client.query('ROLLBACK')
          return NextResponse.json({ error: 'Ledger entry not found or not payable' }, { status: 404 })
        }
        // Also count amounts already submitted and awaiting admin verification against
        // this same bill — amount_paid only reflects approved payments, so without this
        // a parent could submit twice (e.g. after a network hiccup) before either gets
        // verified, and an admin approving both later would overstate day-close totals
        // even though the ledger itself stays correctly capped.
        const { rows: [pendingRow] } = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS pending_total
           FROM fee_payments
           WHERE ledger_id = $1 AND payment_status = 'pending_verification'`,
          [ledger_id]
        )
        const alreadyPending = parseFloat(pendingRow.pending_total)
        const balance = parseFloat(ledgerRow.amount_due) - parseFloat(ledgerRow.waiver_amount) - parseFloat(ledgerRow.amount_paid) - alreadyPending
        if (payAmount > balance + 0.001) {
          await client.query('ROLLBACK')
          const msg = balance <= 0
            ? alreadyPending > 0
              ? 'A payment for this fee is already awaiting verification. Please wait for it to be processed.'
              : 'This fee has already been paid. Please refresh and try again.'
            : `Amount exceeds balance due (₹${balance.toFixed(2)}).`
          return NextResponse.json({ error: msg }, { status: 400 })
        }

        // Single ledger entry
        const { rows: [payment] } = await client.query(
          `INSERT INTO fee_payments
             (school_id, student_id, ledger_id, amount, payment_mode, payment_status,
              receipt_number, transaction_ref, paid_date, notes)
           VALUES ($1,$2,$3,$4,'online','pending_verification',$5,$6,CURRENT_DATE,$7)
           RETURNING *`,
          [school_id, student_id, ledger_id, payAmount, receipt_number, transaction_ref || null, notes]
        )
        createdPayments.push(payment)
      } else {
        // Multi-entry FIFO — fetch entries in due-date order, locked against concurrent submissions
        const { rows: entries } = await client.query(
          `SELECT id, amount_due, amount_paid, COALESCE(waiver_amount, 0) AS waiver_amount,
                  GREATEST(amount_due - COALESCE(waiver_amount, 0) - amount_paid, 0) AS balance
           FROM student_fee_ledger
           WHERE id = ANY($1) AND school_id = $2 AND student_id = $3
             AND status NOT IN ('paid', 'waived')
           ORDER BY ${oldestBillFirstSql('student_fee_ledger')}
           FOR UPDATE`,
          [ledger_ids, school_id, student_id]
        )

        // Subtract amounts already submitted and awaiting verification — PER BILL,
        // not just as one combined total. Subtracting only the combined aggregate
        // let allocation still put a fresh amount against a bill that already had
        // a pending payment on it: e.g. two ₹500 bills with ₹500 pending on bill 1
        // left totalBalance at ₹500, but the FIFO loop below allocated straight to
        // bill 1's full (unadjusted) balance again instead of skipping to bill 2.
        const { rows: pendingByLedger } = await client.query(
          `SELECT ledger_id, COALESCE(SUM(amount), 0) AS pending_total
           FROM fee_payments
           WHERE ledger_id = ANY($1) AND payment_status = 'pending_verification'
           GROUP BY ledger_id`,
          [ledger_ids]
        )
        const pendingMap = new Map<number, number>(
          pendingByLedger.map((r: { ledger_id: number; pending_total: string }) => [r.ledger_id, parseFloat(r.pending_total)])
        )
        const adjustedEntries = entries.map(e => ({
          ...e,
          effectiveBalance: Math.max(0, parseFloat(String(e.balance)) - (pendingMap.get(e.id) || 0)),
        }))
        const totalBalance = adjustedEntries.reduce((sum, e) => sum + e.effectiveBalance, 0)
        const alreadyPending = Array.from(pendingMap.values()).reduce((s, v) => s + v, 0)
        if (payAmount > totalBalance + 0.001) {
          await client.query('ROLLBACK')
          const msg = totalBalance <= 0
            ? alreadyPending > 0
              ? 'A payment for these fees is already awaiting verification. Please wait for it to be processed.'
              : 'These fees have already been paid. Please refresh and try again.'
            : `Amount exceeds total balance due (₹${totalBalance.toFixed(2)}).`
          return NextResponse.json({ error: msg }, { status: 400 })
        }

        let remaining = payAmount
        for (const entry of adjustedEntries) {
          if (remaining <= 0) break
          const balance = entry.effectiveBalance
          if (balance <= 0) continue
          const remainingPaise = Math.round(remaining * 100)
          const balancePaise   = Math.round(balance * 100)
          const allocatePaise  = Math.min(remainingPaise, balancePaise)
          const allocate = allocatePaise / 100
          remaining = (remainingPaise - allocatePaise) / 100

          const { rows: [payment] } = await client.query(
            `INSERT INTO fee_payments
               (school_id, student_id, ledger_id, amount, payment_mode, payment_status,
                receipt_number, transaction_ref, paid_date, notes)
             VALUES ($1,$2,$3,$4,'online','pending_verification',$5,$6,CURRENT_DATE,$7)
             RETURNING *`,
            [school_id, student_id, entry.id, allocate, receipt_number, transaction_ref || null, notes]
          )
          createdPayments.push(payment)
        }
      }

      const responseBody = {
        receipt_number,
        total_amount: payAmount,
        entries_count: createdPayments.length,
        message: 'Payment submitted. School will verify and confirm shortly.',
      }
      await saveIdempotentResponse(client, { schoolId: school_id, key: idempotency_key, endpoint: '/api/parent/fees', status: 201, body: responseBody })
      await client.query('COMMIT')

      return NextResponse.json(responseBody, { status: 201 })
    } catch (e) {
      await client.query('ROLLBACK')
      console.error(e)
      return NextResponse.json({ error: 'Failed to submit payment' }, { status: 500 })
    } finally { client.release() }
} catch (err: unknown) {
    console.error('[API]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
