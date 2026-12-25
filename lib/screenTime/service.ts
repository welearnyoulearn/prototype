// Screen Time (#647): a parent's settings for a child, and the child's active time per day.
import type { Pool } from 'pg'
import { buildStatus, creditedSeconds, istDay, KEEP_DAYS, type EyeMode, type ScreenTimeStatus } from './rules'

type Db = Pick<Pool, 'query'>
export type Child = { studentId: number; schoolId: number }
export type Settings = { limitMinutes: number | null; eyeMode: EyeMode; updatedAt: string | null }

const DEFAULTS: Settings = { limitMinutes: null, eyeMode: 'evening', updatedAt: null }

export async function getSettings(db: Db, child: Child): Promise<Settings> {
  const { rows: [row] } = await db.query<{ daily_limit_minutes: number | null; eye_mode: EyeMode; updated_at: Date }>(
    `SELECT daily_limit_minutes, eye_mode, updated_at FROM student_screen_time_settings WHERE student_id = $1 AND school_id = $2`,
    [child.studentId, child.schoolId])
  if (!row) return DEFAULTS
  return { limitMinutes: row.daily_limit_minutes, eyeMode: row.eye_mode, updatedAt: row.updated_at.toISOString() }
}

export async function saveSettings(db: Db, parentId: number, child: Child, input: { limitMinutes: number | null; eyeMode: EyeMode }): Promise<Settings> {
  await db.query(
    `INSERT INTO student_screen_time_settings (student_id, school_id, daily_limit_minutes, eye_mode, updated_by_parent_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (student_id) DO UPDATE SET daily_limit_minutes = EXCLUDED.daily_limit_minutes, eye_mode = EXCLUDED.eye_mode,
       updated_by_parent_id = EXCLUDED.updated_by_parent_id, updated_at = NOW()`,
    [child.studentId, child.schoolId, input.limitMinutes, input.eyeMode, parentId])
  return getSettings(db, child)
}

async function usedToday(db: Db, child: Child, day: string): Promise<number> {
  const { rows: [row] } = await db.query<{ seconds: number }>(
    `SELECT seconds FROM student_screen_time_days WHERE student_id = $1 AND day = $2::date`, [child.studentId, day])
  return row?.seconds ?? 0
}

export async function getStatus(db: Db, child: Child, enabled: boolean, now: Date = new Date()): Promise<ScreenTimeStatus> {
  const settings = await getSettings(db, child)
  const used = enabled ? await usedToday(db, child, istDay(now)) : 0
  return buildStatus({ enabled, limitMinutes: settings.limitMinutes, usedSeconds: used, eyeMode: settings.eyeMode }, now)
}

/**
 * Adds the seconds a portal tab or the app reports. The row is locked while the credit is worked out, so two
 * reports at once can't both count. Time is not added past the limit.
 */
export async function recordUse(pool: Pick<Pool, 'connect'>, child: Child, reportedSeconds: number, now: Date = new Date()): Promise<ScreenTimeStatus> {
  const day = istDay(now)
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    await c.query(
      `INSERT INTO student_screen_time_days (student_id, school_id, day, seconds) VALUES ($1, $2, $3::date, 0)
       ON CONFLICT (student_id, day) DO NOTHING`, [child.studentId, child.schoolId, day])
    const { rows: [row] } = await c.query<{ seconds: number; last_tick_at: Date | null }>(
      `SELECT seconds, last_tick_at FROM student_screen_time_days WHERE student_id = $1 AND day = $2::date FOR UPDATE`,
      [child.studentId, day])
    const settings = await getSettings(c, child)
    let add = creditedSeconds(reportedSeconds, row.last_tick_at, now)
    if (settings.limitMinutes != null) add = Math.max(0, Math.min(add, settings.limitMinutes * 60 - row.seconds))
    const seconds = row.seconds + add
    await c.query(
      `UPDATE student_screen_time_days SET seconds = $3, last_tick_at = $4 WHERE student_id = $1 AND day = $2::date`,
      [child.studentId, day, seconds, now])
    await c.query('COMMIT')
    return buildStatus({ enabled: true, limitMinutes: settings.limitMinutes, usedSeconds: seconds, eyeMode: settings.eyeMode }, now)
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

/** The last `days` days, oldest first, with 0 for days with no use. */
export async function history(db: Db, child: Child, days = 7, now: Date = new Date()): Promise<{ day: string; seconds: number }[]> {
  const today = istDay(now)
  const { rows } = await db.query<{ day: string; seconds: number }>(
    `SELECT to_char(d::date, 'YYYY-MM-DD') AS day, COALESCE(t.seconds, 0) AS seconds
     FROM generate_series($2::date - ($3::int - 1), $2::date, interval '1 day') d
     LEFT JOIN student_screen_time_days t ON t.student_id = $1 AND t.day = d::date
     ORDER BY d`, [child.studentId, today, days])
  return rows
}

const PURGE_BATCH = 500

/** Deletes one batch of daily totals older than KEEP_DAYS and returns how many went. */
export async function purgeOld(db: Db, now: Date = new Date()): Promise<number> {
  const { rowCount } = await db.query(
    `DELETE FROM student_screen_time_days WHERE ctid IN (
       SELECT ctid FROM student_screen_time_days WHERE day < $1::date - $2::int LIMIT $3)`, [istDay(now), KEEP_DAYS, PURGE_BATCH])
  return rowCount ?? 0
}

// Each server instance clears one batch of old days at most once an hour, so no report waits on a big delete.
let nextPurge = 0
export async function purgeNowAndThen(db: Db): Promise<void> {
  if (Date.now() < nextPurge) return
  nextPurge = Date.now() + 60 * 60_000
  await purgeOld(db).catch(err => console.error('[screen-time] purge failed', err))
}
