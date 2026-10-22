import { createHmac, timingSafeEqual } from 'crypto'

// Cashfree Payment Gateway — WLYL's own merchant account (platform-owned, so the keys are env vars,
// not per-school secrets). Used for schools recharging their WhatsApp credit.
//
// Env: CASHFREE_APP_ID, CASHFREE_SECRET_KEY (required), CASHFREE_ENV ('sandbox' | 'production',
// default sandbox), CASHFREE_API_VERSION (default 2025-01-01).
//
// Rule: never trust what the browser or a webhook says about a payment. Both only tell us WHICH
// order to look at; whether it is paid always comes from getOrder() against Cashfree.

export type CashfreeMode = 'sandbox' | 'production'
// How long a checkout (order) stays payable. Matches the 'someone is paying' guard on cancelling a bill.
export const ORDER_TTL_MINUTES = 30
export type CashfreeOrderStatus = 'ACTIVE' | 'PAID' | 'EXPIRED' | 'TERMINATED' | 'TERMINATION_REQUESTED'

export function cashfreeMode(): CashfreeMode {
  return process.env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox'
}

export function isCashfreeConfigured(): boolean {
  return !!(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY)
}

function baseUrl(): string {
  return cashfreeMode() === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg'
}

function headers(extra?: Record<string, string>): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-version': process.env.CASHFREE_API_VERSION || '2025-01-01',
    'x-client-id': process.env.CASHFREE_APP_ID ?? '',
    'x-client-secret': process.env.CASHFREE_SECRET_KEY ?? '',
    ...extra,
  }
}

export class CashfreeError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${baseUrl()}${path}`, { ...init, signal: AbortSignal.timeout(15_000) })
  const body = await res.json().catch(() => null) as (T & { message?: string }) | null
  if (!res.ok || !body) throw new CashfreeError(body?.message || `Cashfree HTTP ${res.status}`, res.status)
  return body
}

export type CreateOrderInput = {
  orderId: string            // ours, 3–45 chars: letters, digits, _ and -
  amount: number             // rupees, 2 decimals
  customer: { id: string; phone: string; email?: string | null; name?: string | null }
  returnUrl: string
  notifyUrl?: string         // must be https; omitted on localhost
  note?: string
  tags?: Record<string, string>
}

export async function createOrder(input: CreateOrderInput): Promise<{ paymentSessionId: string; orderStatus: CashfreeOrderStatus; cfOrderId: string }> {
  const body = await call<{ payment_session_id: string; order_status: CashfreeOrderStatus; cf_order_id: string | number }>('/orders', {
    method: 'POST',
    headers: headers({ 'x-idempotency-key': input.orderId }),
    body: JSON.stringify({
      order_id: input.orderId,
      order_amount: Math.round(input.amount * 100) / 100,
      order_currency: 'INR',
      customer_details: {
        customer_id: input.customer.id,
        customer_phone: input.customer.phone,
        ...(input.customer.email ? { customer_email: input.customer.email } : {}),
        ...(input.customer.name ? { customer_name: input.customer.name.slice(0, 100) } : {}),
      },
      order_meta: {
        return_url: input.returnUrl,
        ...(input.notifyUrl ? { notify_url: input.notifyUrl } : {}),
      },
      // Every checkout is short-lived (a new order is made for each Pay click), so an old checkout left
      // open can't be paid days later — e.g. after the bill was cancelled. Cashfree's minimum is 15 minutes.
      order_expiry_time: new Date(Date.now() + ORDER_TTL_MINUTES * 60_000).toISOString(),
      ...(input.note ? { order_note: input.note.slice(0, 200) } : {}),
      ...(input.tags ? { order_tags: input.tags } : {}),
    }),
  })
  return { paymentSessionId: body.payment_session_id, orderStatus: body.order_status, cfOrderId: String(body.cf_order_id) }
}

export type CashfreeOrder = { orderId: string; orderStatus: CashfreeOrderStatus; orderAmount: number; orderCurrency: string }

export async function getOrder(orderId: string): Promise<CashfreeOrder> {
  const body = await call<{ order_id: string; order_status: CashfreeOrderStatus; order_amount: number; order_currency: string }>(
    `/orders/${encodeURIComponent(orderId)}`, { method: 'GET', headers: headers() })
  return { orderId: body.order_id, orderStatus: body.order_status, orderAmount: Number(body.order_amount), orderCurrency: body.order_currency }
}

// The successful payment on an order (for its Cashfree payment id and method), if any.
export async function getSuccessfulPayment(orderId: string): Promise<{ cfPaymentId: string; method: string | null } | null> {
  const list = await call<{ cf_payment_id: string | number; payment_status: string; payment_group?: string }[]>(
    `/orders/${encodeURIComponent(orderId)}/payments`, { method: 'GET', headers: headers() })
  const ok = Array.isArray(list) ? list.find(p => p.payment_status === 'SUCCESS') : undefined
  return ok ? { cfPaymentId: String(ok.cf_payment_id), method: ok.payment_group ?? null } : null
}

// The latest payment attempt on an order that is not paid yet: 'none' (checkout closed before paying),
// 'failed' (declined, cancelled or dropped by the payer) or 'pending' (the bank has not answered yet).
export async function lastPaymentAttempt(orderId: string): Promise<'none' | 'failed' | 'pending'> {
  const list = await call<{ payment_status: string; payment_time?: string }[]>(
    `/orders/${encodeURIComponent(orderId)}/payments`, { method: 'GET', headers: headers() })
  if (!Array.isArray(list) || list.length === 0) return 'none'
  const last = [...list].sort((a, b) => (a.payment_time ?? '').localeCompare(b.payment_time ?? '')).at(-1)
  return last && ['PENDING', 'NOT_ATTEMPTED'].includes(last.payment_status) ? 'pending' : 'failed'
}

// Webhook signature: base64(HMAC-SHA256(timestamp + rawBody, secret key)). The raw body must be the
// exact bytes received — never a re-serialised object.
export function verifyWebhookSignature(rawBody: string, timestamp: string | null, signature: string | null): boolean {
  const secret = process.env.CASHFREE_SECRET_KEY
  if (!secret || !timestamp || !signature) return false
  const expected = Buffer.from(createHmac('sha256', secret).update(timestamp + rawBody).digest('base64'))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

// ── Refunds (back to the original payment method) ───────────────────────────────────────────────────

export type CashfreeRefundStatus = 'pending' | 'success' | 'failed'
const refundStatus = (s: string | undefined): CashfreeRefundStatus =>
  s === 'SUCCESS' ? 'success' : s === 'CANCELLED' || s === 'FAILED' ? 'failed' : 'pending'

export async function createRefund(orderId: string, input: { refundId: string; amount: number; note: string }): Promise<{ cfRefundId: string | null; status: CashfreeRefundStatus }> {
  const body = await call<{ cf_refund_id?: string | number; refund_status?: string }>(`/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: 'POST',
    headers: headers({ 'x-idempotency-key': input.refundId }),
    body: JSON.stringify({ refund_amount: Math.round(input.amount * 100) / 100, refund_id: input.refundId, refund_note: input.note.slice(0, 100), refund_speed: 'STANDARD' }),
  })
  return { cfRefundId: body.cf_refund_id != null ? String(body.cf_refund_id) : null, status: refundStatus(body.refund_status) }
}

export async function getRefund(orderId: string, refundId: string): Promise<{ status: CashfreeRefundStatus; cfRefundId: string | null }> {
  const body = await call<{ cf_refund_id?: string | number; refund_status?: string }>(
    `/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`, { method: 'GET', headers: headers() })
  return { status: refundStatus(body.refund_status), cfRefundId: body.cf_refund_id != null ? String(body.cf_refund_id) : null }
}
