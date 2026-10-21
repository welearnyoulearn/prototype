// Prepaid WhatsApp credits. One balance per school, an append-only ledger, and a per-category
// price (Meta bills us per delivered message, by category). The balance may go negative:
// system messages (passwords, logins) are never blocked, and the next recharge pays the
// debt off before adding credit. Amounts are rupees with 4 decimals.
import type { PoolClient } from 'pg'
import pool from './db'
import { schoolHasFeature } from './auth'
import { sendMail, escapeHtml } from './email'
import { monthBoundsIST } from './usage'
import type { WhatsappTemplateName } from './whatsapp'

export type WhatsappCategory = 'authentication' | 'utility' | 'marketing'
export type LedgerType = 'grant' | 'topup' | 'debit' | 'refund' | 'adjustment' | 'expiry' | 'payout'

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

// Whether this school may use WhatsApp: the single switch is the 'whatsapp' feature — on per plan in
// Plans & Pricing → Features per plan (every plan by default), and on/off per school from
// Platform Admin → WhatsApp → Schools. (The old usage_prices row no longer decides this.)
export async function isWhatsappInPlan(schoolId: number): Promise<boolean> {
  return schoolHasFeature(schoolId, 'whatsapp')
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
  // plan_credit (this month's free credit) is spent first, grows with a grant, and can never be more than
  // the positive balance — so a grant that lands on a debt only leaves what is left after paying it.
  const { rows: [w] } = await client.query<{ balance: string }>(
    `UPDATE whatsapp_wallets
        SET balance = balance + $2,
            plan_credit = LEAST(GREATEST(CASE WHEN $3::text IN ('debit', 'expiry', 'grant') THEN plan_credit + $2 ELSE plan_credit END, 0),
                                GREATEST(balance + $2, 0)),
            updated_at = NOW()
      WHERE school_id = $1 RETURNING balance`,
    [e.schoolId, amount, e.type]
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

// The month's plan credit. On the first visit of a new month (any page, any send): last month's unused plan
// credit expires, then this month's is added — both once (ledger keys), in one locked step. Plan credit is
// spent before paid credit; paid credit never expires. If the school owes money, the new plan credit pays
// that first and only the rest is spendable.
export async function ensureMonthlyGrant(schoolId: number): Promise<void> {
  try {
    const { month, start } = monthBoundsIST()
    const { rows: [g] } = await pool.query<{ monthly_credit: string }>(
      `SELECT g.monthly_credit FROM school_subscriptions ss
         JOIN whatsapp_plan_grants g ON g.tier = ss.tier WHERE ss.school_id = $1`,
      [schoolId]
    )
    const credit = Number(g?.monthly_credit ?? 0)
    const client = await pool.connect()
    let changed = false
    try {
      await client.query('BEGIN')
      await client.query(`INSERT INTO whatsapp_wallets (school_id) VALUES ($1) ON CONFLICT (school_id) DO NOTHING`, [schoolId])
      const { rows: [cur] } = await client.query<{ plan_credit: string; plan_month: string | null }>(
        `SELECT plan_credit, to_char(plan_month, 'YYYY-MM-DD') AS plan_month FROM whatsapp_wallets WHERE school_id = $1 FOR UPDATE`, [schoolId])
      if (cur.plan_month === start) { await client.query('ROLLBACK'); return }   // this month is already done
      const seen = async (key: string) => (await client.query(`SELECT 1 FROM whatsapp_wallet_ledger WHERE idempotency_key = $1`, [key])).rowCount
      const leftover = Number(cur.plan_credit)
      const expireKey = `expire:${schoolId}:${cur.plan_month ?? 'before'}`
      if (leftover > 0 && !await seen(expireKey)) {
        await applyEntryOn(client, {
          schoolId, type: 'expiry', amount: -leftover, idempotencyKey: expireKey, createdBy: 'system',
          note: cur.plan_month ? `Unused plan credit for ${cur.plan_month.slice(0, 7)} expired` : 'Unused plan credit expired',
        })
        changed = true
      }
      const grantKey = `grant:${schoolId}:${month}`
      if (credit > 0 && !await seen(grantKey)) {
        await applyEntryOn(client, { schoolId, type: 'grant', amount: credit, idempotencyKey: grantKey, note: `Plan credit for ${month}`, createdBy: 'system' })
        changed = true
      }
      await client.query(`UPDATE whatsapp_wallets SET plan_month = $2::date WHERE school_id = $1`, [schoolId, start])
      await client.query('COMMIT')
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
    if (changed) await syncAlertState(schoolId)
  } catch (err) {
    console.error('[whatsapp-wallet] monthly grant failed', err)
  }
}

// How the balance splits: this month's plan credit (expires at month end) and paid credit (never expires).
export async function creditSplit(schoolId: number): Promise<{ balance: number; planCredit: number; paidCredit: number }> {
  const { start } = monthBoundsIST()
  const { rows: [w] } = await pool.query<{ balance: string; plan_credit: string; plan_month: string | null }>(
    `SELECT balance, plan_credit, to_char(plan_month, 'YYYY-MM-DD') AS plan_month FROM whatsapp_wallets WHERE school_id = $1`, [schoolId])
  const balance = Number(w?.balance ?? 0)
  const planCredit = w && w.plan_month === start ? Math.min(Number(w.plan_credit), Math.max(balance, 0)) : 0
  return { balance, planCredit: r4(planCredit), paidCredit: r4(Math.max(balance, 0) - planCredit) }
}

// Account closure: the school's unused PAID credit is refunded (paid out by WLYL by bank transfer or a
// Cashfree refund — the reference is recorded); unused plan credit expires. Leaves the balance at 0
// (a debt, if any, stays owed). Returns the amount to refund.
export async function closeWalletAndRefund(schoolId: number, input: { reference: string; note?: string; by: string }): Promise<{ refunded: number; expired: number }> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`INSERT INTO whatsapp_wallets (school_id) VALUES ($1) ON CONFLICT (school_id) DO NOTHING`, [schoolId])
    const { rows: [cur] } = await client.query<{ balance: string; plan_credit: string }>(
      `SELECT balance, plan_credit FROM whatsapp_wallets WHERE school_id = $1 FOR UPDATE`, [schoolId])
    const plan = r4(Math.min(Number(cur.plan_credit), Math.max(Number(cur.balance), 0)))
    const paid = r4(Math.max(Number(cur.balance), 0) - plan)
    const stamp = Date.now().toString(36)
    if (plan > 0) {
      await applyEntryOn(client, { schoolId, type: 'expiry', amount: -plan, idempotencyKey: `close-expire:${schoolId}:${stamp}`, note: 'Plan credit expired on account closure', createdBy: input.by })
    }
    if (paid > 0) {
      await applyEntryOn(client, {
        schoolId, type: 'payout', amount: -paid, idempotencyKey: `close-payout:${schoolId}:${stamp}`, reference: input.reference,
        note: input.note ? `Refunded on account closure — ${input.note}` : 'Refunded on account closure', createdBy: input.by,
      })
    }
    await client.query('COMMIT')
    await syncAlertState(schoolId)
    return { refunded: paid, expired: plan }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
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
