import pool from '@/lib/db'
import { planStatus, planExpiryEnforced } from '@/lib/planExpiry'
import { todayIST } from '@/lib/istDate'
import { payUrl } from '@/lib/payLink'

// Shown wherever a locked school's user is turned away.
export const LOCKED_MESSAGE_PORTAL = "Portal access is paused because your school's plan is not active. Please contact your school."

// Pay-first plan bills (DOCS/PAYMENTS-WORKFLOW.md §2): a school with an unpaid one whose lock day has come
// is locked until it is paid — a new school from its bill date, a renewal 7 days after the old term ended.
// Enforced always: only bills made by the pay-first flow have a lock day, so no older bill ever locks.
export async function paymentDueSchoolIds(schoolId?: number): Promise<number[]> {
  const { rows } = await pool.query<{ school_id: number }>(
    `SELECT DISTINCT school_id FROM saas_invoices
      WHERE kind = 'plan' AND requires_payment AND cancelled_at IS NULL AND paid_amount < total_amount
        AND lock_from <= $1::date AND ($2::int IS NULL OR school_id = $2)`, [todayIST(), schoolId ?? null])
  return rows.map(r => r.school_id)
}

export type PaymentDue = {
  billId: number; number: string; title: string; left: number; payUrl: string | null
  serviceFrom: string; lockFrom: string; locked: boolean
}

// The pay-first bill a school's admins should see: the one locking it, else the next one that will.
export async function paymentDue(schoolId: number): Promise<PaymentDue | null> {
  const today = todayIST()
  const { rows: [b] } = await pool.query<{ id: number; invoice_number: string; notes: string | null; left: number; pay_token: string | null; service_from: string; lock_from: string }>(
    `SELECT id, invoice_number, notes, (total_amount - paid_amount)::float8 AS left, pay_token,
            COALESCE(service_from, invoice_date)::text AS service_from, lock_from::text AS lock_from
       FROM saas_invoices
      WHERE school_id = $1 AND kind = 'plan' AND requires_payment AND cancelled_at IS NULL AND paid_amount < total_amount AND lock_from IS NOT NULL
      ORDER BY lock_from, id LIMIT 1`, [schoolId])
  if (!b) return null
  return {
    billId: b.id, number: b.invoice_number, title: b.notes ?? 'Plan', left: b.left, payUrl: b.pay_token ? payUrl(b.pay_token) : null,
    serviceFrom: b.service_from, lockFrom: b.lock_from, locked: b.lock_from <= today,
  }
}

// Ids of the schools locked right now: an unpaid pay-first bill past its lock day (always), or a plan
// expired past grace (only when PLAN_EXPIRY_ENFORCED=true). proxy.ts (Edge — no database) reads this
// through /api/internal/plan-locked and caches it for a few seconds.
export async function lockedSchoolIds(): Promise<number[]> {
  const unpaid = await paymentDueSchoolIds()
  if (!planExpiryEnforced()) return unpaid
  const { rows } = await pool.query<{ school_id: number; tier: string; plan_end_date: string | null }>(
    `SELECT ss.school_id, ss.tier, sc.plan_end_date::text AS plan_end_date
     FROM school_subscriptions ss JOIN schools sc ON sc.id = ss.school_id
     WHERE ss.tier <> 'none' AND sc.plan_end_date IS NOT NULL AND sc.plan_end_date < CURRENT_DATE - 10`
  )
  const expired = rows.filter(r => planStatus(r.tier, r.plan_end_date).status === 'expired').map(r => r.school_id)
  return Array.from(new Set([...unpaid, ...expired]))
}

// Is this one school locked right now? Used by the teacher / student / parent sign-in routes so
// a locked school's users are told why, instead of getting a session that proxy.ts then refuses.
export async function isSchoolLocked(schoolId: number): Promise<boolean> {
  if ((await paymentDueSchoolIds(schoolId)).length > 0) return true
  if (!planExpiryEnforced()) return false
  const { rows: [r] } = await pool.query<{ tier: string | null; plan_end_date: string | null }>(
    `SELECT ss.tier, sc.plan_end_date::text AS plan_end_date
     FROM schools sc LEFT JOIN school_subscriptions ss ON ss.school_id = sc.id WHERE sc.id = $1`, [schoolId])
  return !!r && planStatus(r.tier ?? 'none', r.plan_end_date).status === 'expired'
}
