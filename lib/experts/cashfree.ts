// Experts (#666): the small part of WLYL's own Cashfree account that expert payments need.
// Keys come from env vars only and are never stored, logged or returned:
//   CASHFREE_APP_ID, CASHFREE_SECRET_KEY   from the Cashfree dashboard (Developers → API keys)
//   CASHFREE_ENV                            'production' for real money; anything else (or unset) = sandbox
//   CASHFREE_API_BASE                       tests only: another API address, ignored in production
// With the keys unset, booking says payments are not set up and nothing is charged.
//
// This mirrors lib/cashfree.ts on the unmerged Cashfree branch (#651). Once that is merged, these calls should
// move there; only Easy Split (the payout to the expert's vendor account) is new here.
import { createHmac, timingSafeEqual } from 'node:crypto'

const API_VERSION = '2025-01-01'
export type CashfreeConfig = { appId: string; secret: string; production: boolean; baseUrl: string }

export function cashfreeConfig(): CashfreeConfig | null {
  const appId = process.env.CASHFREE_APP_ID?.trim()
  const secret = process.env.CASHFREE_SECRET_KEY?.trim()
  if (!appId || !secret) return null
  const production = process.env.CASHFREE_ENV?.trim() === 'production'
  const override = process.env.CASHFREE_API_BASE?.trim()
  const baseUrl = production ? 'https://api.cashfree.com/pg' : override || 'https://sandbox.cashfree.com/pg'
  return { appId, secret, production, baseUrl }
}

export class CashfreeError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function call<T>(cfg: CashfreeConfig, method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const res = await fetch(`${cfg.baseUrl}${path}`, {
    method,
    headers: {
      'x-client-id': cfg.appId,
      'x-client-secret': cfg.secret,
      'x-api-version': API_VERSION,
      'content-type': 'application/json',
      accept: 'application/json',
      ...(idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  })
  const text = await res.text()
  let json: unknown = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  if (!res.ok) throw new CashfreeError((json as { message?: string } | null)?.message ?? `Cashfree answered ${res.status}`, res.status)
  return json as T
}

export type CashfreeLink = { link_id: string; link_url: string; link_status: string; link_amount: number; link_amount_paid: number }
export type CashfreeLinkOrder = { order_id: string; order_amount: number; order_status: string }

const istIso = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().replace(/\.\d{3}Z$/, '+05:30')

export function createLink(cfg: CashfreeConfig, l: {
  linkId: string; amountPaise: number; purpose: string; customer: { name: string; phone: string; email?: string | null }
  expiresAt: Date; notifyUrl: string; returnUrl: string; notes: Record<string, string>
}): Promise<CashfreeLink> {
  return call<CashfreeLink>(cfg, 'POST', '/links', {
    link_id: l.linkId,
    link_amount: l.amountPaise / 100,
    link_currency: 'INR',
    link_purpose: l.purpose.slice(0, 500),
    customer_details: { customer_name: l.customer.name.slice(0, 100), customer_phone: l.customer.phone, ...(l.customer.email ? { customer_email: l.customer.email } : {}) },
    link_partial_payments: false,
    link_expiry_time: istIso(l.expiresAt),
    link_notify: { send_sms: false, send_email: false },
    link_auto_reminders: false,
    link_notes: l.notes,
    link_meta: { upi_intent: true, notify_url: l.notifyUrl, return_url: l.returnUrl },
  }, l.linkId)
}

export const getLink = (cfg: CashfreeConfig, linkId: string) => call<CashfreeLink>(cfg, 'GET', `/links/${encodeURIComponent(linkId)}`)
// Cashfree only takes status=ALL here (#684), so keep the paid orders ourselves.
export const getPaidLinkOrders = async (cfg: CashfreeConfig, linkId: string) =>
  (await call<CashfreeLinkOrder[]>(cfg, 'GET', `/links/${encodeURIComponent(linkId)}/orders?status=ALL`)).filter(o => o.order_status === 'PAID')
export const cancelLink = (cfg: CashfreeConfig, linkId: string) => call<CashfreeLink>(cfg, 'POST', `/links/${encodeURIComponent(linkId)}/cancel`)

/**
 * Easy Split after payment: sends `expertPct` percent of a paid order to the expert's Cashfree vendor account at
 * Cashfree's next settlement; WLYL keeps the rest. Easy Split must be switched on for WLYL's account by Cashfree.
 */
export const splitOrder = (cfg: CashfreeConfig, orderId: string, vendorId: string, expertPct: number, tags: Record<string, string>) =>
  call<unknown>(cfg, 'POST', `/easy-split/orders/${encodeURIComponent(orderId)}/split`, {
    split: [{ vendor_id: vendorId, percentage: expertPct, tags }],
    disable_split: false,
  }, `split-${orderId}`)

// Cashfree signs every webhook: x-webhook-signature = base64(HMAC-SHA256(x-webhook-timestamp + raw body, secret)).
export const webhookSignature = (rawBody: string, timestamp: string, secret: string) =>
  createHmac('sha256', secret).update(timestamp + rawBody).digest('base64')

export function verifyWebhook(rawBody: string, timestamp: string | null, signature: string | null, secret: string): boolean {
  if (!timestamp || !signature || !secret) return false
  const expected = Buffer.from(webhookSignature(rawBody, timestamp, secret))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

// Our link ids: wlyl-exp-<payment id>-<random>. The id in a webhook is only a pointer: the link's real state is
// read back from Cashfree before anything changes.
export const EXPERT_LINK_ID = /^wlyl-exp-(\d+)-[a-z0-9]{8}$/

export function linkIdFromWebhook(rawBody: string): string | null {
  const pick = (o: unknown): string | null => {
    if (!o || typeof o !== 'object') return null
    const r = o as Record<string, unknown>
    const data = (r.data && typeof r.data === 'object' ? r.data : r) as Record<string, unknown>
    if (typeof data.link_id === 'string') return data.link_id
    const tags = (data.order as Record<string, unknown> | undefined)?.order_tags as Record<string, unknown> | undefined
    return typeof tags?.link_id === 'string' ? tags.link_id : null
  }
  try { return pick(JSON.parse(rawBody)) } catch { /* form data */ }
  const form = new URLSearchParams(rawBody)
  return form.get('link_id') ?? form.get('data[link_id]')
}
