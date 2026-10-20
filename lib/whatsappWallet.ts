// Prepaid WhatsApp credits. One balance per school, an append-only ledger, and a per-category
// price (Meta bills us per delivered message, by category). The balance may go negative:
// system messages (passwords, logins) are never blocked, and the next recharge pays the
// debt off before adding credit. Amounts are rupees with 4 decimals.
import type { PoolClient } from 'pg'
import pool from './db'
import { sendMail, escapeHtml } from './email'
import { monthBoundsIST } from './usage'
import type { WhatsappTemplateName } from './whatsapp'

export type WhatsappCategory = 'authentication' | 'utility' | 'marketing'
export type LedgerType = 'grant' | 'topup' | 'debit' | 'refund' | 'adjustment'

// Meta's category for each message we send today. Campaign templates carry their own.
const TEMPLATE_CATEGORY: Record<WhatsappTemplateName, WhatsappCategory> = {
  student_credentials: 'utility',
  parent_credentials: 'utility',
  staff_credentials: 'utility',
  staff_reactivated: 'utility',
  student_removed: 'utility',
  staff_removed: 'utility',
  contact_info_changed: 'utility',
  password_reset: 'utility',
}
export function categoryForTemplate(name: WhatsappTemplateName): WhatsappCategory {
  return TEMPLATE_CATEGORY[name] ?? 'utility'
}

// Round to 4 decimals so repeated float maths never drifts the balance.
const r4 = (n: number) => Math.round(n * 10000) / 10000

export type WalletRates = Record<WhatsappCategory, { ourCost: number; price: number }>

export async function getRates(): Promise<WalletRates> {
  const { rows } = await pool.query<{ category: WhatsappCategory; our_cost: string; price: string }>(
    `SELECT category, our_cost, price FROM whatsapp_rates`
  )
  const out: WalletRates = {
    authentication: { ourCost: 0, price: 0 },
    utility: { ourCost: 0, price: 0 },
    marketing: { ourCost: 0, price: 0 },
  }
  for (const r of rows) out[r.category] = { ourCost: Number(r.our_cost), price: Number(r.price) }
  return out
}

// Whether the school's plan includes WhatsApp at all (usage_prices.in_plan, with a school
// override winning). Mirrors getEffectivePrice but ignores whether the meter is billed.
export async function isWhatsappInPlan(schoolId: number): Promise<boolean> {
  const { start } = monthBoundsIST()
  const { rows: [r] } = await pool.query<{ in_plan: boolean | null; o_inc: string | null }>(
    `SELECT p.in_plan, o.included_per_month AS o_inc
       FROM school_subscriptions ss
       LEFT JOIN LATERAL (
         SELECT in_plan FROM usage_prices
          WHERE meter_key = 'whatsapp.message' AND tier = ss.tier AND effective_month <= $2::date
          ORDER BY effective_month DESC LIMIT 1
       ) p ON TRUE
       LEFT JOIN school_usage_overrides o ON o.school_id = ss.school_id AND o.meter_key = 'whatsapp.message'
      WHERE ss.school_id = $1`,
    [schoolId, start]
  )
  if (!r) return false
  return r.in_plan === true || r.o_inc != null
}

type Entry = {
  schoolId: number
  type: LedgerType
  amount: number              // signed: negative spends credit, positive adds it
  category?: WhatsappCategory | null
  messageId?: number | null
  reference?: string | null
  note?: string | null
  idempotencyKey?: string | null
  createdBy?: string | null
}

export type EntryResult = { applied: boolean; balance: number }

async function applyEntryOn(client: PoolClient, e: Entry): Promise<EntryResult> {
  const amount = r4(e.amount)
  if (amount === 0) {
    const { rows: [w] } = await client.query<{ balance: string }>(`SELECT balance FROM whatsapp_wallets WHERE school_id = $1`, [e.schoolId])
    return { applied: false, balance: Number(w?.balance ?? 0) }
  }
  await client.query(`INSERT INTO whatsapp_wallets (school_id) VALUES ($1) ON CONFLICT (school_id) DO NOTHING`, [e.schoolId])
  // The UPDATE takes the row lock, so concurrent sends for one school apply one at a time.
  const { rows: [w] } = await client.query<{ balance: string }>(
    `UPDATE whatsapp_wallets SET balance = balance + $2, updated_at = NOW() WHERE school_id = $1 RETURNING balance`,
    [e.schoolId, amount]
  )
  const balance = Number(w.balance)
  const { rowCount } = await client.query(
    `INSERT INTO whatsapp_wallet_ledger
       (school_id, entry_type, amount, balance_after, category, message_id, reference, note, idempotency_key, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING`,
    [e.schoolId, e.type, amount, balance, e.category ?? null, e.messageId ?? null,
     e.reference ?? null, e.note ?? null, e.idempotencyKey ?? null, e.createdBy ?? null]
  )
  return { applied: (rowCount ?? 0) > 0, balance }
}

// One atomic step: lock the wallet, move the balance, write the ledger row. A repeated
// idempotency key changes nothing (the whole step is rolled back).
export async function applyEntry(e: Entry): Promise<EntryResult> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const res = await applyEntryOn(client, e)
    if (res.applied) {
      await client.query('COMMIT')
      return res
    }
    // A repeated key: undo the balance move and report the unchanged balance.
    await client.query('ROLLBACK')
    const { rows: [w] } = await client.query<{ balance: string }>(`SELECT balance FROM whatsapp_wallets WHERE school_id = $1`, [e.schoolId])
    return { applied: false, balance: Number(w?.balance ?? 0) }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

// ─── Reading ────────────────────────────────────────────────────────────────

export async function getBalance(schoolId: number): Promise<number> {
  const { rows: [w] } = await pool.query<{ balance: string }>(`SELECT balance FROM whatsapp_wallets WHERE school_id = $1`, [schoolId])
  return Number(w?.balance ?? 0)
}

// Plan credit for the current IST month, added once (the key makes it safe to call on every read).
export async function ensureMonthlyGrant(schoolId: number): Promise<void> {
  try {
    const { month } = monthBoundsIST()
    const { rows: [g] } = await pool.query<{ monthly_credit: string }>(
      `SELECT g.monthly_credit FROM school_subscriptions ss
         JOIN whatsapp_plan_grants g ON g.tier = ss.tier WHERE ss.school_id = $1`,
      [schoolId]
    )
    const credit = Number(g?.monthly_credit ?? 0)
    if (!(credit > 0)) return
    await applyEntry({
      schoolId, type: 'grant', amount: credit, idempotencyKey: `grant:${schoolId}:${month}`,
      note: `Plan credit for ${month}`, createdBy: 'system',
    })
    await syncAlertState(schoolId)
  } catch (err) {
    console.error('[whatsapp-wallet] monthly grant failed', err)
  }
}

// ─── Spending ───────────────────────────────────────────────────────────────

// Called once Meta accepts a message. Never blocks sending; a failure here is logged and the
// message stays uncharged (the ledger is the source of truth, so nothing half-applies).
export async function chargeMessage(schoolId: number, messageId: number, category: WhatsappCategory): Promise<void> {
  try {
    const { rows: [r] } = await pool.query<{ price: string }>(`SELECT price FROM whatsapp_rates WHERE category = $1`, [category])
    const price = Number(r?.price ?? 0)
    await pool.query(`UPDATE whatsapp_messages SET category = $2 WHERE id = $1`, [messageId, category])
    if (!(price > 0)) return
    const res = await applyEntry({
      schoolId, type: 'debit', amount: -price, category, messageId, idempotencyKey: `debit:msg:${messageId}`,
    })
    if (res.applied) {
      await pool.query(`UPDATE whatsapp_messages SET charge = $2 WHERE id = $1`, [messageId, price])
      await syncAlertState(schoolId)
    }
  } catch (err) {
    console.error('[whatsapp-wallet] charge failed', messageId, err)
  }
}

// Meta reports a send as failed after accepting it: give the credit back (once).
export async function refundMessage(messageId: number): Promise<void> {
  try {
    const { rows: [m] } = await pool.query<{ school_id: number; charge: string; category: WhatsappCategory | null }>(
      `SELECT school_id, charge, category FROM whatsapp_messages WHERE id = $1`, [messageId]
    )
    const charge = Number(m?.charge ?? 0)
    if (!m || !(charge > 0)) return
    const res = await applyEntry({
      schoolId: m.school_id, type: 'refund', amount: charge, category: m.category, messageId,
      idempotencyKey: `refund:msg:${messageId}`, note: 'Message failed to deliver',
    })
    if (res.applied) await syncAlertState(m.school_id)
  } catch (err) {
    console.error('[whatsapp-wallet] refund failed', messageId, err)
  }
}

// ─── Recharging (payments and manual corrections) ───────────────────────────

// Adds credit. A negative balance is paid off first simply because it is one number.
export async function addCredit(input: {
  schoolId: number; amount: number; type: 'topup' | 'adjustment'; reference?: string; note?: string
  idempotencyKey?: string; createdBy?: string
}): Promise<EntryResult> {
  const res = await applyEntry({
    schoolId: input.schoolId, type: input.type, amount: input.amount, reference: input.reference ?? null,
    note: input.note ?? null, idempotencyKey: input.idempotencyKey ?? null, createdBy: input.createdBy ?? null,
  })
  if (res.applied) await syncAlertState(input.schoolId)
  return res
}

// ─── Low-balance and negative-balance alerts ────────────────────────────────

// Emails the school's admins once when the balance first drops below the alert level and
// once when it goes negative; resets when it recovers. alert_state remembers what was sent.
export async function syncAlertState(schoolId: number): Promise<void> {
  try {
    const { rows: [w] } = await pool.query<{ balance: string; low_balance_alert: string; alert_state: 'ok' | 'low' | 'negative' }>(
      `SELECT balance, low_balance_alert, alert_state FROM whatsapp_wallets WHERE school_id = $1`, [schoolId]
    )
    if (!w) return
    const balance = Number(w.balance)
    const next: 'ok' | 'low' | 'negative' = balance < 0 ? 'negative' : balance <= Number(w.low_balance_alert) ? 'low' : 'ok'
    if (next === w.alert_state) return
    const { rowCount } = await pool.query(
      `UPDATE whatsapp_wallets SET alert_state = $2 WHERE school_id = $1 AND alert_state = $3`, [schoolId, next, w.alert_state]
    )
    if (!rowCount || next === 'ok') return
    // Only warn when getting worse (ok→low, ok/low→negative), not when recovering low←negative.
    const worse = (w.alert_state === 'ok') || (w.alert_state === 'low' && next === 'negative')
    if (!worse) return

    const [{ rows: [school] }, { rows: admins }] = await Promise.all([
      pool.query<{ name: string }>(`SELECT name FROM schools WHERE id = $1`, [schoolId]),
      pool.query<{ email: string }>(
        `SELECT DISTINCT email FROM users
          WHERE school_id = $1 AND role IN ('school_admin', 'principal')
            AND COALESCE(status, 'active') = 'active' AND email IS NOT NULL AND email <> ''`, [schoolId]
      ),
    ])
    if (!school || admins.length === 0) return
    const name = escapeHtml(school.name)
    const shown = `₹${Math.abs(balance).toFixed(2)}`
    const subject = next === 'negative'
      ? `${school.name}: WhatsApp credits have run out`
      : `${school.name}: WhatsApp credits are running low`
    const html = next === 'negative'
      ? `<p><strong>${name}</strong> has used all its WhatsApp credits and owes ${shown}. Password and login messages keep going out, and the amount is taken off your next recharge. Announcements and campaigns are paused until you recharge.</p><p>Open WhatsApp in your school admin dashboard to recharge.</p>`
      : `<p><strong>${name}</strong> has ${shown} of WhatsApp credit left. Recharge soon so messages are not interrupted.</p><p>Open WhatsApp in your school admin dashboard to recharge.</p>`
    for (const { email } of admins) {
      await sendMail(email, subject, html, { schoolId, source: 'whatsapp.wallet_alert' })
        .catch(err => console.error('[whatsapp-wallet] alert email failed', err))
    }
  } catch (err) {
    console.error('[whatsapp-wallet] alert sync failed', err)
  }
}
