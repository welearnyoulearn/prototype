// Secrets WLYL keeps for a school (today: the school's Cashfree secret key, #652) are stored encrypted with
// AES-256-GCM under ENCRYPTION_KEY: 64 hex characters (32 bytes), e.g. `openssl rand -hex 32`.
// Without the key nothing can be saved or read, and the feature that needs it stays off.
// Changing ENCRYPTION_KEY makes every stored secret unreadable: schools would have to enter them again.
import { createDecipheriv } from 'crypto'
import { openSecret, sealSecret } from './staff/totp'

export function encryptionKey(raw: string | undefined = process.env.ENCRYPTION_KEY): Buffer | null {
  const hex = raw?.trim() ?? ''
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return null
  return Buffer.from(hex, 'hex')
}

export const encryptionReady = () => encryptionKey() !== null

export function encryptSecret(secret: string, key: Buffer | null = encryptionKey()): string {
  if (!key) throw new Error('ENCRYPTION_KEY is not set')
  return sealSecret(secret, key)
}

// Throws when the key is missing or wrong, or the stored value was changed.
export function decryptSecret(sealed: string, key: Buffer | null = encryptionKey()): string {
  if (!key) throw new Error('ENCRYPTION_KEY is not set')
  const legacy = /^([0-9a-f]{24}):([0-9a-f]{32}):([0-9a-f]+)$/i.exec(sealed)
  if (legacy) return openLegacy(legacy[1], legacy[2], legacy[3], key)
  return openSecret(sealed, key)
}

// Secrets saved by the June 2026 online-payments branch, under the same ENCRYPTION_KEY: <iv>:<tag>:<data>, hex.
function openLegacy(ivHex: string, tagHex: string, dataHex: string, key: Buffer): string {
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'))
  d.setAuthTag(Buffer.from(tagHex, 'hex'))
  return Buffer.concat([d.update(Buffer.from(dataHex, 'hex')), d.final()]).toString('utf8')
}
