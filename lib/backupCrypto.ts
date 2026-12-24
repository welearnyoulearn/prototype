import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { Transform } from 'node:stream'

// Backup encryption (#616). With BACKUP_ENCRYPTION_KEY set, the gzipped backup is wrapped as
//   MAGIC (8 bytes) | IV (12 bytes) | AES-256-GCM ciphertext | auth tag (16 bytes)
// Restore checks MAGIC: encrypted files need the key, older plain gzip files are read as before.
// Lose the key and the encrypted backups cannot be read, so keep a copy outside Vercel.

export const BACKUP_MAGIC = Buffer.from('WLYLENC1', 'ascii')
const IV_LEN = 12
const TAG_LEN = 16

// 32 bytes as base64 (44 chars) or hex (64 chars). Returns null when unset; throws when set but wrong,
// so a typo never silently produces unencrypted backups.
export function backupKeyFromEnv(raw: string | undefined = process.env.BACKUP_ENCRYPTION_KEY): Buffer | null {
  const v = raw?.trim()
  if (!v) return null
  const key = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, 'hex') : Buffer.from(v, 'base64')
  if (key.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex characters)')
  return key
}

export function isEncryptedBackup(buf: Buffer): boolean {
  return buf.length >= BACKUP_MAGIC.length && buf.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)
}

// A stream stage: plain bytes in, MAGIC | IV | ciphertext | tag out.
export function encryptBackupStream(key: Buffer): Transform {
  const iv = randomBytes(IV_LEN)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  let started = false
  const head = (t: Transform) => { if (!started) { started = true; t.push(Buffer.concat([BACKUP_MAGIC, iv])) } }
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      head(this)
      cb(null, cipher.update(chunk))
    },
    flush(cb) {
      head(this)
      const last = cipher.final()
      if (last.length) this.push(last)
      cb(null, cipher.getAuthTag())
    },
  })
}

// Whole-file decrypt for restore. Plain (older) backups are returned as they are. A missing key, wrong key
// or changed file throws, so nothing is restored from data we cannot trust.
export function openBackup(buf: Buffer, key: Buffer | null = backupKeyFromEnv()): Buffer {
  if (!isEncryptedBackup(buf)) return buf
  if (!key) throw new Error('This backup is encrypted and BACKUP_ENCRYPTION_KEY is not set')
  const min = BACKUP_MAGIC.length + IV_LEN + TAG_LEN
  if (buf.length < min) throw new Error('Encrypted backup is truncated')
  const iv = buf.subarray(BACKUP_MAGIC.length, BACKUP_MAGIC.length + IV_LEN)
  const tag = buf.subarray(buf.length - TAG_LEN)
  const body = buf.subarray(BACKUP_MAGIC.length + IV_LEN, buf.length - TAG_LEN)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  try {
    return Buffer.concat([decipher.update(body), decipher.final()])
  } catch {
    throw new Error('Backup could not be decrypted: wrong BACKUP_ENCRYPTION_KEY or the file was changed')
  }
}
