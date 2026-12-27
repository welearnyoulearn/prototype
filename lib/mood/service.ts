// Daily mood check-in (#656): a child's answer, the alerts it raises, and what parents and the school may see.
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

export type Responder = { name: string; email: string | null; phone: string | null; updatedAt: string }

export async function getResponder(db: Db, schoolId: number): Promise<Responder | null> {
  const { rows: [r] } = await db.query<{ responder_name: string; responder_email: string | null; responder_phone: string | null; updated_at: Date }>(
    `SELECT responder_name, responder_email, responder_phone, updated_at FROM school_mood_settings WHERE school_id = $1`, [schoolId])
  return r ? { name: r.responder_name, email: r.responder_email, phone: r.responder_phone, updatedAt: r.updated_at.toISOString() } : null
}

export async function saveResponder(db: Db, schoolId: number, userId: number | null,
  input: { name: string; email: string | null; phone: string | null }): Promise<Responder> {
  await db.query(
    `INSERT INTO school_mood_settings (school_id, responder_name, responder_email, responder_phone, updated_by_user_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (school_id) DO UPDATE SET responder_name = EXCLUDED.responder_name, responder_email = EXCLUDED.responder_email,
       responder_phone = EXCLUDED.responder_phone, updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = NOW()`,
    [schoolId, input.name, input.email, input.phone, userId])
  return (await getResponder(db, schoolId))!
}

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
 * raised once per kind per day; a later "yes, I want to talk" marks the existing alert and tells the school again.
 */
export async function saveCheckin(pool: Pick<Pool, 'connect'>, child: Child,
  input: { mood: Mood; reason: Reason | null; wantsTalk: boolean | null }, now: Date = new Date()): Promise<SaveResult> {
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
    if (alertIsNew || talkIsNew) await notify(c, child, kind!, wantsTalk === true, { parents: alertIsNew })
    await c.query('COMMIT')
    return { day, answered: true, mood: input.mood, wantsTalk, alert: kind, alertIsNew, talkIsNew }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

type Who = { name: string; grade: string | null; section: string | null; teacherId: number | null }

async function whoIs(db: Db, child: Child): Promise<Who | null> {
  const { rows: [r] } = await db.query<{ name: string; grade: string | null; section: string | null; teacher_id: number | null }>(
    `SELECT s.name, s.grade, s.section,
            (SELECT c.class_teacher_id FROM classes c WHERE c.school_id = s.school_id AND c.grade = s.grade AND c.section = s.section
               AND c.deleted_at IS NULL ORDER BY c.id LIMIT 1) AS teacher_id
     FROM students s WHERE s.id = $1 AND s.school_id = $2`, [child.studentId, child.schoolId])
  return r ? { name: r.name, grade: r.grade, section: r.section, teacherId: r.teacher_id } : null
}

export const classLabel = (w: { grade: string | null; section: string | null }) =>
  w.grade ? `Class ${w.grade}${w.section ? `-${w.section}` : ''}` : ''

/** Bell notices for the parents (only when the alert is new), the class teacher and the school. Email goes after commit. */
async function notify(db: Db, child: Child, kind: AlertKind, wantsTalk: boolean, opts: { parents: boolean }): Promise<void> {
  const who = await whoIs(db, child)
  if (!who) return
  const first = who.name.split(' ')[0]
  const what = kind === 'very_low' ? 'they feel very low' : `they have felt worried ${WORRIED_STREAK_DAYS} days running`
  if (opts.parents) {
    await db.query(
      `INSERT INTO notifications (school_id, recipient_parent_id, type, title, message)
       SELECT $1, sp.parent_id, $3, $4, $5 FROM student_parents sp WHERE sp.student_id = $2`,
      [child.schoolId, child.studentId, NOTIFY_TYPE, `${first} may need you today`,
        `${first} said in today's check-in that ${what}. A calm talk today can help. If you are worried about their safety, ` +
        `call ${HELPLINE.name} on ${HELPLINE.number} (free, any time). The school has been told too.`])
  }
  const cls = classLabel(who)
  const staffMsg = `${who.name}${cls ? ` (${cls})` : ''} said in today's check-in that ${what}.` +
    (wantsTalk ? ' They asked to talk to someone at school.' : '') + ' Please make sure someone talks with them today.'
  const title = wantsTalk ? `${who.name} asked to talk to someone` : `Wellbeing alert: ${who.name}`
  if (who.teacherId) {
    await db.query(`INSERT INTO notifications (school_id, recipient_teacher_id, type, title, message) VALUES ($1, $2, $3, $4, $5)`,
      [child.schoolId, who.teacherId, NOTIFY_TYPE, title, staffMsg])
  }
  await db.query(`INSERT INTO notifications (school_id, recipient_school_id, type, title, message) VALUES ($1, $1, $2, $3, $4)`,
    [child.schoolId, NOTIFY_TYPE, title, staffMsg])
}

/** What to email the school's named responder about a new alert, or null when no email is set. */
export async function responderEmail(db: Db, child: Child, kind: AlertKind, wantsTalk: boolean): Promise<{ to: string; subject: string; text: string } | null> {
  const [resp, who] = await Promise.all([getResponder(db, child.schoolId), whoIs(db, child)])
  if (!resp?.email || !who) return null
  const cls = classLabel(who)
  return {
    to: resp.email,
    subject: wantsTalk ? `${who.name} asked to talk to someone at school` : `Wellbeing alert: ${who.name}`,
    text: `${who.name}${cls ? ` (${cls})` : ''}: ${ALERT_LABEL[kind].toLowerCase()} in today's check-in.` +
      (wantsTalk ? ' They asked to talk to someone at school.' : '') +
      ' Please make sure someone talks with them today, then mark the alert as handled in the WLYL school portal (Wellbeing).',
  }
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

export type SchoolAlert = {
  id: number; day: string; kind: AlertKind; label: string; wantsTalk: boolean; createdAt: string
  studentId: number; studentName: string; className: string
  handledAt: string | null; handledNote: string | null
}

/** Open alerts first, then the last 30 days' handled ones. The school never sees daily answers, only alerts. */
export async function schoolAlerts(db: Db, schoolId: number, now: Date = new Date()): Promise<SchoolAlert[]> {
  const { rows } = await db.query<{ id: number; day: string; kind: AlertKind; wants_talk: boolean; created_at: Date; student_id: number;
    name: string; grade: string | null; section: string | null; handled_at: Date | null; handled_note: string | null }>(
    `SELECT a.id, to_char(a.day, 'YYYY-MM-DD') AS day, a.kind, a.wants_talk, a.created_at, a.student_id, s.name, s.grade, s.section,
            a.handled_at, a.handled_note
     FROM student_mood_alerts a JOIN students s ON s.id = a.student_id
     WHERE a.school_id = $1 AND (a.handled_at IS NULL OR a.day > $2::date - 30)
     ORDER BY (a.handled_at IS NULL) DESC, a.created_at DESC LIMIT 300`, [schoolId, istDay(now)])
  return rows.map(r => ({
    id: r.id, day: r.day, kind: r.kind, label: ALERT_LABEL[r.kind], wantsTalk: r.wants_talk, createdAt: r.created_at.toISOString(),
    studentId: r.student_id, studentName: r.name, className: classLabel(r),
    handledAt: r.handled_at?.toISOString() ?? null, handledNote: r.handled_note,
  }))
}

export async function markHandled(db: Db, schoolId: number, alertId: number, userId: number | null, note: string | null): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE student_mood_alerts SET handled_at = NOW(), handled_by_user_id = $3, handled_note = $4
     WHERE id = $1 AND school_id = $2 AND handled_at IS NULL`, [alertId, schoolId, userId, note])
  return (rowCount ?? 0) > 0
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
