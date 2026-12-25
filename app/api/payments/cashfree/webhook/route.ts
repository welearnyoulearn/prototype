import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { cashfreeConfig } from '@/lib/cashfree'
import { BILL_LINK_ID, verifyCashfreeSignature, webhookLinkId } from '@/lib/cashfreeWebhook'
import { syncPayLink } from '@/lib/billPayLinks'

// POST /api/payments/cashfree/webhook — Cashfree's notice that a payment link was paid, expired or cancelled (#650).
// Set as each link's notify_url. The signature is checked on the raw body with our secret, and then the body is
// only used to find which link to look at: syncPayLink reads the link and its paid orders from Cashfree's API.
// Answers 200 once handled (or not ours), 401 for a bad signature, and 500 when Cashfree couldn't be read,
// so Cashfree sends it again later. The daily billing cron also syncs, in case a notice never comes.
export async function POST(req: NextRequest) {
  const cfg = cashfreeConfig()
  if (!cfg) return NextResponse.json({ error: 'Online payments are off' }, { status: 404 })
  const raw = await req.text()
  const valid = verifyCashfreeSignature(raw, req.headers.get('x-webhook-timestamp'), req.headers.get('x-webhook-signature'), cfg.secret)
  if (!valid) return NextResponse.json({ error: 'Bad signature' }, { status: 401 })

  const { linkId, type } = webhookLinkId(raw)
  let payload: unknown
  try { payload = JSON.parse(raw) } catch { payload = { form: Object.fromEntries(new URLSearchParams(raw)) } }
  const { rows: [log] } = await pool.query<{ id: number }>(
    `INSERT INTO payment_webhook_log (school_id, cashfree_order_id, event_type, raw_payload, signature_valid)
     VALUES ((SELECT school_id FROM saas_bill_pay_links WHERE link_id = $1), $1, $2, $3, TRUE) RETURNING id`,
    [linkId, type?.slice(0, 50) ?? null, JSON.stringify(payload)],
  ).catch(err => { console.error('[cashfree/webhook] log failed', err); return { rows: [] as { id: number }[] } })

  const finish = (processed: boolean, error: string | null) => log
    ? pool.query(`UPDATE payment_webhook_log SET processed = $2, processing_error = $3 WHERE id = $1`, [log.id, processed, error]).catch(() => {})
    : Promise.resolve()

  if (!linkId || !BILL_LINK_ID.test(linkId)) {
    await finish(true, 'not a WLYL bill link')
    return NextResponse.json({ ok: true })
  }
  try {
    const recorded = await syncPayLink(linkId, cfg)
    await finish(true, null)
    return NextResponse.json({ ok: true, recorded })
  } catch (err) {
    console.error('[cashfree/webhook] sync failed', linkId, err)
    await finish(false, err instanceof Error ? err.message.slice(0, 500) : 'sync failed')
    return NextResponse.json({ error: 'Try again' }, { status: 500 })
  }
}
