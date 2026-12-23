import { createHash } from 'crypto'
import type { NextRequest } from 'next/server'
import pool from './db'

// maxAttempts applies to one device guessing one account (address + identifier).
// ipAttempts / identityAttempts, when given, set looser separate caps (#610):
//  - per address, so a whole school behind one internet connection isn't locked out by a few typos;
//  - per account from anywhere, so guessing one password from many addresses still stops,
//    while one attacker can't lock a teacher or parent out with 8 wrong tries.
// Without them, the address and the account each get maxAttempts (the old behaviour).
type Limit = {
  maxAttempts: number
  windowSeconds: number
  blockSeconds: number
  ipAttempts?: number
  identityAttempts?: number
}

export const LOGIN_LIMIT: Limit = { maxAttempts: 8, windowSeconds: 15 * 60, blockSeconds: 15 * 60, ipAttempts: 100, identityAttempts: 30 }
export const RECOVERY_LIMIT: Limit = { maxAttempts: 4, windowSeconds: 60 * 60, blockSeconds: 60 * 60, ipAttempts: 40, identityAttempts: 10 }
// One-off secrets (first platform admin setup): the strict old rule, one counter per address and identifier.
export const STRICT_LIMIT: Limit = { maxAttempts: 8, windowSeconds: 15 * 60, blockSeconds: 15 * 60 }

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function clientAddress(req: NextRequest): string {
  return (req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || req.headers.get('x-real-ip')?.trim()
    || 'unknown').slice(0, 128)
}

async function consume(key: string, limit: Limit, maxAttempts = limit.maxAttempts): Promise<boolean> {
  const result = await pool.query<{ blocked: boolean }>(
    `WITH cleanup AS (
       DELETE FROM auth_rate_limits WHERE updated_at < NOW() - INTERVAL '7 days'
     )
     INSERT INTO auth_rate_limits (key_hash, attempts, window_started_at, blocked_until, updated_at)
     VALUES ($1, 1, NOW(), NULL, NOW())
     ON CONFLICT (key_hash) DO UPDATE SET
       attempts = CASE
         WHEN auth_rate_limits.window_started_at <= NOW() - make_interval(secs => $2) THEN 1
         ELSE auth_rate_limits.attempts + 1
       END,
       window_started_at = CASE
         WHEN auth_rate_limits.window_started_at <= NOW() - make_interval(secs => $2) THEN NOW()
         ELSE auth_rate_limits.window_started_at
       END,
       blocked_until = CASE
         WHEN auth_rate_limits.blocked_until > NOW() THEN auth_rate_limits.blocked_until
         WHEN auth_rate_limits.window_started_at <= NOW() - make_interval(secs => $2) THEN NULL
         WHEN auth_rate_limits.attempts + 1 >= $3 THEN NOW() + make_interval(secs => $4)
         ELSE NULL
       END,
       updated_at = NOW()
     RETURNING blocked_until > NOW() AS blocked`,
    [digest(key), limit.windowSeconds, maxAttempts, limit.blockSeconds],
  )
  return result.rows[0]?.blocked !== true
}

export async function checkAuthRateLimit(
  req: NextRequest,
  scope: string,
  identifier: string,
  limit: Limit,
): Promise<boolean> {
  const normalized = identifier.trim().toLowerCase().slice(0, 320)
  const ip = clientAddress(req)
  if (limit.ipAttempts === undefined && limit.identityAttempts === undefined) {
    const [ipAllowed, identityAllowed] = await Promise.all([
      consume(`${scope}:ip:${ip}`, limit),
      consume(`${scope}:identity:${normalized}`, limit),
    ])
    return ipAllowed && identityAllowed
  }
  const results = await Promise.all([
    consume(`${scope}:pair:${ip}:${normalized}`, limit),
    consume(`${scope}:ip:${ip}`, limit, limit.ipAttempts ?? limit.maxAttempts),
    consume(`${scope}:identity:${normalized}`, limit, limit.identityAttempts ?? limit.maxAttempts),
  ])
  return results.every(Boolean)
}

// Atomic counter for quotas that must hold under concurrent requests. False once the key reaches max.
export async function reserveCount(key: string, max: number): Promise<boolean> {
  const { rows } = await pool.query(
    `INSERT INTO auth_rate_limits (key_hash, attempts) VALUES ($1, 1)
     ON CONFLICT (key_hash) DO UPDATE SET attempts = auth_rate_limits.attempts + 1, updated_at = NOW()
     WHERE auth_rate_limits.attempts < $2
     RETURNING attempts`,
    [digest(key), max],
  )
  return rows.length > 0
}

export async function releaseCount(key: string): Promise<void> {
  await pool.query(
    `UPDATE auth_rate_limits SET attempts = GREATEST(attempts - 1, 0), updated_at = NOW() WHERE key_hash = $1`,
    [digest(key)],
  ).catch(err => console.error('[rate-limit] releaseCount failed', err))
}

export async function clearAuthRateLimit(req: NextRequest, scope: string, identifier: string): Promise<void> {
  const normalized = identifier.trim().toLowerCase().slice(0, 320)
  const ip = clientAddress(req)
  // The address counter is never cleared on success (#610): otherwise anyone with one working
  // account could reset it between guesses at other accounts.
  await pool.query(
    `DELETE FROM auth_rate_limits WHERE key_hash = ANY($1::text[])`,
    [[digest(`${scope}:pair:${ip}:${normalized}`), digest(`${scope}:identity:${normalized}`)]],
  )
}
