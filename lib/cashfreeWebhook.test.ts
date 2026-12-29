import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BILL_LINK_ID, FEE_LINK_ID, QUOTE_LINK_ID, cashfreeSignature, feeLinkSchoolId, verifyCashfreeSignature, webhookLinkId } from './cashfreeWebhook'

const SECRET = 'test-secret-not-real'

test('a signature made with the secret is accepted; anything else is not', () => {
  const body = JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: 'wlyl-bill-12-a1b2c3d4e5' } })
  const sig = cashfreeSignature(body, '1735150000000', SECRET)
  assert.ok(verifyCashfreeSignature(body, '1735150000000', sig, SECRET))
  assert.ok(!verifyCashfreeSignature(body + ' ', '1735150000000', sig, SECRET), 'body changed')
  assert.ok(!verifyCashfreeSignature(body, '1735150000001', sig, SECRET), 'timestamp changed')
  assert.ok(!verifyCashfreeSignature(body, '1735150000000', sig, 'other-secret'), 'wrong secret')
  assert.ok(!verifyCashfreeSignature(body, null, sig, SECRET), 'no timestamp')
  assert.ok(!verifyCashfreeSignature(body, '1735150000000', null, SECRET), 'no signature')
  assert.ok(!verifyCashfreeSignature(body, '1735150000000', 'short', SECRET), 'malformed signature')
})

test('the link id is read from a JSON or a form-data webhook', () => {
  assert.deepEqual(webhookLinkId(JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: 'wlyl-bill-3-abcdef12' } })),
    { linkId: 'wlyl-bill-3-abcdef12', type: 'PAYMENT_LINK_EVENT' })
  assert.equal(webhookLinkId(JSON.stringify({ data: { order: { order_tags: { link_id: 'wlyl-bill-4-abcdef12' } } } })).linkId, 'wlyl-bill-4-abcdef12')
  assert.equal(webhookLinkId('type=PAYMENT_LINK_EVENT&link_id=wlyl-bill-5-abcdef12').linkId, 'wlyl-bill-5-abcdef12')
  assert.equal(webhookLinkId('not a webhook').linkId, null)
})

test('only our own bill links match', () => {
  assert.ok(BILL_LINK_ID.test('wlyl-bill-12-a1b2c3d4e5'))
  assert.ok(!BILL_LINK_ID.test('wlyl-bill-12-A1B2C3D4E5'))
  assert.ok(!BILL_LINK_ID.test('other-link'))
  assert.ok(!BILL_LINK_ID.test('wlyl-bill-x-a1b2c3d4e5'))
})

test('fee links name their school, and bill and fee links never match each other', () => {
  assert.equal(feeLinkSchoolId('wlyl-fee-7-1234-a1b2c3d4'), 7)
  assert.equal(feeLinkSchoolId('wlyl-fee-7-a1b2c3d4'), null)
  assert.equal(feeLinkSchoolId('wlyl-bill-7-a1b2c3d4'), null)
  assert.equal(feeLinkSchoolId(null), null)
  assert.ok(FEE_LINK_ID.test('wlyl-fee-12-99-a1b2c3d4e5'))
  assert.ok(!FEE_LINK_ID.test('wlyl-fee-12-99-A1B2C3D4E5'))
  assert.ok(!BILL_LINK_ID.test('wlyl-fee-12-99-a1b2c3d4e5'))
  assert.ok(!FEE_LINK_ID.test('wlyl-bill-12-a1b2c3d4e5'))
})

test('quote links match only themselves', () => {
  assert.ok(QUOTE_LINK_ID.test('wlyl-quote-41-a1b2c3d4e5'))
  assert.equal(QUOTE_LINK_ID.exec('wlyl-quote-41-a1b2c3d4e5')?.[1], '41')
  assert.ok(!QUOTE_LINK_ID.test('wlyl-quote-41-A1B2C3D4E5'))
  assert.ok(!QUOTE_LINK_ID.test('wlyl-bill-41-a1b2c3d4e5'))
  assert.ok(!BILL_LINK_ID.test('wlyl-quote-41-a1b2c3d4e5'))
  assert.ok(!FEE_LINK_ID.test('wlyl-quote-41-a1b2c3d4e5'))
})
