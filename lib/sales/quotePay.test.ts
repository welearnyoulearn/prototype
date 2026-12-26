import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quoteLinkExpiry, quotePayBlock, quotePayLeft, splitQuotePayment } from './quotePay'

const base = { status: 'sent' as const, needsApproval: false, planSetAt: null, contactPhone: '9876543210' }

test('a sent, approved, won or plain draft quote can be paid', () => {
  assert.equal(quotePayBlock(base), null)
  assert.equal(quotePayBlock({ ...base, status: 'approved', needsApproval: true }), null)
  assert.equal(quotePayBlock({ ...base, status: 'won' }), null)
  assert.equal(quotePayBlock({ ...base, status: 'draft' }), null)
})

test('a quote waiting for approval, not approved, lost or already on a plan cannot', () => {
  assert.match(quotePayBlock({ ...base, status: 'pending' })!, /approved/)
  assert.match(quotePayBlock({ ...base, status: 'rejected' })!, /not approved/)
  assert.match(quotePayBlock({ ...base, status: 'draft', needsApproval: true })!, /approval/)
  assert.match(quotePayBlock({ ...base, status: 'lost' })!, /lost/)
  assert.match(quotePayBlock({ ...base, status: 'won', planSetAt: '2026-12-20T10:00:00Z' })!, /plan bill/)
})

test('Cashfree needs the contact’s mobile number', () => {
  assert.match(quotePayBlock({ ...base, contactPhone: '' })!, /mobile/)
})

test('what is left to pay never goes below zero and keeps paise exact', () => {
  assert.equal(quotePayLeft(70800, 0), 70800)
  assert.equal(quotePayLeft(70800.1, 0.2), 70799.9)
  assert.equal(quotePayLeft(500, 600), 0)
})

test('the link lasts until the quote’s last day, at least a week and at most 30 days', () => {
  const now = new Date('2026-12-26T06:30:00Z') // 12:00 in India
  // Valid until 10 January: the link works until 23:59:59 India time that day.
  assert.equal(quoteLinkExpiry('2027-01-10', now).toISOString(), '2027-01-10T18:29:59.000Z')
  // Validity ends tomorrow: still a week.
  assert.equal(quoteLinkExpiry('2026-12-27', now).getTime(), now.getTime() + 7 * 86_400_000)
  // No date: a week.
  assert.equal(quoteLinkExpiry(null, now).getTime(), now.getTime() + 7 * 86_400_000)
  // Far away: 30 days.
  assert.equal(quoteLinkExpiry('2027-06-01', now).getTime(), now.getTime() + 30 * 86_400_000)
})

test('a payment fills the plan bill first and the rest is a credit', () => {
  assert.deepEqual(splitQuotePayment(70_800_00, 59_000_00), { applied: 59_000_00, credit: 11_800_00 })
  assert.deepEqual(splitQuotePayment(50_000_00, 59_000_00), { applied: 50_000_00, credit: 0 })
  assert.deepEqual(splitQuotePayment(10_000_00, 0), { applied: 0, credit: 10_000_00 })
})
