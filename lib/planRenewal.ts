// Renewal bills and pay-first reminders — DOCS/PAYMENTS-WORKFLOW.md §2 (decision D1).
//
// 15 days before a yearly plan ends, the next term is created on the same deal (same plan, same agreed
// price) and its bill is emailed with the pay link. If a different plan was already saved to start then
// (a downgrade at renewal), that term is billed instead. Reminders go out 7, 3 and 1 days before the end,
// on the day it ends, the day before access pauses (7 days after the end) and when it pauses. Paying —
// online or recorded by Platform Admin — stops them at once. A school whose renewal bill was cancelled
// (it does not want to renew) is skipped until a plan is saved for it again.
import pool from './db'
import { RENEWAL_GRACE_DAYS, createPlanBill, emailPayReminder, todayIST } from './bills'
import { addDays, addYears, daysBetween } from './planExpiry'
import { sendPayLink } from './planOnboarding'

// Stages that also send the pay link on WhatsApp (WLYL-paid) — the bill itself, the end day, the day before
// the pause. The other reminders are email only.
const WHATSAPP_STAGES = new Set(['ended', 'pause-tomorrow'])

export const RENEWAL_NOTICE_DAYS = 15
const yearsLabel = (start: string, end: string) => start.slice(0, 4) === end.slice(0, 4) ? start.slice(0, 4) : `${start.slice(0, 4)}–${end.slice(2, 4)}`
const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

// PLAN_AUTO_RENEWAL=false stops creating renewal bills (e.g. until existing schools have been told about
// automatic renewal). Bills already made, their reminders and their lock days are not affected.
export const autoRenewalOn = () => process.env.PLAN_AUTO_RENEWAL !== 'false'

export async function createRenewalBills(today = todayIST()): Promise<{ created: number; failed: number }> {
  if (!autoRenewalOn()) return { created: 0, failed: 0 }
  const { rows: schools } = await pool.query<{ school_id: number; end: string; tier: string }>(
    `SELECT s.id AS school_id, s.plan_end_date::text AS end, ss.tier
       FROM schools s JOIN school_subscriptions ss ON ss.school_id = s.id
      WHERE s.deleted_at IS NULL AND COALESCE(s.status, 'active') = 'active' AND s.plan_auto_renew
        AND ss.tier <> 'none' AND s.plan_end_date >= $1::date AND s.plan_end_date <= $1::date + $2::int
      ORDER BY s.id`, [today, RENEWAL_NOTICE_DAYS])
  let created = 0, failed = 0
  for (const s of schools) {
    try {
      const start = addDays(s.end, 1)
      // A term already saved to start the day after (a downgrade at renewal) is the one to bill.
      let { rows: [next] } = await pool.query<{ id: number; tier: string; end: string; period: string; agreed: number }>(
        `SELECT id, tier, end_date::text AS end, billing_period AS period, agreed_price::float8 AS agreed
           FROM school_plan_terms WHERE school_id = $1 AND start_date = $2::date ORDER BY id DESC LIMIT 1`, [s.school_id, start])
      if (!next) {
        // Same deal as the term that is ending. Only yearly paid terms renew this way (monthly ones are billed monthly).
        const { rows: [cur] } = await pool.query<{ tier: string; period: string; list: number; agreed: number; reason: string | null; at_list: boolean; list_now: number | null }>(
          `SELECT t.tier, t.billing_period AS period, t.list_price::float8 AS list, t.agreed_price::float8 AS agreed, t.discount_reason AS reason,
                  t.renew_at_list AS at_list, pp.yearly_price::float8 AS list_now
             FROM school_plan_terms t LEFT JOIN plan_pricing pp ON pp.tier = t.tier
            WHERE t.school_id = $1 AND t.end_date = $2::date ORDER BY t.start_date DESC, t.id DESC LIMIT 1`, [s.school_id, s.end])
        if (!cur || cur.period !== 'yearly' || cur.tier !== s.tier) continue
        // A discount given for the first term only: the renewal is at today's list price, without it.
        if (cur.at_list) {
          if (cur.list_now == null) { console.error('[renewal] no yearly list price for', cur.tier, 'school', s.school_id); continue }
          cur.list = cur.list_now; cur.agreed = cur.list_now; cur.reason = null
        }
        if (cur.agreed <= 0) continue
        const end = addDays(addYears(start, 1), -1)
        const { rows: [ins] } = await pool.query<{ id: number }>(
          `INSERT INTO school_plan_terms (school_id, tier, start_date, end_date, billing_period, list_price, agreed_price, discount_reason, created_by)
           SELECT $1, $2, $3::date, $4::date, 'yearly', $5, $6, $7, 'automatic renewal'
            WHERE NOT EXISTS (SELECT 1 FROM school_plan_terms WHERE school_id = $1 AND start_date = $3::date)
           RETURNING id`, [s.school_id, cur.tier, start, end, cur.list, cur.agreed, cur.reason])
        if (!ins) continue // another run just made it
        next = { id: ins.id, tier: cur.tier, end, period: 'yearly', agreed: cur.agreed }
      }
      if (next.period !== 'yearly' || next.agreed <= 0) continue
      const { rows: [billed] } = await pool.query(`SELECT 1 FROM saas_invoices WHERE plan_term_id = $1`, [next.id])
      if (billed) continue
      const { rows: [pp] } = await pool.query<{ name: string }>(`SELECT display_name AS name FROM plan_pricing WHERE tier = $1`, [next.tier])
      const billId = await createPlanBill({
        schoolId: s.school_id, termId: next.id, amount: next.agreed, billDate: today, createdBy: 'automatic renewal',
        title: `Plan renewal · ${pp?.name ?? next.tier} ${yearsLabel(start, next.end)}`,
        requiresPayment: { serviceFrom: start, lockFrom: addDays(start, RENEWAL_GRACE_DAYS) },
      })
      // The renewal bill also goes on WhatsApp to the admin and the accountant (createPlanBill emailed it).
      await sendPayLink(billId, { email: false }).catch(err => console.error('[renewal] WhatsApp link failed', billId, err))
      await pool.query(
        `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
         VALUES (NULL, NULL, 'renewal_billed', 'school', $1, (SELECT name FROM schools WHERE id = $1), $2)`,
        [s.school_id, JSON.stringify({ bill_id: billId, term_id: next.id, tier: next.tier, start, end: next.end, amount: next.agreed })],
      ).catch(err => console.error('[audit/renewal_billed]', err))
      created++
    } catch (err) {
      failed++
      console.error('[renewal] bill failed', s.school_id, err)
    }
  }
  return { created, failed }
}

// Stages of an unpaid pay-first bill, in order. Each is emailed once; a missed day sends only the latest
// stage reached (never a burst of old ones).
type Stage = { key: string; on: string; subject: (n: string) => string; intro: string }
function stages(serviceFrom: string, lockFrom: string, isRenewal: boolean): Stage[] {
  const end = addDays(serviceFrom, -1)
  const pause = longDate(lockFrom)
  const list: Stage[] = []
  if (isRenewal) {
    for (const d of [7, 3, 1]) {
      list.push({ key: `before-${d}`, on: addDays(end, -d), subject: n => `Your WLYL plan ends in ${d} day${d === 1 ? '' : 's'} — renewal bill ${n}`,
        intro: `Your plan ends on ${longDate(end)}. Please pay the renewal bill to keep using WLYL without interruption.` })
    }
    list.push({ key: 'ended', on: serviceFrom, subject: n => `Your WLYL plan has ended — please pay ${n}`,
      intro: `Your plan ended on ${longDate(end)}. Everything keeps working until ${longDate(addDays(lockFrom, -1))}. If the renewal bill is still unpaid, access for teachers, students and parents is paused on ${pause}.` })
    list.push({ key: 'pause-tomorrow', on: addDays(lockFrom, -1), subject: n => `Access pauses tomorrow — renewal bill ${n} is unpaid`,
      intro: `Access to WLYL is paused tomorrow (${pause}) because the renewal bill is unpaid. Pay now to avoid any interruption. Nothing is ever deleted.` })
  }
  list.push({ key: 'paused', on: lockFrom, subject: n => `WLYL access is paused — pay ${n} to restore it`,
    intro: isRenewal
      ? 'Access to WLYL is paused because the renewal bill is unpaid. Your data is safe. Everything comes back within a minute of payment.'
      : 'Your school’s WLYL plan becomes active as soon as this bill is paid. Your data is safe.' })
  return list
}

export async function sendPayReminders(today = todayIST()): Promise<number> {
  const { rows } = await pool.query<{ id: number; number: string; service_from: string; lock_from: string; bill_date: string; sent: string[] }>(
    `SELECT i.id, i.invoice_number AS number, i.service_from::text AS service_from, i.lock_from::text AS lock_from,
            i.invoice_date::text AS bill_date, i.pay_reminders AS sent
       FROM saas_invoices i JOIN schools s ON s.id = i.school_id
      WHERE i.kind = 'plan' AND i.requires_payment AND i.cancelled_at IS NULL AND i.paid_amount < i.total_amount
        AND i.lock_from IS NOT NULL AND i.service_from IS NOT NULL AND s.deleted_at IS NULL
        AND i.lock_from >= $1::date - 1`, [today])
  let sent = 0
  for (const b of rows) {
    // A new school's bill (lock from the bill date) was just emailed: no "paused" reminder on top of it.
    const isRenewal = b.lock_from > b.bill_date
    if (!isRenewal) continue
    const all = stages(b.service_from, b.lock_from, isRenewal)
    const reached = all.filter(st => st.on <= today && st.on >= b.bill_date && daysBetween(st.on, today) <= 1)
    const latest = reached[reached.length - 1]
    if (!latest || b.sent.includes(latest.key)) continue
    // Claim the stage first (and every earlier one), so a second run the same day sends nothing.
    const keys = all.filter(st => st.on <= latest.on).map(st => st.key)
    const { rowCount } = await pool.query(
      `UPDATE saas_invoices SET pay_reminders = ARRAY(SELECT DISTINCT unnest(pay_reminders || $2::text[])) WHERE id = $1 AND NOT ($3 = ANY(pay_reminders))`,
      [b.id, keys, latest.key])
    if (!rowCount) continue
    try {
      if (await emailPayReminder(b.id, latest.subject(b.number), latest.intro)) sent++
      if (WHATSAPP_STAGES.has(latest.key)) await sendPayLink(b.id, { email: false }).catch(err => console.error('[renewal] WhatsApp reminder failed', b.id, err))
    } catch (err) {
      console.error('[renewal] reminder failed', b.id, latest.key, err)
    }
  }
  return sent
}
