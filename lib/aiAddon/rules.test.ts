import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectiveTier, extendUntil, gstInside, periodEnds, periodKey, purchaseProblem, settingsProblem, type AddonSettings } from './rules'

const S: AddonSettings = { priceRupees: 99, gstPercent: 18, days: 365, questionCap: 60, capPeriod: 'month', salesOpen: true }

test('periods follow the Indian calendar, not UTC', () => {
  // 31 Dec 2026, 20:00 UTC is 1 Jan 2027, 01:30 IST.
  const at = new Date('2026-12-31T20:00:00Z')
  assert.equal(periodKey(at, 'day'), '2027-01-01')
  assert.equal(periodKey(at, 'month'), '2027-01')
  // 1 Jan 2027 is a Friday: its week starts on Monday 28 Dec 2026.
  assert.equal(periodKey(at, 'week'), 'w2026-12-28')
  assert.equal(periodKey(new Date('2027-01-03T18:29:00Z'), 'week'), 'w2026-12-28') // Sunday 23:59 IST
  assert.equal(periodKey(new Date('2027-01-03T18:31:00Z'), 'week'), 'w2027-01-04') // Monday 00:01 IST
})

test('a period ends at midnight IST', () => {
  const at = new Date('2027-01-15T10:00:00Z')
  assert.equal(periodEnds(at, 'day').toISOString(), '2027-01-15T18:30:00.000Z')
  assert.equal(periodEnds(at, 'month').toISOString(), '2027-01-31T18:30:00.000Z')
  assert.equal(periodEnds(at, 'week').toISOString(), '2027-01-17T18:30:00.000Z') // Friday → Sunday night
  assert.equal(periodEnds(new Date('2027-12-20T00:00:00Z'), 'month').toISOString(), '2027-12-31T18:30:00.000Z')
})

test('buying again adds to what is left', () => {
  const now = new Date('2027-01-01T00:00:00Z')
  assert.equal(extendUntil(null, now, 365).toISOString(), '2028-01-01T00:00:00.000Z')
  assert.equal(extendUntil(new Date('2026-06-01T00:00:00Z'), now, 10).toISOString(), '2027-01-11T00:00:00.000Z')
  assert.equal(extendUntil(new Date('2027-03-01T00:00:00Z'), now, 10).toISOString(), '2027-03-11T00:00:00.000Z')
})

test('the add-on raises a student to AI Pro, the school’s own AI Pro wins', () => {
  assert.deepEqual(effectiveTier('none', true), { tier: 'ai_pro', source: 'addon' })
  assert.deepEqual(effectiveTier('ai_basic', true), { tier: 'ai_pro', source: 'addon' })
  assert.deepEqual(effectiveTier('ai_pro', true), { tier: 'ai_pro', source: 'school' })
  assert.deepEqual(effectiveTier('ai_basic', false), { tier: 'ai_basic', source: 'school' })
  assert.deepEqual(effectiveTier('none', false), { tier: 'none', source: 'none' })
})

test('when a parent can buy', () => {
  const ok = { schoolAllows: true, schoolTier: 'none' as const, phoneOk: true }
  assert.equal(purchaseProblem(S, ok), null)
  assert.match(purchaseProblem({ ...S, salesOpen: false }, ok) ?? '', /on sale/)
  assert.match(purchaseProblem({ ...S, priceRupees: 0 }, ok) ?? '', /on sale/)
  assert.match(purchaseProblem(S, { ...ok, schoolAllows: false }) ?? '', /school hasn’t/)
  assert.match(purchaseProblem(S, { ...ok, schoolTier: 'ai_pro' }) ?? '', /already/)
  assert.match(purchaseProblem(S, { ...ok, phoneOk: false }) ?? '', /mobile/)
})

test('GST inside a price that includes it', () => {
  assert.equal(gstInside(9900, 18), 1510) // ₹99 = ₹83.90 + ₹15.10
  assert.equal(gstInside(9900, 0), 0)
})

test('settings checks', () => {
  assert.equal(settingsProblem(S), null)
  assert.ok(settingsProblem({ ...S, days: 0 }))
  assert.ok(settingsProblem({ ...S, questionCap: 0 }))
  assert.ok(settingsProblem({ ...S, questionCap: 1.5 }))
  assert.ok(settingsProblem({ ...S, capPeriod: 'year' as never }))
})

test('add-on payment links have their own ids, apart from bills, quotes and credits', async () => {
  const { AI_LINK_ID, BILL_LINK_ID, WA_LINK_ID, webhookLinkId } = await import('../cashfreeWebhook')
  const id = 'wlyl-ai-17-a1b2c3d4e5'
  assert.ok(AI_LINK_ID.test(id))
  assert.ok(id.length <= 50)
  assert.ok(!BILL_LINK_ID.test(id) && !WA_LINK_ID.test(id))
  assert.ok(!AI_LINK_ID.test('wlyl-wa-17-a1b2c3d4e5'))
  assert.equal(webhookLinkId(JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: id } })).linkId, id)
})
