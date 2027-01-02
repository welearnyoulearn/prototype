// Cashfree webhook helpers with no dependencies, so they can be unit-tested on their own (#650).
// Cashfree signs every webhook: x-webhook-signature = base64(HMAC-SHA256(x-webhook-timestamp + raw body, client secret)).
import { createHmac, timingSafeEqual } from 'node:crypto'

export function cashfreeSignature(rawBody: string, timestamp: string, secret: string): string {
  return createHmac('sha256', secret).update(timestamp + rawBody).digest('base64')
}

export function verifyCashfreeSignature(rawBody: string, timestamp: string | null, signature: string | null, secret: string): boolean {
  if (!timestamp || !signature || !secret) return false
  const expected = Buffer.from(cashfreeSignature(rawBody, timestamp, secret))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

// Our payment link ids: wlyl-bill-<bill id>-<random>. Letters, digits and hyphens only, at most 50 characters.
export const BILL_LINK_ID = /^wlyl-bill-(\d+)-[a-z0-9]{6,12}$/
// Parents' fee links, paid into the school's own Cashfree account (#652): wlyl-fee-<school id>-<transaction id>-<random>.
export const FEE_LINK_ID = /^wlyl-fee-(\d+)-(\d+)-[a-z0-9]{6,12}$/
// A sales quote's first payment, paid when the school accepts it (#657), on WLYL's own Cashfree account:
// wlyl-quote-<quote id>-<random>.
export const QUOTE_LINK_ID = /^wlyl-quote-(\d+)-[a-z0-9]{6,12}$/
// A school buying WhatsApp credits (#696), on WLYL's own Cashfree account: wlyl-wa-<recharge id>-<random>.
export const WA_LINK_ID = /^wlyl-wa-(\d+)-[a-z0-9]{6,12}$/
// A parent buying the AI tutor add-on for one child (#697), on WLYL's own Cashfree account: wlyl-ai-<order id>-<random>.
export const AI_LINK_ID = /^wlyl-ai-(\d+)-[a-z0-9]{6,12}$/

// Which school a fee link belongs to, read from its id: tells the webhook whose secret checks the signature.
export function feeLinkSchoolId(linkId: string | null): number | null {
  const m = linkId ? FEE_LINK_ID.exec(linkId) : null
  return m ? Number(m[1]) : null
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
}

function linkIdFromObject(obj: Record<string, unknown> | null): string | null {
  if (!obj) return null
  const data = asRecord(obj.data) ?? obj
  if (typeof data.link_id === 'string') return data.link_id
  // Payment webhooks for an order made from a link carry the link id in the order's tags.
  const tags = asRecord(asRecord(data.order)?.order_tags)
  if (tags && typeof tags.link_id === 'string') return tags.link_id
  return null
}

// The webhook body is JSON, though Cashfree's link docs say it may come as form data: read either.
// Returns the payment link id the event is about, or null. The id is only a pointer: the caller reads
// the link's real state from Cashfree before changing anything.
export function webhookLinkId(rawBody: string): { linkId: string | null; type: string | null } {
  try {
    const obj = asRecord(JSON.parse(rawBody))
    return { linkId: linkIdFromObject(obj), type: typeof obj?.type === 'string' ? obj.type : null }
  } catch { /* not JSON: try form data */ }
  const form = new URLSearchParams(rawBody)
  const type = form.get('type')
  const direct = form.get('link_id') ?? form.get('data[link_id]')
  if (direct) return { linkId: direct, type }
  const data = form.get('data')
  if (data) {
    try { return { linkId: linkIdFromObject(asRecord(JSON.parse(data))), type } } catch { /* fall through */ }
  }
  return { linkId: null, type }
}
