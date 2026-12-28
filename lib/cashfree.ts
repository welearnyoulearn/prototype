// Cashfree payment links. Two kinds of account use this file:
//  - WLYL's own account, for the bills WLYL sends schools (#650): cashfreeConfig() below, keys from env vars.
//  - Each school's own account, for parents' fees (#652): lib/schoolCashfree.ts, keys entered by the school
//    and stored encrypted.
// WLYL's keys come from env vars only and are never stored, logged or returned:
//   CASHFREE_APP_ID, CASHFREE_SECRET_KEY  — from the Cashfree dashboard (Developers → API keys)
//   CASHFREE_ENV                           — 'production' for real money; anything else (or unset) = sandbox
//   CASHFREE_BILL_PAYMENT_METHODS          — optional, Cashfree method codes for bills (default 'upi')
// With the keys unset, online payment is off and bills work exactly as before.

export type CashfreeEnv = 'sandbox' | 'production'
export type CashfreeConfig = { appId: string; secret: string; env: CashfreeEnv; baseUrl: string }

const API_VERSION = '2025-01-01'

export function cashfreeBaseUrl(env: CashfreeEnv): string {
  return env === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg'
}

export function cashfreeConfig(): CashfreeConfig | null {
  const appId = process.env.CASHFREE_APP_ID?.trim()
  const secret = process.env.CASHFREE_SECRET_KEY?.trim()
  if (!appId || !secret) return null
  const env: CashfreeEnv = process.env.CASHFREE_ENV?.trim() === 'production' ? 'production' : 'sandbox'
  return { appId, secret, env, baseUrl: cashfreeBaseUrl(env) }
}

export class CashfreeError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null = null) { super(message) }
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
  if (!res.ok) {
    const err = (json ?? {}) as { message?: string; code?: string }
    // Cashfree's message never contains our keys; keep it for the log and the platform admin.
    throw new CashfreeError(err.message ?? `Cashfree answered ${res.status}`, res.status, err.code ?? null)
  }
  return json as T
}

// Only the fields we use. link_status: ACTIVE, PARTIALLY_PAID, PAID, EXPIRED, CANCELLED.
export type CashfreeLink = {
  cf_link_id?: string | number
  link_id: string
  link_url: string
  link_status: string
  link_amount: number
  link_amount_paid: number
  link_expiry_time?: string
}
export type CashfreeLinkOrder = { order_id: string; cf_order_id?: string | number; order_amount: number; order_status: string; created_at?: string }

export type NewLink = {
  linkId: string
  amount: number
  purpose: string
  customer: { name: string; phone: string; email?: string | null }
  expiresAt: Date
  notifyUrl: string | null
  returnUrl: string | null
  notes: Record<string, string>
  // Cashfree method codes, comma separated. Default: CASHFREE_BILL_PAYMENT_METHODS, else 'upi'.
  methods?: string
}

const istIso = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().replace(/\.\d{3}Z$/, '+05:30')

export function createLink(cfg: CashfreeConfig, l: NewLink): Promise<CashfreeLink> {
  const methods = l.methods || process.env.CASHFREE_BILL_PAYMENT_METHODS?.trim() || 'upi'
  return call<CashfreeLink>(cfg, 'POST', '/links', {
    link_id: l.linkId,
    link_amount: l.amount,
    link_currency: 'INR',
    link_purpose: l.purpose.slice(0, 500),
    customer_details: { customer_name: l.customer.name.slice(0, 100), customer_phone: l.customer.phone, ...(l.customer.email ? { customer_email: l.customer.email } : {}) },
    link_partial_payments: false,
    link_expiry_time: istIso(l.expiresAt),
    // WLYL sends the bill itself (email, WhatsApp): Cashfree sends nothing.
    link_notify: { send_sms: false, send_email: false },
    link_auto_reminders: false,
    link_notes: l.notes,
    link_meta: {
      // On a phone the link opens the UPI app straight away.
      upi_intent: true,
      payment_methods: methods,
      ...(l.notifyUrl ? { notify_url: l.notifyUrl } : {}),
      ...(l.returnUrl ? { return_url: l.returnUrl } : {}),
    },
  }, l.linkId)
}

export const getLink = (cfg: CashfreeConfig, linkId: string) =>
  call<CashfreeLink>(cfg, 'GET', `/links/${encodeURIComponent(linkId)}`)

// Cashfree only takes status=ALL here (#684), so keep the paid orders ourselves.
export const getPaidLinkOrders = async (cfg: CashfreeConfig, linkId: string) =>
  (await call<CashfreeLinkOrder[]>(cfg, 'GET', `/links/${encodeURIComponent(linkId)}/orders?status=ALL`)).filter(o => o.order_status === 'PAID')

// For checking a school's keys: an order id that can't exist. Cashfree answers 404 when the keys are good
// and 401 when they are not.
export const getOrder = (cfg: CashfreeConfig, orderId: string) =>
  call<{ order_id: string }>(cfg, 'GET', `/orders/${encodeURIComponent(orderId)}`)

export const cancelLink = (cfg: CashfreeConfig, linkId: string) =>
  call<CashfreeLink>(cfg, 'POST', `/links/${encodeURIComponent(linkId)}/cancel`)
