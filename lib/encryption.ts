// Secrets WLYL keeps for a school (today: the school's Cashfree secret key, #652) are stored encrypted with
// AES-256-GCM under ENCRYPTION_KEY: 64 hex characters (32 bytes), e.g. `openssl rand -hex 32`.
// Without the key nothing can be saved or read, and the feature that needs it stays off.
// Changing ENCRYPTION_KEY makes every stored secret unreadable: schools would have to enter them again.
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
  return openSecret(sealed, key)
}
