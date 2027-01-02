import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { cashfreeConfig, type CashfreeConfig } from '@/lib/cashfree'
import { AI_LINK_ID, BILL_LINK_ID, QUOTE_LINK_ID, WA_LINK_ID, feeLinkSchoolId, verifyCashfreeSignature, webhookLinkId } from '@/lib/cashfreeWebhook'
import { syncPayLink } from '@/lib/billPayLinks'
import { syncFeePayLink } from '@/lib/feePayLinks'
import { syncQuotePayLink } from '@/lib/quotePayLinks'
import { schoolCashfreeKeys } from '@/lib/schoolCashfree'
import { syncRechargeLink } from '@/lib/whatsappCredits/store'
import { syncAddonLink } from '@/lib/aiAddon/store'

// POST /api/payments/cashfree/webhook — Cashfree's notice that a payment link was paid, expired or cancelled.
// Set as each link's notify_url. Two kinds of link come here:
//  - wlyl-bill-…: WLYL's bills to schools (#650), on WLYL's own Cashfree account.
//  - wlyl-fee-<school>-…: parents' fees (#652), on that school's own Cashfree account.
//  - wlyl-quote-…: a sales quote's first payment, paid when the school accepts it (#657), on WLYL's own account.
//  - wlyl-wa-…: a school buying WhatsApp credits (#696), on WLYL's own account.
//  - wlyl-ai-…: a parent buying the AI tutor add-on for one child (#697), on WLYL's own account.
// The link id in the body only says whose secret to check the signature with. Once the signature is good, the body
// is used only to find which link to look at: the sync reads the link and its paid orders from Cashfree's API.
// Answers 200 once handled (or not ours), 401 for a bad signature, and 500 when Cashfree couldn't be read, so
// Cashfree sends it again later. The daily billing cron also syncs, in case a notice never comes.
export async function POST(req: NextRequest) {
  const raw = await req.text()
  const { linkId, type } = webhookLinkId(raw)

  const feeSchool = feeLinkSchoolId(linkId)
  const isBill = !!linkId && BILL_LINK_ID.test(linkId)
  const isQuote = !!linkId && QUOTE_LINK_ID.test(linkId)
  const isWa = !!linkId && WA_LINK_ID.test(linkId)
  const isAi = !!linkId && AI_LINK_ID.test(linkId)
  let cfg: CashfreeConfig | null = null
  if (feeSchool) cfg = await schoolCashfreeKeys(feeSchool).catch(() => null)
  else cfg = cashfreeConfig()
  if (!cfg) return NextResponse.json({ error: 'Online payments are off' }, { status: 404 })

  const valid = verifyCashfreeSignature(raw, req.headers.get('x-webhook-timestamp'), req.headers.get('x-webhook-signature'), cfg.secret)
  if (!valid) return NextResponse.json({ error: 'Bad signature' }, { status: 401 })

  let payload: unknown
  try { payload = JSON.parse(raw) } catch { payload = { form: Object.fromEntries(new URLSearchParams(raw)) } }
  const schoolSql = feeSchool ? '$4::int'
    : isQuote ? '(SELECT q.school_id FROM sales_quote_pay_links l JOIN sales_quotes q ON q.id = l.quote_id WHERE l.link_id = $1)'
    : isWa ? '(SELECT school_id FROM wa_recharge_links WHERE link_id = $1)'
    : isAi ? '(SELECT school_id FROM ai_addon_orders WHERE link_id = $1)'
    : '(SELECT school_id FROM saas_bill_pay_links WHERE link_id = $1)'
  const { rows: [log] } = await pool.query<{ id: number }>(
    `INSERT INTO payment_webhook_log (school_id, cashfree_order_id, event_type, raw_payload, signature_valid)
     VALUES (${schoolSql}, $1, $2, $3, TRUE) RETURNING id`,
    feeSchool ? [linkId, type?.slice(0, 50) ?? null, JSON.stringify(payload), feeSchool] : [linkId, type?.slice(0, 50) ?? null, JSON.stringify(payload)],
  ).catch(err => { console.error('[cashfree/webhook] log failed', err); return { rows: [] as { id: number }[] } })

  const finish = (processed: boolean, error: string | null) => log
    ? pool.query(`UPDATE payment_webhook_log SET processed = $2, processing_error = $3 WHERE id = $1`, [log.id, processed, error]).catch(() => {})
    : Promise.resolve()

  if (!linkId || (!isBill && !isQuote && !isWa && !isAi && !feeSchool)) {
    await finish(true, 'not a WLYL payment link')
    return NextResponse.json({ ok: true })
  }
  try {
    const recorded = feeSchool ? await syncFeePayLink(linkId, cfg) : isQuote ? await syncQuotePayLink(linkId, cfg)
      : isWa ? await syncRechargeLink(linkId, cfg) : isAi ? await syncAddonLink(linkId, cfg) : await syncPayLink(linkId, cfg)
    await pool.query(`UPDATE payment_transactions SET webhook_received_at = NOW() WHERE cashfree_order_id = $1`, [linkId]).catch(() => {})
    await finish(true, null)
    return NextResponse.json({ ok: true, recorded })
  } catch (err) {
    console.error('[cashfree/webhook] sync failed', linkId, err instanceof Error ? err.message : err)
    await finish(false, err instanceof Error ? err.message.slice(0, 500) : 'sync failed')
    return NextResponse.json({ error: 'Try again' }, { status: 500 })
  }
}
