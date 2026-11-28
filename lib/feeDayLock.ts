import type { PoolClient } from 'pg'

// A day closed in Day Close is locked (#508): no payment dated that day may be recorded, cancelled,
// corrected or approved until an admin reopens it.

export const DAY_CLOSED = 'DAY_CLOSED'

/** Serialises everything that changes one school day's collections. Held until the transaction ends. */
export async function lockFeeDay(client: PoolClient, schoolId: number | string, date: string): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`fee-day:${schoolId}:${date}`])
}

/**
 * The first of these days (YYYY-MM-DD) that is closed, or null. Call inside a transaction, after any
 * fee-year lock: it takes each day's lock, so a close cannot slip in before COMMIT.
 */
export async function findClosedDay(client: PoolClient, schoolId: number | string, dates: string[]): Promise<string | null> {
  for (const date of [...new Set(dates)].sort()) {
    await lockFeeDay(client, schoolId, date)
    const { rowCount } = await client.query(
      `SELECT 1 FROM fee_day_close WHERE school_id = $1 AND close_date = $2 AND is_reopened = FALSE`, [schoolId, date])
    if (rowCount) return date
  }
  return null
}

/** The 409 response body for a change to a closed day. */
export function dayClosedBody(date: string) {
  const label = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return { error: `${label} is closed in Day Close. Reopen that day (Collect → Day Close), then try again.`, code: DAY_CLOSED }
}
