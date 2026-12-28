// Stress helper (#665): saving a child's check, the views for the child and the parent, and the parent alert.
import type { Pool, PoolClient } from 'pg'
import {
  ALERT_WINDOW_DAYS, KEEP_DAYS, LEVEL_LABEL, istDay, levelOf, scoreOf, shouldAlertParent, suggestedTools, weekSummary,
  type Cause, type DayLevel, type Level, type Tool,
} from './rules'

type Db = Pick<Pool, 'query'>
export type Child = { studentId: number; schoolId: number }

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// One level per day for the last `days` days, ending today (India time).
async function recentLevels(db: Db, child: Child, today: string, days = ALERT_WINDOW_DAYS): Promise<DayLevel[]> {
  const { rows } = await db.query<{ day: string; level: Level }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, level FROM student_stress_checks
     WHERE student_id = $1 AND school_id = $2 AND day > $3::date - $4::int AND day <= $3::date ORDER BY day`,
    [child.studentId, child.schoolId, today, days])
  return rows
}

export type SavedCheck = { day: string; score: number; level: Level; label: string; tools: Tool[]; parentAlerted: boolean }

/**
 * Saves today's check (a second check the same day replaces the first), deletes this child's checks older than
 * 90 days, and alerts the child's parents once when the last 7 days hold 3 very stressed days and no alert went
 * out in the last 7 days. The row lock on the child keeps two checks at once from sending two alerts.
 */
export async function saveCheck(pool: Pick<Pool, 'connect'>, child: Child, answers: number[], causes: Cause[], now: Date = new Date()): Promise<SavedCheck> {
  const day = istDay(now)
  const score = scoreOf(answers)
  const level = levelOf(score)
  const c: PoolClient = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [student] } = await c.query<{ name: string }>(
      `SELECT name FROM students WHERE id = $1 AND school_id = $2 FOR UPDATE`, [child.studentId, child.schoolId])
    if (!student) throw new Error('Student not found')
    await c.query(
      `INSERT INTO student_stress_checks (student_id, school_id, day, answers, score, level, causes)
       VALUES ($1, $2, $3::date, $4::smallint[], $5, $6, $7::varchar[])
       ON CONFLICT (student_id, day) DO UPDATE SET answers = EXCLUDED.answers, score = EXCLUDED.score, level = EXCLUDED.level,
         causes = EXCLUDED.causes, updated_at = NOW()`,
      [child.studentId, child.schoolId, day, answers, score, level, [...new Set(causes)]])
    await c.query(`DELETE FROM student_stress_checks WHERE student_id = $1 AND day < $2::date - $3::int`, [child.studentId, day, KEEP_DAYS])
    await c.query(`DELETE FROM student_stress_tool_uses WHERE student_id = $1 AND day < $2::date - $3::int`, [child.studentId, day, KEEP_DAYS])

    let parentAlerted = false
    const week = await recentLevels(c, child, day)
    if (level === 'high' && shouldAlertParent(week)) {
      const { rows: [recent] } = await c.query(
        `SELECT 1 FROM student_stress_alerts WHERE student_id = $1 AND day > $2::date - $3::int`, [child.studentId, day, ALERT_WINDOW_DAYS])
      if (!recent) {
        const highDays = week.filter(d => d.level === 'high').length
        await c.query(`INSERT INTO student_stress_alerts (student_id, school_id, day, high_days) VALUES ($1, $2, $3::date, $4)`,
          [child.studentId, child.schoolId, day, highDays])
        const first = student.name.split(/\s+/)[0] || student.name
        await c.query(
          `INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data)
           SELECT $1, sp.parent_id, 'stress_alert', $2, $3, $4::jsonb FROM student_parents sp WHERE sp.student_id = $5`,
          [child.schoolId, `${first} has felt very stressed this week`,
            `${first} said they felt very stressed on ${highDays} of the last ${ALERT_WINDOW_DAYS} days. A calm talk at home can help. You can see the week in Wellbeing, and book a psychologist there if the school offers it.`,
            JSON.stringify({ student_id: child.studentId, high_days: highDays }), child.studentId])
        parentAlerted = true
      }
    }
    await c.query('COMMIT')
    return { day, score, level, label: LEVEL_LABEL[level], tools: suggestedTools(level, causes), parentAlerted }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

export async function recordTool(db: Db, child: Child, tool: Tool, now: Date = new Date()): Promise<void> {
  await db.query(
    `INSERT INTO student_stress_tool_uses (student_id, day, tool) VALUES ($1, $2::date, $3)
     ON CONFLICT (student_id, day, tool) DO UPDATE SET uses = student_stress_tool_uses.uses + 1`,
    [child.studentId, istDay(now), tool])
}

export type StudentView = {
  today: { score: number; level: Level; label: string; answers: number[]; causes: Cause[]; tools: Tool[] } | null
  week: DayLevel[]
}

// The child's own view: today's answers and the last 7 days. Only the child sees the answers and causes.
export async function studentView(db: Db, child: Child, now: Date = new Date()): Promise<StudentView> {
  const day = istDay(now)
  const { rows: [row] } = await db.query<{ score: number; level: Level; answers: number[]; causes: Cause[] }>(
    `SELECT score, level, answers, causes FROM student_stress_checks WHERE student_id = $1 AND school_id = $2 AND day = $3::date`,
    [child.studentId, child.schoolId, day])
  const week = await recentLevels(db, child, day)
  if (!row) return { today: null, week }
  return { today: { ...row, label: LEVEL_LABEL[row.level], tools: suggestedTools(row.level, row.causes) }, week }
}

export type ParentView = {
  days: DayLevel[]
  counts: Record<Level, number>
  checks: number
  lastAlertDay: string | null
}

// The parent's view: a level per day for the last 7 days and the last alert. Never the answers or the causes.
export async function parentView(db: Db, child: Child, now: Date = new Date()): Promise<ParentView> {
  const day = istDay(now)
  const week = weekSummary(await recentLevels(db, child, day))
  const { rows: [alert] } = await db.query<{ day: string }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day FROM student_stress_alerts WHERE student_id = $1 AND school_id = $2 ORDER BY day DESC LIMIT 1`,
    [child.studentId, child.schoolId])
  return { ...week, lastAlertDay: alert?.day ?? null }
}

// For a nightly job: drops every check and tool count older than 90 days.
export async function purgeOld(db: Db, now: Date = new Date()): Promise<void> {
  const cutoff = addDays(istDay(now), -KEEP_DAYS)
  await db.query(`DELETE FROM student_stress_checks WHERE day < $1::date`, [cutoff])
  await db.query(`DELETE FROM student_stress_tool_uses WHERE day < $1::date`, [cutoff])
}
