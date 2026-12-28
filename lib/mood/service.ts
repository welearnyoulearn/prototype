// Daily mood check-in (#656, #671): a child's answer and the alert it raises for the parents. The school sees none of it.
import type { Pool } from 'pg'
import { istDay } from '@/lib/screenTime/rules'
import {
  ALERT_LABEL, HELPLINE, KEEP_ALERT_DAYS, KEEP_CHECKIN_DAYS, WORRIED_STREAK_DAYS, alertFor, weekSummary,
  type AlertKind, type Mood, type Reason, type WeekSummary,
} from './rules'

type Db = Pick<Pool, 'query'>
export type Child = { studentId: number; schoolId: number }
export const FEATURE = 'mood-checkin'
export const NOTIFY_TYPE = 'mood_alert'

export type StudentToday = { day: string; answered: boolean; mood: Mood | null; wantsTalk: boolean | null }

export async function today(db: Db, child: Child, now: Date = new Date()): Promise<StudentToday> {
  const day = istDay(now)
  const { rows: [r] } = await db.query<{ mood: Mood; wants_talk: boolean | null }>(
    `SELECT mood, wants_talk FROM student_mood_checkins WHERE student_id = $1 AND day = $2::date`, [child.studentId, day])
  return { day, answered: !!r, mood: r?.mood ?? null, wantsTalk: r?.wants_talk ?? null }
}

export type SaveResult = StudentToday & { alert: AlertKind | null; alertIsNew: boolean; talkIsNew: boolean }

/**
 * Saves today's answer (a child may change it the same day) and raises an alert when it calls for one. An alert is
 * raised once per kind per day; a later "yes, I want to talk" marks the existing alert and tells the parents again.
 */
export async function saveCheckin(pool: Pick<Pool, 'connect'>, child: Child,
  input: { mood: Mood; reason: Reason | null; wantsTalk: boolean | null }, now: Date = new Date(),
  opts: { canBook?: boolean } = {}): Promise<SaveResult> {
  const day = istDay(now)
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [before] } = await c.query<{ wants_talk: boolean | null }>(
      `SELECT wants_talk FROM student_mood_checkins WHERE student_id = $1 AND day = $2::date FOR UPDATE`, [child.studentId, day])
    await c.query(
      `INSERT INTO student_mood_checkins (student_id, school_id, day, mood, reason, wants_talk)
       VALUES ($1, $2, $3::date, $4, $5, $6)
       ON CONFLICT (student_id, day) DO UPDATE SET mood = EXCLUDED.mood, reason = EXCLUDED.reason,
         wants_talk = COALESCE(EXCLUDED.wants_talk, student_mood_checkins.wants_talk), updated_at = NOW()`,
      [child.studentId, child.schoolId, day, input.mood, input.reason, input.wantsTalk])
    const { rows: recent } = await c.query<{ day: string; mood: Mood }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, mood FROM student_mood_checkins
       WHERE student_id = $1 AND day < $2::date AND day >= $2::date - $3::int`, [child.studentId, day, WORRIED_STREAK_DAYS])
    const kind = alertFor({ day, mood: input.mood }, recent)
    const wantsTalk = input.wantsTalk ?? before?.wants_talk ?? null
    let alertIsNew = false
    let talkIsNew = false
    if (kind) {
      const ins = await c.query(
        `INSERT INTO student_mood_alerts (student_id, school_id, day, kind, wants_talk) VALUES ($1, $2, $3::date, $4, $5)
         ON CONFLICT (student_id, day, kind) DO NOTHING`, [child.studentId, child.schoolId, day, kind, wantsTalk === true])
      alertIsNew = (ins.rowCount ?? 0) > 0
      if (!alertIsNew && wantsTalk === true) {
        const upd = await c.query(
          `UPDATE student_mood_alerts SET wants_talk = TRUE WHERE student_id = $1 AND day = $2::date AND kind = $3 AND NOT wants_talk`,
          [child.studentId, day, kind])
        talkIsNew = (upd.rowCount ?? 0) > 0
      }
    }
    if (alertIsNew || talkIsNew) await notify(c, child, kind!, wantsTalk === true, { talkOnly: !alertIsNew, canBook: opts.canBook === true })
    await c.query('COMMIT')
    return { day, answered: true, mood: input.mood, wantsTalk, alert: kind, alertIsNew, talkIsNew }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

/**
 * Bell notices for the child's parents only (#671: the school is not involved). A new alert says what the child said;
 * a later "I want to talk" sends one short notice more. When the school has psychologist sessions on, the notice
 * says where to book one.
 */
async function notify(db: Db, child: Child, kind: AlertKind, wantsTalk: boolean, opts: { talkOnly: boolean; canBook: boolean }): Promise<void> {
  const { rows: [s] } = await db.query<{ name: string }>(`SELECT name FROM students WHERE id = $1 AND school_id = $2`, [child.studentId, child.schoolId])
  if (!s) return
  const first = s.name.split(/\s+/)[0] || s.name
  const what = kind === 'very_low' ? 'they feel very low' : `they have felt worried ${WORRIED_STREAK_DAYS} days running`
  const book = opts.canBook ? ' If it keeps happening, you can book a session with a WLYL psychologist in Wellbeing.' : ''
  const title = opts.talkOnly ? `${first} would like to talk with you` : `${first} may need you today`
  const message = opts.talkOnly
    ? `${first} said in today's check-in that they would like to talk with someone. A quiet talk with you today can help.${book}`
    : `${first} said in today's check-in that ${what}.` + (wantsTalk ? ' They said they would like to talk with someone.' : '') +
      ` A calm talk today can help.${book} If you are worried about their safety, call ${HELPLINE.name} on ${HELPLINE.number} (free, any time).`
  await db.query(
    `INSERT INTO notifications (school_id, recipient_parent_id, type, title, message)
     SELECT $1, sp.parent_id, $3, $4, $5 FROM student_parents sp WHERE sp.student_id = $2`,
    [child.schoolId, child.studentId, NOTIFY_TYPE, title, message])
}

export type ParentView = { week: WeekSummary; alerts: { day: string; kind: AlertKind; label: string }[] }

/** The parent's picture: the last 7 days' counts and the alerts of the last 30 days. Never the daily answers. */
export async function parentView(db: Db, child: Child, now: Date = new Date()): Promise<ParentView> {
  const day = istDay(now)
  const [{ rows }, { rows: alerts }] = await Promise.all([
    db.query<{ mood: Mood; reason: Reason | null }>(
      `SELECT mood, reason FROM student_mood_checkins WHERE student_id = $1 AND day > $2::date - 7 AND day <= $2::date`, [child.studentId, day]),
    db.query<{ day: string; kind: AlertKind }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, kind FROM student_mood_alerts
       WHERE student_id = $1 AND day > $2::date - 30 ORDER BY day DESC, id DESC`, [child.studentId, day]),
  ])
  return { week: weekSummary(rows), alerts: alerts.map(a => ({ ...a, label: ALERT_LABEL[a.kind] })) }
}

export async function purgeOld(db: Db, now: Date = new Date()): Promise<void> {
  const day = istDay(now)
  await db.query(`DELETE FROM student_mood_checkins WHERE day < $1::date - $2::int`, [day, KEEP_CHECKIN_DAYS])
  await db.query(`DELETE FROM student_mood_alerts WHERE day < $1::date - $2::int`, [day, KEEP_ALERT_DAYS])
}

let nextPurge = 0
export async function purgeNowAndThen(db: Db): Promise<void> {
  if (Date.now() < nextPurge) return
  nextPurge = Date.now() + 60 * 60_000
  await purgeOld(db).catch(err => console.error('[mood] purge failed', err))
}
