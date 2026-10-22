// Read-side queries for the WhatsApp credit screens: one school's dashboard and the platform overview.
// Months are IST calendar months ('YYYY-MM'), like lib/usage.ts. Money is rupees.
import pool from './db'
import { monthBoundsIST } from './usage'
import { creditSplit, getRates, isWhatsappInPlan } from './whatsappWallet'
import { getRechargeFeePercent, suggestedPayerPhone } from './whatsappRecharge'
import type {
  WaAlertState, WaCategory, WaDashboard, WaLedgerRow, WaMessageRow, WaPlatformResponse, WaPurposeKey, WaRechargeRow, WaSchoolRow,
} from './whatsappTypes'

const CATEGORIES: WaCategory[] = ['authentication', 'utility', 'marketing']
const ACCEPTED = `('sent','delivered','read')`
const r2 = (n: number) => Math.round(n * 100) / 100
const lastDayOfMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) }

// Which screen bucket a stored message_type belongs to.
const PURPOSE_SQL = `CASE
  WHEN message_type IN ('student_credentials','parent_credentials','staff_credentials','staff_reactivated','staff_invite') THEN 'login_details'
  WHEN message_type IN ('password_reset','parent_otp','student_otp','teacher_otp','staff_otp') THEN 'password_reset'
  WHEN message_type IN ('student_removed','staff_removed','contact_info_changed') THEN 'account_changes'
  WHEN message_type LIKE 'campaign%' THEN 'announcements'
  ELSE 'other' END`

export async function getSchoolDashboard(schoolId: number, monthParam?: string): Promise<WaDashboard> {
  const { month, start, end } = monthBoundsIST(monthParam)
  const range = [schoolId, start, end]
  // WLYL's own messages to the school (plan pay link, payment received) are not the school's usage.
  const inRange = `school_id = $1 AND created_at >= $2::date AND created_at < $3::date AND message_type NOT LIKE 'platform.%'`

  const [wallet, grant, rates, inPlan, cat, purpose, status, daily, ledger, recent] = await Promise.all([
    pool.query<{ balance: string; low_balance_alert: string; alert_state: WaAlertState }>(
      `SELECT balance, low_balance_alert, alert_state FROM whatsapp_wallets WHERE school_id = $1`, [schoolId]),
    pool.query<{ monthly_credit: string }>(
      `SELECT g.monthly_credit FROM school_subscriptions ss JOIN whatsapp_plan_grants g ON g.tier = ss.tier WHERE ss.school_id = $1`, [schoolId]),
    getRates(),
    isWhatsappInPlan(schoolId),
    pool.query<{ category: WaCategory; messages: number; spent: string }>(
      `SELECT COALESCE(category,'utility') AS category, COUNT(*)::int AS messages, COALESCE(SUM(charge),0) AS spent
         FROM whatsapp_messages WHERE ${inRange} AND status IN ${ACCEPTED} GROUP BY 1`, range),
    pool.query<{ purpose: WaPurposeKey; messages: number; spent: string }>(
      `SELECT ${PURPOSE_SQL} AS purpose, COUNT(*)::int AS messages, COALESCE(SUM(charge),0) AS spent
         FROM whatsapp_messages WHERE ${inRange} AND status IN ${ACCEPTED} GROUP BY 1`, range),
    pool.query<{ status: string; n: number }>(
      `SELECT status, COUNT(*)::int AS n FROM whatsapp_messages WHERE ${inRange} GROUP BY status`, range),
    pool.query<{ day: string; messages: number; spent: string }>(
      `SELECT to_char(created_at::date,'YYYY-MM-DD') AS day, COUNT(*)::int AS messages, COALESCE(SUM(charge),0) AS spent
         FROM whatsapp_messages WHERE ${inRange} AND status IN ${ACCEPTED} GROUP BY 1 ORDER BY 1`, range),
    pool.query<WaLedgerRow>(
      `SELECT id, entry_type AS type, amount::float8 AS amount, balance_after::float8 AS "balanceAfter", category,
              reference, note, created_by AS "createdBy", created_at AS "createdAt"
         FROM whatsapp_wallet_ledger WHERE school_id = $1 AND entry_type <> 'debit' ORDER BY id DESC LIMIT 30`, [schoolId]),
    pool.query<WaMessageRow>(
      `SELECT id, ${PURPOSE_SQL} AS purpose, recipient_name AS "recipientName",
              '••••' || right(recipient_phone, 4) AS "recipientPhone", status, failure_reason AS "failureReason",
              category, charge::float8 AS charge, created_at AS "createdAt"
         FROM whatsapp_messages WHERE school_id = $1 AND message_type NOT LIKE 'platform.%' ORDER BY id DESC LIMIT 40`, [schoolId]),
  ])

  const w = wallet.rows[0]
  const byCategory = CATEGORIES.map(category => {
    const row = cat.rows.find(r => r.category === category)
    return { category, messages: row?.messages ?? 0, spent: r2(Number(row?.spent ?? 0)), price: rates[category].price }
  })
  const emptyStatus = { sent: 0, delivered: 0, read: 0, failed: 0, blocked: 0, queued: 0 }
  const statusCounts = { ...emptyStatus }
  for (const s of status.rows) if (s.status in statusCounts) statusCounts[s.status as keyof typeof statusCounts] = s.n

  return {
    month,
    balance: r2(Number(w?.balance ?? 0)),
    alertState: w?.alert_state ?? 'ok',
    lowBalanceAlert: Number(w?.low_balance_alert ?? 50),
    inPlan,
    planCreditPerMonth: Number(grant.rows[0]?.monthly_credit ?? 0),
    rechargeFeePercent: await getRechargeFeePercent(),
    ...await (async () => {
      const split = await creditSplit(schoolId)
      return { planCreditLeft: split.planCredit, paidCredit: split.paidCredit, planCreditExpires: lastDayOfMonth(month) }
    })(),
    rechargePhone: await suggestedPayerPhone(schoolId),
    spent: r2(byCategory.reduce((a, c) => a + c.spent, 0)),
    messages: byCategory.reduce((a, c) => a + c.messages, 0),
    byCategory,
    byPurpose: purpose.rows.map(r => ({ purpose: r.purpose, messages: r.messages, spent: r2(Number(r.spent)) })),
    status: statusCounts,
    daily: daily.rows.map(d => ({ day: d.day, messages: d.messages, spent: r2(Number(d.spent)) })),
    ledger: ledger.rows,
    recent: recent.rows,
  }
}

export async function getPlatformOverview(monthParam?: string): Promise<WaPlatformResponse> {
  const { month, start, end } = monthBoundsIST(monthParam)
  const range = [start, end]
  const inRange = `created_at >= $1::date AND created_at < $2::date AND message_type NOT LIKE 'platform.%'`

  const [rates, schools, perCat, daily, grants, recharges, rechargeTotals, recentRecharges] = await Promise.all([
    getRates(),
    pool.query<{ id: number; name: string; school_code: string | null; tier: string | null; deactivated: boolean;
                 balance: string | null; alert_state: WaAlertState | null; plan_credit: string | null }>(
      `SELECT s.id, s.name, s.school_code, ss.tier,
              (COALESCE(s.status,'active') <> 'active' OR s.deleted_at IS NOT NULL) AS deactivated,
              w.balance, w.alert_state,
              CASE WHEN w.plan_month = date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata')::date THEN LEAST(w.plan_credit, GREATEST(w.balance, 0)) ELSE 0 END AS plan_credit
         FROM schools s
         LEFT JOIN school_subscriptions ss ON ss.school_id = s.id
         LEFT JOIN whatsapp_wallets w ON w.school_id = s.id
        ORDER BY s.name`),
    pool.query<{ school_id: number; category: WaCategory; messages: number; spent: string }>(
      `SELECT school_id, COALESCE(category,'utility') AS category, COUNT(*)::int AS messages, COALESCE(SUM(charge),0) AS spent
         FROM whatsapp_messages WHERE ${inRange} AND status IN ${ACCEPTED} GROUP BY 1, 2`, range),
    pool.query<{ day: string; messages: number; spent: string }>(
      `SELECT to_char(created_at::date,'YYYY-MM-DD') AS day, COUNT(*)::int AS messages, COALESCE(SUM(charge),0) AS spent
         FROM whatsapp_messages WHERE ${inRange} AND status IN ${ACCEPTED} GROUP BY 1 ORDER BY 1`, range),
    pool.query<{ tier: string; monthly_credit: string }>(`SELECT tier, monthly_credit FROM whatsapp_plan_grants ORDER BY tier`),
    pool.query<{ school_id: number; last_at: string }>(
      `SELECT school_id, MAX(created_at) AS last_at FROM whatsapp_wallet_ledger WHERE entry_type = 'topup' GROUP BY school_id`),
    pool.query<{ paid: number; credit: string; gst: string; collected: string; amount: string; fee: string; pending: number }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'paid' AND paid_at >= $1::date AND paid_at < $2::date)::int AS paid,
              COALESCE(SUM(credit_amount) FILTER (WHERE status = 'paid' AND paid_at >= $1::date AND paid_at < $2::date), 0) AS credit,
              COALESCE(SUM(gst_amount) FILTER (WHERE status = 'paid' AND paid_at >= $1::date AND paid_at < $2::date), 0) AS gst,
              COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid' AND paid_at >= $1::date AND paid_at < $2::date), 0) AS collected,
              COALESCE(SUM(COALESCE(recharge_amount, credit_amount)) FILTER (WHERE status = 'paid' AND paid_at >= $1::date AND paid_at < $2::date), 0) AS amount,
              COALESCE(SUM(fee_amount) FILTER (WHERE status = 'paid' AND paid_at >= $1::date AND paid_at < $2::date), 0) AS fee,
              COUNT(*) FILTER (WHERE status = 'created' AND created_at > NOW() - INTERVAL '2 days')::int AS pending
         FROM whatsapp_recharges`, range),
    pool.query<WaRechargeRow>(
      `SELECT r.order_id AS "orderId", r.school_id AS "schoolId", s.name AS "schoolName", r.credit_amount::float8 AS credit,
              COALESCE(r.recharge_amount, r.credit_amount)::float8 AS amount, r.fee_amount::float8 AS fee,
              r.total_amount::float8 AS total, r.status, r.cf_payment_id AS "paymentId", r.payment_method AS method, inv.invoice_number AS "invoiceNumber",
              r.failure_reason AS "failureReason", r.created_by_name AS "createdBy", r.created_at AS "createdAt", r.paid_at AS "paidAt"
         FROM whatsapp_recharges r JOIN schools s ON s.id = r.school_id
         LEFT JOIN saas_invoices inv ON inv.id = r.invoice_id
        WHERE r.created_at >= $1::date AND r.created_at < $2::date
        ORDER BY r.created_at DESC LIMIT 50`, range),
  ])

  const lastRecharge = new Map(recharges.rows.map(r => [r.school_id, r.last_at]))
  const empty = () => ({ messages: 0, spent: 0 })
  const rows: WaSchoolRow[] = schools.rows.map(s => {
    const byCategory: WaSchoolRow['byCategory'] = { authentication: empty(), utility: empty(), marketing: empty() }
    for (const r of perCat.rows) if (r.school_id === s.id) byCategory[r.category] = { messages: r.messages, spent: r2(Number(r.spent)) }
    const messages = CATEGORIES.reduce((a, c) => a + byCategory[c].messages, 0)
    return {
      schoolId: s.id, schoolName: s.name, schoolCode: s.school_code, tier: s.tier,
      balance: r2(Number(s.balance ?? 0)), alertState: s.alert_state ?? 'ok',
      messages,
      spent: r2(CATEGORIES.reduce((a, c) => a + byCategory[c].spent, 0)),
      ourCost: r2(CATEGORIES.reduce((a, c) => a + byCategory[c].messages * rates[c].ourCost, 0)),
      byCategory, lastRechargeAt: lastRecharge.get(s.id) ?? null, deactivated: s.deactivated,
    }
  })

  const planCreditTotal = schools.rows.reduce((a, s) => a + Number(s.plan_credit ?? 0), 0)
  const byCategory = CATEGORIES.map(category => {
    const mine = perCat.rows.filter(r => r.category === category)
    const messages = mine.reduce((a, r) => a + r.messages, 0)
    return {
      category, messages,
      spent: r2(mine.reduce((a, r) => a + Number(r.spent), 0)),
      ourCost: r2(messages * rates[category].ourCost),
    }
  })
  const spent = r2(byCategory.reduce((a, c) => a + c.spent, 0))
  const ourCost = r2(byCategory.reduce((a, c) => a + c.ourCost, 0))

  return {
    month,
    totals: {
      schools: rows.length,
      messages: byCategory.reduce((a, c) => a + c.messages, 0),
      spent, ourCost, margin: r2(spent - ourCost),
      credit: r2(rows.filter(r => r.balance > 0).reduce((a, r) => a + r.balance, 0) - planCreditTotal),
      planCredit: r2(planCreditTotal),
      owed: r2(-rows.filter(r => r.balance < 0).reduce((a, r) => a + r.balance, 0)),
      negativeSchools: rows.filter(r => r.alertState === 'negative').length,
      lowSchools: rows.filter(r => r.alertState === 'low').length,
    },
    byCategory,
    daily: daily.rows.map(d => ({ day: d.day, messages: d.messages, spent: r2(Number(d.spent)) })),
    rates,
    recharges: {
      paidCount: rechargeTotals.rows[0].paid,
      credit: r2(Number(rechargeTotals.rows[0].credit)),
      gst: r2(Number(rechargeTotals.rows[0].gst)),
      collected: r2(Number(rechargeTotals.rows[0].collected)),
      amount: r2(Number(rechargeTotals.rows[0].amount)),
      fee: r2(Number(rechargeTotals.rows[0].fee)),
      feePercent: await getRechargeFeePercent(),
      pendingCount: rechargeTotals.rows[0].pending,
      recent: recentRecharges.rows,
    },
    grants: grants.rows.map(g => ({ tier: g.tier, monthlyCredit: Number(g.monthly_credit) })),
    schools: rows,
  }
}
