// Two-step sign-in for WLYL staff (#620): the short-lived ticket between the password and the code, and checking a
// code against the database so it can be used only once.
import jwt from 'jsonwebtoken'
import pool from '@/lib/db'
import { JWT_SECRET } from '@/lib/auth-constants'
import { checkTotp, hashRecoveryCode, looksLikeRecoveryCode, openSecret, sealSecret, secretKeyFrom } from './totp'

const TICKET_AUDIENCE = 'wlyl-platform-two-step'
const key = () => secretKeyFrom(JWT_SECRET)

export const sealTwoStepSecret = (secret: string) => sealSecret(secret, key())
export const openTwoStepSecret = (sealed: string) => openSecret(sealed, key())

/** Proves the password was right. Good for 5 minutes, and only for the code step. */
export function signTwoStepTicket(userId: number): string {
  return jwt.sign({ uid: userId }, JWT_SECRET, { audience: TICKET_AUDIENCE, expiresIn: '5m' })
}
export function readTwoStepTicket(ticket: unknown): number | null {
  if (typeof ticket !== 'string') return null
  try {
    const p = jwt.verify(ticket, JWT_SECRET, { audience: TICKET_AUDIENCE }) as { uid?: unknown }
    return Number.isInteger(p.uid) ? (p.uid as number) : null
  } catch { return null }
}

export type SecondStep = { method: 'code' } | { method: 'recovery'; remaining: number }

/**
 * Checks a 6-digit code or a recovery code for someone with two-step sign-in on. Each code works once: the code's
 * time step and a used recovery code are written in the same UPDATE that accepts them.
 */
export async function redeemSecondStep(userId: number, input: unknown): Promise<SecondStep | null> {
  if (typeof input !== 'string' || input.length > 40) return null
  const { rows: [u] } = await pool.query<{ two_step_secret: string | null; two_step_last_step: string | null }>(
    `SELECT two_step_secret, two_step_last_step FROM users WHERE id = $1 AND two_step_enabled_at IS NOT NULL`, [userId])
  if (!u?.two_step_secret) return null

  if (looksLikeRecoveryCode(input)) {
    const { rows } = await pool.query<{ left: number }>(
      `UPDATE users SET two_step_recovery = two_step_recovery - $2::text
       WHERE id = $1 AND two_step_recovery ? $2::text RETURNING jsonb_array_length(two_step_recovery) AS left`,
      [userId, hashRecoveryCode(input)])
    return rows.length ? { method: 'recovery', remaining: rows[0].left } : null
  }

  let secret: string
  try { secret = openTwoStepSecret(u.two_step_secret) } catch { console.error('[two-step] secret could not be opened for user', userId); return null }
  const last = u.two_step_last_step === null ? null : Number(u.two_step_last_step)
  const step = checkTotp(secret, input, Date.now(), last)
  if (step === null) return null
  const { rowCount } = await pool.query(
    `UPDATE users SET two_step_last_step = $2 WHERE id = $1 AND (two_step_last_step IS NULL OR two_step_last_step < $2)`, [userId, step])
  return rowCount ? { method: 'code' } : null
}
