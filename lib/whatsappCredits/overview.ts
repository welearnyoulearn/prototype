// WhatsApp credits (#696): the numbers Platform Admin shows: each school's balance and use, and WLYL's takings
// against what Meta charges (estimated from the message count and the per-message cost set in the settings).
import pool from '../db'
import { getCreditSettings, waTablesReady } from './store'

export type SchoolWallet = {
  schoolId: number; schoolName: string; balance: number; low: boolean
  creditsBought: number; paidTotal: number; messagesThisMonth: number; creditsUsedThisMonth: number; lastRechargeAt: string | null
}

export type Takings = {
  month: { revenue: number; gst: number; messages: number; metaCost: number; margin: number }
  allTime: { revenue: number; gst: number; messages: number; metaCost: number; margin: number }
  creditsOutstanding: number
}

export async function schoolWallets(): Promise<SchoolWallet[]> {
  await waTablesReady()
  const s = await getCreditSettings()
  const { rows } = await pool.query<{
    school_id: number; school_name: string; balance: number | null; credits_bought: string; paid_total: number; messages_month: string; credits_month: string; last_recharge: Date | null
  }>(
    `SELECT s.id AS school_id, s.name AS school_name, w.balance,
            COALESCE((SELECT SUM(credits + bonus_credits) FROM wa_recharges r WHERE r.school_id = s.id AND r.status = 'paid'), 0)::text AS credits_bought,
            COALESCE((SELECT SUM(total_amount) FROM wa_recharges r WHERE r.school_id = s.id AND r.status = 'paid'), 0)::float8 AS paid_total,
            (SELECT COUNT(*) FROM whatsapp_messages m WHERE m.school_id = s.id AND m.campaign_id IS NOT NULL AND m.status IN ('sent', 'delivered', 'read')
               AND m.created_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')::text AS messages_month,
            COALESCE((SELECT -SUM(delta) FROM wa_credit_ledger l WHERE l.school_id = s.id AND l.kind IN ('send', 'refund')
               AND l.created_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'), 0)::text AS credits_month,
            (SELECT MAX(paid_at) FROM wa_recharges r WHERE r.school_id = s.id AND r.status = 'paid') AS last_recharge
     FROM schools s LEFT JOIN wa_wallets w ON w.school_id = s.id
     WHERE w.school_id IS NOT NULL OR EXISTS (SELECT 1 FROM wa_recharges r WHERE r.school_id = s.id)
     ORDER BY COALESCE(w.balance, 0) ASC, s.name`)
  return rows.map(r => ({
    schoolId: r.school_id, schoolName: r.school_name, balance: r.balance ?? 0, low: (r.balance ?? 0) < s.lowBalanceCredits,
    creditsBought: Number(r.credits_bought), paidTotal: r.paid_total, messagesThisMonth: Number(r.messages_month),
    creditsUsedThisMonth: Math.max(0, Number(r.credits_month)), lastRechargeAt: r.last_recharge ? r.last_recharge.toISOString() : null,
  }))
}

export async function takings(): Promise<Takings> {
  await waTablesReady()
  const s = await getCreditSettings()
  const monthStart = `date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`
  const { rows: [money] } = await pool.query<{ rev_m: number; gst_m: number; rev_a: number; gst_a: number }>(
    `SELECT COALESCE(SUM(amount) FILTER (WHERE paid_at >= ${monthStart}), 0)::float8 AS rev_m,
            COALESCE(SUM(gst_amount) FILTER (WHERE paid_at >= ${monthStart}), 0)::float8 AS gst_m,
            COALESCE(SUM(amount), 0)::float8 AS rev_a, COALESCE(SUM(gst_amount), 0)::float8 AS gst_a
     FROM wa_recharges WHERE status = 'paid'`)
  const { rows: [msgs] } = await pool.query<{ util_m: string; mkt_m: string; util_a: string; mkt_a: string }>(
    `SELECT COUNT(*) FILTER (WHERE c.category = 'UTILITY' AND m.created_at >= ${monthStart})::text AS util_m,
            COUNT(*) FILTER (WHERE c.category = 'MARKETING' AND m.created_at >= ${monthStart})::text AS mkt_m,
            COUNT(*) FILTER (WHERE c.category = 'UTILITY')::text AS util_a,
            COUNT(*) FILTER (WHERE c.category = 'MARKETING')::text AS mkt_a
     FROM whatsapp_messages m JOIN wa_campaigns c ON c.id = m.campaign_id WHERE m.status IN ('sent', 'delivered', 'read')`)
  const { rows: [out] } = await pool.query<{ n: string }>(`SELECT COALESCE(SUM(balance), 0)::text AS n FROM wa_wallets`)
  const cost = (u: string, m: string) => Math.round((Number(u) * s.metaCostUtility + Number(m) * s.metaCostMarketing) * 100) / 100
  const round = (n: number) => Math.round(n * 100) / 100
  const metaM = cost(msgs.util_m, msgs.mkt_m)
  const metaA = cost(msgs.util_a, msgs.mkt_a)
  return {
    month: { revenue: money.rev_m, gst: money.gst_m, messages: Number(msgs.util_m) + Number(msgs.mkt_m), metaCost: metaM, margin: round(money.rev_m - metaM) },
    allTime: { revenue: money.rev_a, gst: money.gst_a, messages: Number(msgs.util_a) + Number(msgs.mkt_a), metaCost: metaA, margin: round(money.rev_a - metaA) },
    creditsOutstanding: Number(out?.n ?? 0),
  }
}
