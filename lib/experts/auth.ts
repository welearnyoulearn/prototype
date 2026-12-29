// Expert portal sign-in (#666). Experts are not school users, so they get their own cookie and session table.
// The cookie holds a random token; only its SHA-256 is stored, so a leaked database can't be used to sign in.
import { cookies } from 'next/headers'
import type { Pool } from 'pg'
import { hashPassword, verifyPasswordForLogin } from '@/lib/auth'

type Db = Pick<Pool, 'query'>
import { newToken, tokenHash } from './auth-tokens'
import type { ExpertKind } from './rules'

export const COOKIE_EXPERT = 'wlyl-expert'
const SESSION_HOURS = 12

export type ExpertSession = { expertId: number; kind: ExpertKind; name: string; status: string }

/** Checks the email and password; returns the expert id, or null. Suspended experts can still sign in to see their bookings. */
export async function checkLogin(db: Db, email: string, password: string): Promise<number | null> {
  const { rows: [e] } = await db.query<{ id: number; password_hash: string | null }>(
    `SELECT id, password_hash FROM experts WHERE LOWER(email) = LOWER($1)`, [email.trim()])
  // Always run the hash check so a wrong email takes as long as a wrong password.
  const ok = await verifyPasswordForLogin(password, e?.password_hash ?? null)
  return e && e.password_hash && ok ? e.id : null
}

export async function startSession(db: Db, expertId: number): Promise<void> {
  const token = newToken()
  await db.query(
    `INSERT INTO expert_login_sessions (token_hash, expert_id, expires_at) VALUES ($1, $2, NOW() + make_interval(hours => $3))`,
    [tokenHash(token), expertId, SESSION_HOURS])
  const store = await cookies()
  store.set(COOKIE_EXPERT, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: SESSION_HOURS * 3600 })
}

export async function getExpertSession(db: Db): Promise<ExpertSession | null> {
  const token = (await cookies()).get(COOKIE_EXPERT)?.value
  if (!token) return null
  const { rows: [row] } = await db.query<{ id: number; kind: ExpertKind; name: string; status: string }>(
    `SELECT e.id, e.kind, e.name, e.status FROM expert_login_sessions s JOIN experts e ON e.id = s.expert_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()`, [tokenHash(token)])
  return row ? { expertId: row.id, kind: row.kind, name: row.name, status: row.status } : null
}

export async function endSession(db: Db): Promise<void> {
  const store = await cookies()
  const token = store.get(COOKIE_EXPERT)?.value
  if (token) await db.query(`UPDATE expert_login_sessions SET revoked_at = NOW() WHERE token_hash = $1`, [tokenHash(token)])
  store.delete(COOKIE_EXPERT)
}

/** Sets the password from an invite link. The link works once and for 7 days. Ends every other session. */
export async function acceptInvite(db: Db, token: string, password: string): Promise<number | null> {
  const hash = await hashPassword(password)
  const { rows: [e] } = await db.query<{ id: number }>(
    `UPDATE experts SET password_hash = $2, invite_token_hash = NULL, invite_expires_at = NULL, updated_at = NOW()
     WHERE invite_token_hash = $1 AND invite_expires_at > NOW() RETURNING id`, [tokenHash(token), hash])
  if (!e) return null
  await db.query(`UPDATE expert_login_sessions SET revoked_at = NOW() WHERE expert_id = $1 AND revoked_at IS NULL`, [e.id])
  return e.id
}
