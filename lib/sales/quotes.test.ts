import assert from 'node:assert/strict'
import test from 'node:test'
import { nextStatus, quoteBodySchema, statusAfterEdit, quoteMessage, quoteNumber, type QuoteState } from './quotes'
import type { QuoteTotals } from './calc'

const owner = { isOwner: true, canApprove: false }
const manager = { isOwner: false, canApprove: true }
const other = { isOwner: false, canApprove: false }
const q = (o: Partial<QuoteState> = {}): QuoteState => ({ status: 'draft', needsApproval: false, hasSchool: false, wasSent: false, ...o })
const to = (r: ReturnType<typeof nextStatus>) => ('to' in r ? r.to : `error: ${r.error}`)

test('a discount within the limit is shared straight away; above it, a sales manager approves first', () => {
  assert.equal(to(nextStatus(q(), 'sent', owner)), 'sent')
  assert.match(to(nextStatus(q({ needsApproval: true }), 'sent', owner)), /approval/)
  assert.equal(to(nextStatus(q({ needsApproval: true }), 'submit', owner)), 'pending')
  assert.match(to(nextStatus(q({ status: 'pending', needsApproval: true }), 'approve', owner)), /sales manager/)
  assert.equal(to(nextStatus(q({ status: 'pending', needsApproval: true }), 'approve', manager)), 'approved')
  assert.equal(to(nextStatus(q({ status: 'approved', needsApproval: true }), 'sent', owner)), 'sent')
  assert.equal(to(nextStatus(q({ status: 'pending', needsApproval: true }), 'reject', manager)), 'rejected')
  assert.match(to(nextStatus(q({ status: 'rejected', needsApproval: true }), 'won', owner)), /not approved/)
})

test('only the owner or a sales manager can act on a quote', () => {
  for (const a of ['submit', 'sent', 'won', 'lost', 'reopen'] as const) assert.match(to(nextStatus(q(), a, other)), /Only the salesperson/)
})

test('won and lost are closed; a won quote with its school added cannot be reopened', () => {
  assert.equal(to(nextStatus(q({ status: 'sent', wasSent: true }), 'won', owner)), 'won')
  assert.match(to(nextStatus(q({ status: 'won' }), 'sent', owner)), /closed/)
  assert.equal(to(nextStatus(q({ status: 'lost', wasSent: true }), 'reopen', owner)), 'sent')
  assert.equal(to(nextStatus(q({ status: 'lost' }), 'reopen', owner)), 'draft')
  assert.match(to(nextStatus(q({ status: 'won', hasSchool: true }), 'reopen', manager)), /already added/)
})

test('changing a quote that needs approval needs a new approval', () => {
  assert.equal(statusAfterEdit('approved', true), 'draft')
  assert.equal(statusAfterEdit('sent', false), 'sent')
  assert.equal(statusAfterEdit('pending', false), 'draft')
  assert.equal(statusAfterEdit('won', false), null)
})

test('quote details are checked and tidied', () => {
  const base = { schoolName: 'Greenwood High', input: { tier: 'standard', term: 'yearly', staff: 5, discountPct: 0 } }
  const ok = quoteBodySchema.safeParse({ ...base, contactPhone: '+91 98765 43210', contactEmail: 'A@B.IN' })
  assert.ok(ok.success)
  assert.equal(ok.data?.contactPhone, '9876543210')
  assert.equal(ok.data?.contactEmail, 'a@b.in')
  assert.ok(!quoteBodySchema.safeParse({ ...base, contactPhone: '12345' }).success)
  assert.ok(!quoteBodySchema.safeParse({ ...base, stateCode: 'XX' }).success)
  assert.ok(!quoteBodySchema.safeParse({ ...base, input: { ...base.input, tier: 'none' } }).success)
  assert.equal(quoteNumber(7, '2026-12-23T10:00:00Z'), 'Q-2026-0007')
})

test('the WhatsApp message carries the pay link only when one was made', () => {
  const totals = {
    term: 'yearly', termLabel: 'Yearly', termPct: 0, termOff: 0, discountPct: 0, discountOff: 0, per: 'a year',
    lines: [{ name: 'Standard plan', qty: 1, detail: '', list: 60000 }], included: [], once: [], onceTotal: 0,
    net: 60000, gst: 10800, total: 70800, firstBill: 70800,
  } as unknown as QuoteTotals
  const base = { number: 'Q-2026-0041', schoolName: 'Sunrise School', contactName: 'Asha', validUntil: null, totals, sender: 'Ravi' }
  assert.doesNotMatch(quoteMessage(base), /UPI/)
  const withLink = quoteMessage({ ...base, payUrl: 'https://payments-test.cashfree.com/links/abc' })
  assert.match(withLink, /\*First payment: ₹70,800\* \(GST included\)\nTo go ahead, pay the first payment by UPI here: https:\/\/payments-test\.cashfree\.com\/links\/abc/)
})
