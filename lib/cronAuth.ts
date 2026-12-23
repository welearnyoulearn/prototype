import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'

// One check for every scheduled job and for /api/restore (#603).
// Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. A missing secret
// refuses the call (fail closed) instead of leaving the job open, and the
// header is compared in constant time so its value can't be guessed byte by byte.

/** True when `header` is exactly `Bearer <secret>`, compared in constant time. */
export function bearerMatches(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8')
  const given = Buffer.from(header ?? '', 'utf8')
  if (given.length !== expected.length) return false
  return timingSafeEqual(given, expected)
}

/** null when the call carries the cron secret, else the status to refuse with. */
export function checkCronAuth(req: NextRequest): 401 | 503 | null {
  const secret = process.env.CRON_SECRET
  if (!secret) return 503
  return bearerMatches(req.headers.get('authorization'), secret) ? null : 401
}

/** null when allowed, else a ready refusal for a cron route to return. */
export function cronAuthResponse(req: NextRequest, label: string): NextResponse | null {
  const status = checkCronAuth(req)
  if (status === 503) {
    console.error(`[${label}] CRON_SECRET is not configured`)
    return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 503 })
  }
  if (status === 401) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return null
}

/**
 * Restore writes rows into the live database, so it takes its own secret.
 * RESTORE_SECRET is used when set; until it is set, CRON_SECRET still works so
 * restore isn't broken on deploy (a warning is logged on each use).
 */
export function checkRestoreAuth(req: NextRequest): 401 | 503 | null {
  const restoreSecret = process.env.RESTORE_SECRET
  const secret = restoreSecret || process.env.CRON_SECRET
  if (!secret) return 503
  if (!bearerMatches(req.headers.get('authorization'), secret)) return 401
  if (!restoreSecret) console.warn('[restore] RESTORE_SECRET is not set; accepted CRON_SECRET instead')
  return null
}
