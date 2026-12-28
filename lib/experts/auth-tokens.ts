// Random tokens for expert invites and sign-ins (#666); only their SHA-256 is stored.
import { createHash, randomBytes } from 'node:crypto'

export const INVITE_DAYS = 7
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
export const newToken = () => randomBytes(32).toString('base64url')
