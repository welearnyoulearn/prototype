// Career guidance data (#661): the interests activity, saved careers, released marks by stream subject, and the
// school's counts of interests by class. Callers check the session and the feature; this file only reads and writes.
import type { Pool, PoolClient } from 'pg'
import { CAREERS, INTEREST_AREAS, type CareerKey, type InterestArea, type StreamKey, type SubjectGroup } from './content'
import {
  CAREER_GRADES, MARKS_LOOKBACK_DAYS, cleanAnswers, isCareerGrade, isComplete, showsStreams, streamOptions,
  subjectAverages, topAreas, type Answers, type SubjectAverage,
} from './rules'
import { gradeNumber } from '@/lib/dailyQuizRules'

type Db = Pick<Pool | PoolClient, 'query'>
export type Child = { studentId: number; schoolId: number }
export const FEATURE = 'careers'
const CAREER_KEYS = new Set<string>(CAREERS.map(c => c.key))
export const isCareerKey = (k: string): k is CareerKey => CAREER_KEYS.has(k)

export type StreamView = { key: StreamKey; marks: SubjectAverage[]; sharedInterests: InterestArea[]; reasons: string[] }
export type CareerView = {
  name: string
  grade: string
  inCareerClass: boolean       // Class 8, 9 or 10
  showsStreams: boolean        // Class 9 or 10
  answers: Answers
  completed: boolean
  topAreas: InterestArea[]
  saved: CareerKey[]
  averages: SubjectAverage[]   // empty below Class 9
  streams: StreamView[]        // empty below Class 9
}

async function student(db: Db, c: Child): Promise<{ name: string; grade: string } | null> {
  const { rows: [s] } = await db.query<{ name: string; grade: string }>(
    `SELECT name, grade FROM students WHERE id = $1 AND school_id = $2 AND status = 'active'`, [c.studentId, c.schoolId])
  return s ?? null
}

/** Released, not cancelled exam papers of the last 18 months for one student, with each paper's maximum. */
export async function releasedMarks(db: Db, c: Child, now = new Date()) {
  const since = new Date(now.getTime() - MARKS_LOOKBACK_DAYS * 86_400_000)
  const { rows } = await db.query<{ subject: string; obtained: string | null; max: number; absent: boolean }>(`
    SELECT em.subject_name AS subject, em.marks_obtained AS obtained, es.max_marks AS max, em.is_absent AS absent
    FROM exam_marks em
    JOIN exam_records e ON e.id = em.exam_id AND e.school_id = em.school_id
    JOIN exam_subjects es ON es.exam_id = em.exam_id AND es.subject_name = em.subject_name
    WHERE em.student_id = $1 AND em.school_id = $2
      AND e.status = 'released' AND e.cancelled_at IS NULL
      AND COALESCE(e.released_at, e.created_at) >= $3
  `, [c.studentId, c.schoolId, since])
  return rows.map(r => ({ subject: r.subject, obtained: r.obtained === null ? null : Number(r.obtained), max: Number(r.max), absent: r.absent }))
}

export async function view(db: Db, c: Child, now = new Date()): Promise<CareerView | null> {
  const s = await student(db, c)
  if (!s) return null
  const [{ rows: [row] }, { rows: saved }] = await Promise.all([
    db.query<{ answers: Answers; top_areas: string[]; completed: boolean }>(
      `SELECT answers, top_areas, completed FROM student_career_interests WHERE student_id = $1 AND school_id = $2`, [c.studentId, c.schoolId]),
    db.query<{ career_key: string }>(`SELECT career_key FROM student_career_saved WHERE student_id = $1 ORDER BY created_at`, [c.studentId]),
  ])
  const areas = (row?.top_areas ?? []).filter((a): a is InterestArea => (INTEREST_AREAS as readonly string[]).includes(a))
  const streamsShown = showsStreams(s.grade)
  const averages = streamsShown ? subjectAverages(await releasedMarks(db, c, now)) : []
  return {
    name: s.name,
    grade: s.grade,
    inCareerClass: isCareerGrade(s.grade),
    showsStreams: streamsShown,
    answers: row?.answers ?? {},
    completed: row?.completed ?? false,
    topAreas: areas,
    saved: saved.map(r => r.career_key).filter(isCareerKey),
    averages,
    streams: streamsShown
      ? streamOptions(averages, areas).map(o => ({ key: o.stream.key, marks: o.marks, sharedInterests: o.sharedInterests, reasons: o.reasons }))
      : [],
  }
}

/** Saves the interests activity (a student may come back and change answers). Returns the areas it points to. */
export async function saveInterests(db: Db, c: Child, raw: Record<string, unknown>): Promise<InterestArea[]> {
  const answers = cleanAnswers(raw)
  const areas = topAreas(answers)
  await db.query(`
    INSERT INTO student_career_interests (student_id, school_id, answers, top_areas, completed, updated_at)
    VALUES ($1, $2, $3::jsonb, $4, $5, NOW())
    ON CONFLICT (student_id) DO UPDATE
      SET answers = EXCLUDED.answers, top_areas = EXCLUDED.top_areas, completed = EXCLUDED.completed, updated_at = NOW()
      WHERE student_career_interests.school_id = EXCLUDED.school_id
  `, [c.studentId, c.schoolId, JSON.stringify(answers), areas, isComplete(answers)])
  return areas
}

export async function setSaved(db: Db, c: Child, key: CareerKey, saved: boolean): Promise<void> {
  if (saved) {
    await db.query(`
      INSERT INTO student_career_saved (student_id, career_key)
      SELECT id, $2 FROM students WHERE id = $1 AND school_id = $3
      ON CONFLICT DO NOTHING`, [c.studentId, key, c.schoolId])
  } else {
    await db.query(`
      DELETE FROM student_career_saved s USING students st
      WHERE s.student_id = $1 AND s.career_key = $2 AND st.id = s.student_id AND st.school_id = $3`, [c.studentId, key, c.schoolId])
  }
}

export type GradeSummary = { grade: string; students: number; done: number; areas: Record<InterestArea, number> }

/**
 * Counts only, per class (all sections together), for Class 8 to 10: how many students finished the activity and
 * how many have each area among their top interests. No names.
 */
export async function schoolSummary(db: Db, schoolId: number): Promise<GradeSummary[]> {
  const [{ rows: totals }, { rows: areaRows }] = await Promise.all([
    db.query<{ grade: string; students: number; done: number }>(`
      SELECT s.grade, COUNT(*)::int AS students, COUNT(i.student_id) FILTER (WHERE i.completed)::int AS done
      FROM students s
      LEFT JOIN student_career_interests i ON i.student_id = s.id AND i.school_id = s.school_id
      WHERE s.school_id = $1 AND s.status = 'active'
      GROUP BY s.grade`, [schoolId]),
    db.query<{ grade: string; area: string; n: number }>(`
      SELECT s.grade, a.area, COUNT(*)::int AS n
      FROM students s
      JOIN student_career_interests i ON i.student_id = s.id AND i.school_id = s.school_id AND i.completed
      CROSS JOIN LATERAL unnest(i.top_areas) AS a(area)
      WHERE s.school_id = $1 AND s.status = 'active'
      GROUP BY s.grade, a.area`, [schoolId]),
  ])
  const inRange = (grade: string) => { const n = gradeNumber(grade); return n !== null && (CAREER_GRADES as readonly number[]).includes(n) }
  const byGrade = new Map<string, GradeSummary>()
  for (const t of totals) {
    if (!inRange(t.grade)) continue
    byGrade.set(t.grade, { grade: t.grade, students: t.students, done: t.done, areas: Object.fromEntries(INTEREST_AREAS.map(a => [a, 0])) as Record<InterestArea, number> })
  }
  for (const r of areaRows) {
    const g = byGrade.get(r.grade)
    if (g && (INTEREST_AREAS as readonly string[]).includes(r.area)) g.areas[r.area as InterestArea] = r.n
  }
  return [...byGrade.values()].sort((a, b) => (gradeNumber(a.grade) ?? 0) - (gradeNumber(b.grade) ?? 0))
}

export type { SubjectGroup }
