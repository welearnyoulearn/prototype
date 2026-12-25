import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decryptSecret, encryptSecret, encryptionKey } from './encryption'

test('encryptionKey needs exactly 64 hex characters', () => {
  assert.equal(encryptionKey(undefined), null)
  assert.equal(encryptionKey(''), null)
  assert.equal(encryptionKey('abc'), null)
  assert.equal(encryptionKey('z'.repeat(64)), null)
  assert.equal(encryptionKey('a'.repeat(64))?.length, 32)
})

test('a secret comes back only with the same key', () => {
  const key = encryptionKey('1f'.repeat(32))
  const other = encryptionKey('2e'.repeat(32))
  const sealed = encryptSecret('cfsk_ma_test_123', key)
  assert.notEqual(sealed, 'cfsk_ma_test_123')
  assert.ok(!sealed.includes('cfsk'))
  assert.equal(decryptSecret(sealed, key), 'cfsk_ma_test_123')
  assert.throws(() => decryptSecret(sealed, other))
  assert.throws(() => encryptSecret('x', null), /ENCRYPTION_KEY/)
})
