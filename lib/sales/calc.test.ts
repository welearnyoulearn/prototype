import assert from 'node:assert/strict'
import test from 'node:test'
import { priceQuote, staffPacks, type QuotePlan } from './calc'
import { DEFAULT_SALES_SETTINGS as S, readSettings } from './settings'

const basic: QuotePlan = { tier: 'basic', name: 'Basic', monthly: 499, yearly: 4990, staffLimit: 3 }
const standard: QuotePlan = { tier: 'standard', name: 'Standard', monthly: 999, yearly: 9990, staffLimit: 5 }
const premium: QuotePlan = { tier: 'premium', name: 'Premium', monthly: 1999, yearly: 19990, staffLimit: null }
const q = (o: Partial<Parameters<typeof priceQuote>[2]> = {}) => ({ tier: 'standard' as const, term: 'yearly' as const, staff: 5, addons: {}, oneTime: {}, discountPct: 0, ...o })

test('a plain yearly quote is the list price plus 18% GST', () => {
  const t = priceQuote(S, standard, q())
  assert.equal(t.list, 9990); assert.equal(t.net, 9990); assert.equal(t.gst, 1798); assert.equal(t.total, 11788)
  assert.equal(t.firstBill, 11788); assert.equal(t.needsApproval, false); assert.equal(t.billingPeriod, 'yearly')
})

test('staff over the plan limit add packs of 5; unlimited plans add none', () => {
  assert.equal(staffPacks(S, basic, 3), 0)
  assert.equal(staffPacks(S, basic, 4), 1)
  assert.equal(staffPacks(S, basic, 9), 2)
  assert.equal(staffPacks(S, premium, 500), 0)
  const t = priceQuote(S, basic, q({ tier: 'basic', staff: 9, term: 'monthly' }))
  assert.deepEqual(t.lines.map(l => [l.id, l.qty, l.list]), [['plan', 1, 499], ['staff', 2, 398]])
  assert.ok(priceQuote(S, premium, q({ tier: 'premium', staff: 80 })).included.includes('Extra staff logins'))
})

test('3 years: three yearly prices, then the 3-year discount, then the salesperson’s', () => {
  const t = priceQuote(S, standard, q({ term: 'three', discountPct: 5 }))
  assert.equal(t.list, 29970)
  assert.equal(t.termOff, 2997)            // 10%
  assert.equal(t.net, Math.round(26973 * 0.95))
  assert.equal(t.planPrice, Math.round(Math.round(9990 * 0.9) * 0.95))   // a year, for setting the school's plan
})

test('a discount above the limit needs approval, and nothing goes above the highest discount', () => {
  assert.equal(priceQuote(S, standard, q({ discountPct: 10 })).needsApproval, false)
  assert.equal(priceQuote(S, standard, q({ discountPct: 12 })).needsApproval, true)
  const capped = priceQuote(S, standard, q({ discountPct: 40 }))
  assert.equal(capped.discountPct, 20); assert.equal(capped.overMax, true); assert.equal(capped.net, 7992)
})

test('one-time charges get no discount, carry their own GST and join the first bill', () => {
  const t = priceQuote(S, standard, q({ discountPct: 10, oneTime: { import: 1, training: 2, setup: 1 } }))
  assert.equal(t.onceNet, 2000 + 3000)
  assert.equal(t.onceGst, 900)
  assert.equal(t.firstBill, t.total + 5900)
})

test('add-ons only on the plans that offer them', () => {
  assert.equal(priceQuote(S, basic, q({ tier: 'basic', staff: 3, addons: { wa: 2 } })).lines.length, 1)
  const t = priceQuote(S, standard, q({ addons: { wa: 2 } }))
  assert.deepEqual(t.lines.at(-1), { id: 'wa', name: 'Extra WhatsApp messages', detail: '1,000 messages a month', qty: 2, list: 4000 })
})

test('broken saved settings fall back to the defaults', () => {
  assert.deepEqual(readSettings(null), S)
  assert.deepEqual(readSettings({ gstPct: 'x' }), S)
  assert.equal(readSettings({ gstPct: 12 }).gstPct, 12)
  assert.deepEqual(readSettings({ approvalAbovePct: 30, maxDiscountPct: 20 }), S)
})
