import test from 'node:test'
import assert from 'node:assert/strict'
import { base32Decode, base32Encode, checkTotp, hashRecoveryCode, newRecoveryCodes, newTotpSecret, openSecret, otpauthUri, sealSecret, secretKeyFrom, totpAt } from './totp'

// RFC 6238 appendix B, SHA-1 secret "12345678901234567890", last 6 digits.
const RFC = base32Encode(Buffer.from('12345678901234567890'))

test('matches the RFC 6238 test vectors', () => {
  assert.equal(totpAt(RFC, Math.floor(59 / 30)), '287082')
  assert.equal(totpAt(RFC, Math.floor(1111111109 / 30)), '081804')
  assert.equal(totpAt(RFC, Math.floor(1234567890 / 30)), '005924')
  assert.equal(totpAt(RFC, Math.floor(2000000000 / 30)), '279037')
})

test('base32 round trip', () => {
  const s = newTotpSecret()
  assert.equal(s.length, 32)
  assert.equal(base32Encode(base32Decode(s)), s)
})

test('accepts one step of drift, refuses reuse and nonsense', () => {
  const s = newTotpSecret(); const now = 1_700_000_000_000; const step = Math.floor(now / 30000)
  assert.equal(checkTotp(s, totpAt(s, step), now), step)
  assert.equal(checkTotp(s, totpAt(s, step - 1), now), step - 1)
  assert.equal(checkTotp(s, totpAt(s, step + 1), now), step + 1)
  assert.equal(checkTotp(s, totpAt(s, step - 2), now), null)
  assert.equal(checkTotp(s, totpAt(s, step), now, step), null, 'same code twice')
  assert.equal(checkTotp(s, '12345', now), null)
  assert.equal(checkTotp(s, 'abcdef', now), null)
})

test('recovery codes, sealed secrets and the app link', () => {
  const codes = newRecoveryCodes()
  assert.equal(codes.length, 8)
  assert.equal(new Set(codes).size, 8)
  assert.match(codes[0], /^[a-z2-7]{5}-[a-z2-7]{5}$/)
  assert.equal(hashRecoveryCode(codes[0].toUpperCase().replace('-', ' ')), hashRecoveryCode(codes[0]))
  const key = secretKeyFrom('test'); const s = newTotpSecret()
  assert.equal(openSecret(sealSecret(s, key), key), s)
  assert.throws(() => openSecret(sealSecret(s, key), secretKeyFrom('other')))
  assert.match(otpauthUri('a@b.com', s), /^otpauth:\/\/totp\/WLYL%20Platform%20Admin%3Aa%40b\.com\?secret=/)
})
