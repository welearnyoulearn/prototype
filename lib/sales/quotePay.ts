// The rules for paying a quote's first payment online when the school accepts it (#657). Pure, so the API, the quote
// page and the tests share them.
import type { QuoteStatus } from './quotes'

const DAY = 86_400_000
export const QUOTE_LINK_MAX_DAYS = 30
export const QUOTE_LINK_MIN_DAYS = 7

export const paise = (n: number) => Math.round(n * 100)

/** Why a pay link can't be made for this quote now, or null when it can. */
export function quotePayBlock(q: { status: QuoteStatus; needsApproval: boolean; planSetAt: string | null; contactPhone: string }): string | null {
  if (q.status === 'pending') return 'Wait for the discount to be approved first'
  if (q.status === 'rejected') return 'The discount was not approved: change the quote and send it for approval again'
  if (q.status === 'lost') return 'This quote is marked lost. Reopen it first'
  if (q.status === 'draft' && q.needsApproval) return 'This discount needs a sales manager’s approval first'
  if (q.planSetAt) return 'The plan is already set from this quote, so the school pays the plan bill instead'
  if (!q.contactPhone) return 'Add the contact’s mobile number to the quote first: Cashfree needs one to take a payment'
  return null
}

/** What is left of the quote's first payment, in rupees, after what the school already paid online. Never below 0. */
export function quotePayLeft(firstBill: number, paid: number): number {
  return Math.max(0, paise(firstBill) - paise(paid)) / 100
}

/**
 * When the link stops working: the end of the quote's last valid day (India time), but at least a week from now so a
 * school that says yes on the last day still has time, and at most 30 days (Cashfree's limit for us).
 */
export function quoteLinkExpiry(validUntil: string | null, now: Date = new Date()): Date {
  const min = now.getTime() + QUOTE_LINK_MIN_DAYS * DAY
  const max = now.getTime() + QUOTE_LINK_MAX_DAYS * DAY
  let end = min
  const m = validUntil ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(validUntil) : null
  if (m) end = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59) - 330 * 60_000
  return new Date(Math.min(max, Math.max(min, end)))
}

/** How a quote payment lands on the plan bill: what the bill takes, and the rest as a credit on the next bill. In paise. */
export function splitQuotePayment(amountPaise: number, billLeftPaise: number): { applied: number; credit: number } {
  const applied = Math.max(0, Math.min(amountPaise, billLeftPaise))
  return { applied, credit: amountPaise - applied }
}
