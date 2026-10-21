// Closing a school's WhatsApp account. One flow, always in this order:
//   1. WhatsApp is turned off for the school (nothing more is sent, not even login messages) and its
//      unfinished messages are stopped.
//   2. Unused plan credit expires.
//   3. Unused PAID credit goes back to where it came from: through Cashfree to the original payments,
//      newest first, never more than was paid on an order. The refund is the credit plus its share of
//      GST (₹95 credit → ₹112.10); WLYL keeps the platform fee, which was for a service already given.
//      Credit that came in offline (manual credit) is refunded by bank transfer, recorded with its reference.
//   4. A refund Cashfree rejects puts that credit back on the school's balance so nothing is lost; it can
//      be retried or paid by bank transfer.
//   5. Everything is written to the school's credit history and the platform audit log.
// A debt (negative balance) stays owed and is shown; collecting it happens outside the app.
import pool from './db'
import { createRefund, getRefund, isCashfreeConfigured } from './cashfree'
import { applyEntry, creditSplit, ensureMonthlyGrant, syncAlertState } from './whatsappWallet'
import { cancelCampaign } from './whatsappCampaigns'
import { GST_RATE } from './whatsappRecharge'

const r2 = (n: number) => Math.round(n * 100) / 100

export type ClosureLine = { orderId: string; paidOn: string | null; paid: number; credit: number; amount: number }
export type ClosurePlan = {
  schoolName: string
  balance: number
  planCredit: number        // expires
  paidCredit: number        // refunded
  debt: number              // stays owed
  cashfree: ClosureLine[]   // refunds back to original payments
  manualCredit: number      // credit with no Cashfree payment left to refund against
  manualAmount: number      // to pay by bank transfer (credit + GST share)
  totalRefund: number
  pendingRefunds: number    // earlier refunds still processing at Cashfree
  whatsappOn: boolean
}

export class ClosureError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

export async function planClosure(schoolId: number): Promise<ClosurePlan> {
  await ensureMonthlyGrant(schoolId)
  const [{ rows: [school] }, split, { rows: orders }, { rows: [pending] }, { rows: [ov] }] = await Promise.all([
    pool.query<{ name: string }>(`SELECT name FROM schools WHERE id = $1`, [schoolId]),
    creditSplit(schoolId),
    pool.query<{ order_id: string; paid_on: string | null; credit: string; refunded_credit: string; total: string; refunded_amount: string }>(
      `SELECT order_id, to_char(paid_at, 'YYYY-MM-DD') AS paid_on, credit_amount AS credit, refunded_credit, total_amount AS total, refunded_amount
         FROM whatsapp_recharges WHERE school_id = $1 AND status = 'paid' ORDER BY paid_at DESC, id DESC`, [schoolId]),
    pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM whatsapp_refunds WHERE school_id = $1 AND status = 'pending'`, [schoolId]),
    pool.query<{ enabled: boolean }>(`SELECT enabled FROM school_feature_overrides WHERE school_id = $1 AND feature_key = 'whatsapp'`, [schoolId]),
  ])
  if (!school) throw new ClosureError('School not found', 404)
  let left = split.paidCredit
  const cashfree: ClosureLine[] = []
  for (const o of orders) {
    if (left <= 0) break
    const refundable = r2(Number(o.credit) - Number(o.refunded_credit))
    if (refundable <= 0) continue
    const credit = r2(Math.min(left, refundable))
    const amount = r2(Math.min(credit * (1 + GST_RATE), Number(o.total) - Number(o.refunded_amount)))
    if (amount <= 0) continue
    cashfree.push({ orderId: o.order_id, paidOn: o.paid_on, paid: Number(o.total), credit, amount })
    left = r2(left - credit)
  }
  const manualCredit = r2(Math.max(left, 0))
  const manualAmount = r2(manualCredit * (1 + GST_RATE))
  return {
    schoolName: school.name, balance: split.balance, planCredit: split.planCredit, paidCredit: split.paidCredit,
    debt: r2(Math.max(-split.balance, 0)), cashfree, manualCredit, manualAmount,
    totalRefund: r2(cashfree.reduce((a, l) => a + l.amount, 0) + manualAmount),
    pendingRefunds: pending.n, whatsappOn: ov ? ov.enabled : true,
  }
}

export type ClosureResult = {
  refunded: { orderId: string | null; refundId: string; amount: number; status: 'pending' | 'success' | 'failed'; error?: string }[]
  planExpired: number
  debt: number
}

export async function closeSchoolWhatsapp(schoolId: number, input: { by: string; manualReference?: string }): Promise<ClosureResult> {
  const plan = await planClosure(schoolId)
  if (plan.manualCredit > 0 && !(input.manualReference && input.manualReference.trim().length >= 3)) {
    throw new ClosureError(`₹${plan.manualAmount.toFixed(2)} of this school's credit came in offline and must be refunded by bank transfer — enter its reference.`)
  }
  if (plan.cashfree.length > 0 && !isCashfreeConfigured()) throw new ClosureError('Cashfree is not connected, so refunds to the original payments cannot be made.', 503)

  // 1. Off, and nothing left in flight.
  await pool.query(
    `INSERT INTO school_feature_overrides (school_id, feature_key, enabled, updated_by) VALUES ($1, 'whatsapp', false, $2)
     ON CONFLICT (school_id, feature_key) DO UPDATE SET enabled = false, updated_by = $2, updated_at = NOW()`, [schoolId, input.by])
  const { rows: active } = await pool.query<{ id: number }>(`SELECT id FROM whatsapp_campaigns WHERE school_id = $1 AND status IN ('sending', 'paused')`, [schoolId])
  for (const c of active) await cancelCampaign(schoolId, c.id)

  const stamp = Date.now().toString(36)
  // 2. Plan credit expires.
  if (plan.planCredit > 0) {
    await applyEntry({ schoolId, type: 'expiry', amount: -plan.planCredit, idempotencyKey: `close-expire:${schoolId}:${stamp}`, note: 'Plan credit expired on account closure', createdBy: input.by })
  }

  // 3. Paid credit back to the original payments (newest first).
  const refunded: ClosureResult['refunded'] = []
  for (const [i, l] of plan.cashfree.entries()) {
    const refundId = `wrf_${schoolId}_${stamp}_${i}`
    try {
      const out = await createRefund(l.orderId, { refundId, amount: l.amount, note: 'WLYL WhatsApp credit refund on account closure' })
      await pool.query(
        `INSERT INTO whatsapp_refunds (school_id, order_id, refund_id, method, credit_amount, amount, status, cf_refund_id, created_by)
         VALUES ($1,$2,$3,'cashfree',$4,$5,$6,$7,$8)`,
        [schoolId, l.orderId, refundId, l.credit, l.amount, out.status === 'failed' ? 'failed' : out.status, out.cfRefundId, input.by])
      if (out.status === 'failed') { refunded.push({ orderId: l.orderId, refundId, amount: l.amount, status: 'failed', error: 'Cashfree rejected the refund' }); continue }
      await pool.query(`UPDATE whatsapp_recharges SET refunded_credit = refunded_credit + $2, refunded_amount = refunded_amount + $3, updated_at = NOW() WHERE order_id = $1`, [l.orderId, l.credit, l.amount])
      await applyEntry({
        schoolId, type: 'payout', amount: -l.credit, idempotencyKey: `payout:${refundId}`, reference: `Cashfree refund ${refundId}`,
        note: `Refunded ₹${l.amount.toFixed(2)} (incl. GST) to the original payment of order ${l.orderId}`, createdBy: input.by,
      })
      refunded.push({ orderId: l.orderId, refundId, amount: l.amount, status: out.status })
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 300)
      await pool.query(
        `INSERT INTO whatsapp_refunds (school_id, order_id, refund_id, method, credit_amount, amount, status, failure_reason, created_by)
         VALUES ($1,$2,$3,'cashfree',$4,$5,'failed',$6,$7) ON CONFLICT (refund_id) DO NOTHING`,
        [schoolId, l.orderId, refundId, l.credit, l.amount, msg, input.by])
      refunded.push({ orderId: l.orderId, refundId, amount: l.amount, status: 'failed', error: msg })
    }
  }

  // Offline credit: paid by bank transfer, recorded with its reference.
  if (plan.manualCredit > 0) {
    const refundId = `wrf_${schoolId}_${stamp}_manual`
    await pool.query(
      `INSERT INTO whatsapp_refunds (school_id, refund_id, method, credit_amount, amount, status, reference, created_by)
       VALUES ($1,$2,'manual',$3,$4,'success',$5,$6)`,
      [schoolId, refundId, plan.manualCredit, plan.manualAmount, input.manualReference!.trim(), input.by])
    await applyEntry({
      schoolId, type: 'payout', amount: -plan.manualCredit, idempotencyKey: `payout:${refundId}`, reference: input.manualReference!.trim(),
      note: `Refunded ₹${plan.manualAmount.toFixed(2)} (incl. GST) by bank transfer`, createdBy: input.by,
    })
    refunded.push({ orderId: null, refundId, amount: plan.manualAmount, status: 'success' })
  }
  await syncAlertState(schoolId)

  // 5. Audit.
  await pool.query(
    `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
     VALUES (NULL, $1, 'whatsapp_account_closed', 'school', $2, $3, $4)`,
    [input.by, schoolId, plan.schoolName, JSON.stringify({ planExpired: plan.planCredit, refunds: refunded, debt: plan.debt })],
  ).catch(err => console.error('[whatsapp-closure] audit failed', err))

  return { refunded, planExpired: plan.planCredit, debt: plan.debt }
}

// A refund's final result from Cashfree (webhook, or the daily check). A refund Cashfree gives up on puts
// the credit back on the school's balance, so it can be retried or paid by bank transfer.
export async function settleRefund(refundId: string, known?: 'pending' | 'success' | 'failed'): Promise<'pending' | 'success' | 'failed' | null> {
  const { rows: [r] } = await pool.query<{ school_id: number; order_id: string | null; status: string; credit_amount: string; amount: string }>(
    `SELECT school_id, order_id, status, credit_amount, amount FROM whatsapp_refunds WHERE refund_id = $1`, [refundId])
  if (!r || r.status !== 'pending' || !r.order_id) return (r?.status as 'success' | 'failed' | 'pending' | undefined) ?? null
  const status = known ?? (await getRefund(r.order_id, refundId)).status
  if (status === 'pending') return 'pending'
  const { rowCount } = await pool.query(`UPDATE whatsapp_refunds SET status = $2, updated_at = NOW() WHERE refund_id = $1 AND status = 'pending'`, [refundId, status])
  if (rowCount && status === 'failed') {
    await pool.query(`UPDATE whatsapp_recharges SET refunded_credit = refunded_credit - $2, refunded_amount = refunded_amount - $3, updated_at = NOW() WHERE order_id = $1`,
      [r.order_id, Number(r.credit_amount), Number(r.amount)])
    await applyEntry({
      schoolId: r.school_id, type: 'adjustment', amount: Number(r.credit_amount), idempotencyKey: `refund-failed:${refundId}`,
      reference: refundId, note: 'Cashfree could not complete the refund — credit restored; retry the closure or refund by bank transfer', createdBy: 'system',
    })
    await syncAlertState(r.school_id)
  }
  return status
}

export async function settlePendingRefunds(): Promise<number> {
  const { rows } = await pool.query<{ refund_id: string }>(`SELECT refund_id FROM whatsapp_refunds WHERE status = 'pending' ORDER BY id LIMIT 50`)
  let n = 0
  for (const r of rows) if ((await settleRefund(r.refund_id).catch(err => { console.error('[whatsapp-closure] refund check failed', r.refund_id, err); return null })) !== 'pending') n++
  return n
}

export type RefundRow = { refundId: string; orderId: string | null; method: 'cashfree' | 'manual'; credit: number; amount: number; status: string; reference: string | null; failureReason: string | null; createdAt: string }
export async function listRefunds(schoolId: number): Promise<RefundRow[]> {
  const { rows } = await pool.query<RefundRow>(
    `SELECT refund_id AS "refundId", order_id AS "orderId", method, credit_amount::float8 AS credit, amount::float8 AS amount, status,
            reference, failure_reason AS "failureReason", created_at AS "createdAt"
       FROM whatsapp_refunds WHERE school_id = $1 ORDER BY id DESC LIMIT 50`, [schoolId])
  return rows
}

// A school that is deactivated or deleted sends nothing: stop what is still going.
export async function stopSchoolWhatsapp(schoolId: number): Promise<void> {
  const { rows } = await pool.query<{ id: number }>(`SELECT id FROM whatsapp_campaigns WHERE school_id = $1 AND status IN ('sending', 'paused')`, [schoolId])
  for (const c of rows) await cancelCampaign(schoolId, c.id)
}
