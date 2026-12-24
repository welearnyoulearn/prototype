import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { gzipSync, gunzipSync } from 'node:zlib'
import { backupKeyFromEnv, encryptBackupStream, isEncryptedBackup, openBackup } from './backupCrypto'

async function encrypt(plain: Buffer, key: Buffer): Promise<Buffer> {
  const out: Buffer[] = []
  // Several chunks, like gzip output arriving in pieces.
  const src = Readable.from([plain.subarray(0, 5), plain.subarray(5, 100), plain.subarray(100)])
  for await (const c of src.pipe(encryptBackupStream(key))) out.push(c as Buffer)
  return Buffer.concat(out)
}

test('round trip: encrypted backup opens with the key', async () => {
  const key = randomBytes(32)
  const gz = gzipSync(Buffer.from('{"type":"row"}\n'.repeat(500)))
  const enc = await encrypt(gz, key)
  assert.ok(isEncryptedBackup(enc))
  assert.ok(!enc.includes(gz.subarray(10, 40)))
  assert.equal(gunzipSync(openBackup(enc, key)).toString().split('\n').length, 501)
})

test('wrong key, changed file or missing key is refused', async () => {
  const key = randomBytes(32)
  const enc = await encrypt(gzipSync(Buffer.from('hello')), key)
  assert.throws(() => openBackup(enc, randomBytes(32)), /could not be decrypted/)
  const bad = Buffer.from(enc); bad[bad.length - 20] ^= 1
  assert.throws(() => openBackup(bad, key), /could not be decrypted/)
  assert.throws(() => openBackup(enc, null), /not set/)
})

test('older plain backups are read as they are', () => {
  const gz = gzipSync(Buffer.from('plain'))
  assert.equal(openBackup(gz, null), gz)
})

test('key from env: hex or base64, 32 bytes, unset is null', () => {
  const k = randomBytes(32)
  assert.deepEqual(backupKeyFromEnv(k.toString('hex')), k)
  assert.deepEqual(backupKeyFromEnv(k.toString('base64')), k)
  assert.equal(backupKeyFromEnv(''), null)
  assert.equal(backupKeyFromEnv(undefined), null)
  assert.throws(() => backupKeyFromEnv('short'), /32 bytes/)
})
