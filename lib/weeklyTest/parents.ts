// Weekly Test for parents, the way the Daily Quiz does it: whether their child took it, the child's own score as soon as
// they finish, and their class rank from Wednesday.
// Classmates' names and scores are never selected here; the class only appears as "rank 2 of 24".
import type { Pool, PoolClient } from 'pg'
import pool from '../db'
import { overview, type HistoryRow, type Overview } from './service'
import { strongestAndWeakest, type SubjectScore } from './subjects'

type Db = Pick<Pool | PoolClient, 'query'>

export type ParentTestRow = HistoryRow & { subjects: SubjectScore[] }
export type ParentStatus = 'no_test' | 'not_started' | 'in_progress' | 'completed' | 'missed'
export type ParentView = Pick<Overview, 'weekStart' | 'closesAt' | 'resultsAt' | 'nextOpensAt'> & {
  status: ParentStatus
  /** True from Wednesday: the class rank is out. The child's own score is in `tests` as soon as they finish. */
  resultsOut: boolean
  tests: ParentTestRow[]
}

/** Right answers per subject for submitted attempts. */
async function subjectScores(db: Db, where: { studentId?: number; testIds: number[] }): Promise<{ testId: number; studentId: number; subjects: SubjectScore[] }[]> {
  const { rows } = await db.query<{ test_id: number; student_id: number; subject: string; correct: number; total: number }>(`
    SELECT a.test_id, a.student_id, q.subject_name AS subject, COUNT(*) FILTER (WHERE x.chosen_index = q.correct_index)::int AS correct, COUNT(*)::int AS total
    FROM class_weekly_test_attempts a JOIN class_weekly_test_questions q ON q.test_id = a.test_id
    LEFT JOIN class_weekly_test_answers x ON x.attempt_id = a.id AND x.question_id = q.id
    WHERE a.test_id = ANY($1::int[]) AND a.status = 'submitted' AND ($2::int IS NULL OR a.student_id = $2)
    GROUP BY a.test_id, a.student_id, q.subject_name ORDER BY q.subject_name
  `, [where.testIds, where.studentId ?? null])
  const groups = new Map<string, { testId: number; studentId: number; subjects: SubjectScore[] }>()
  for (const r of rows) {
    const key = `${r.test_id}:${r.student_id}`
    if (!groups.has(key)) groups.set(key, { testId: r.test_id, studentId: r.student_id, subjects: [] })
    groups.get(key)!.subjects.push({ subject: r.subject, correct: r.correct, total: r.total })
  }
  return [...groups.values()]
}

export async function parentView(studentId: number, schoolId: number, now: Date = new Date()): Promise<ParentView> {
  const o = await overview(studentId, schoolId, now)
  const taken = o.history.filter(h => h.taken).map(h => h.testId)
  const scores = taken.length ? await subjectScores(pool, { studentId, testIds: taken }) : []
  const status: ParentStatus = o.testId === null ? 'no_test'
    : o.attempt?.status === 'submitted' ? 'completed'
    : o.state !== 'open' ? 'missed'
    : o.attempt ? 'in_progress' : 'not_started'
  return {
    status, resultsOut: o.state === 'results', weekStart: o.weekStart, closesAt: o.closesAt, resultsAt: o.resultsAt, nextOpensAt: o.nextOpensAt,
    tests: o.history.map(h => ({ ...h, subjects: scores.find(s => s.testId === h.testId)?.subjects ?? [] })),
  }
}

/** Between the deadline and the ranking: each parent hears once whether their child took the test. */
export async function notifyParentsOfCompletion(schoolId: number, now: Date): Promise<number> {
  const { rowCount } = await pool.query(`
    WITH due AS (
      UPDATE class_weekly_tests t SET parents_notified_at = $1
      WHERE t.school_id = $2 AND t.parents_notified_at IS NULL AND t.closes_at <= $1 AND t.results_at > $1
      RETURNING t.id, t.class_id
    ), child AS (
      SELECT due.id AS test_id, s.id, split_part(s.name, ' ', 1) AS first,
             EXISTS (SELECT 1 FROM class_weekly_test_attempts a WHERE a.test_id = due.id AND a.student_id = s.id AND a.status = 'submitted') AS done
      FROM due JOIN classes c ON c.id = due.class_id
      JOIN students s ON s.school_id = c.school_id AND s.grade = c.grade AND s.section = c.section AND s.status = 'active'
    )
    INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data)
    SELECT $2, p.id, 'weekly_test_completion',
           CASE WHEN child.done THEN '✅ Weekly test completed' ELSE '⏳ Weekly test missed' END,
           child.first || CASE WHEN child.done THEN ' took this week’s test. The class rank comes out on Wednesday at 7 AM.'
                                               ELSE ' didn’t take this week’s test. The next one opens on Sunday at 7 AM.' END,
           jsonb_build_object('test_id', child.test_id, 'student_id', child.id)
    FROM child JOIN student_parents sp ON sp.student_id = child.id JOIN parents p ON p.id = sp.parent_id AND p.school_id = $2
  `, [now, schoolId])
  return rowCount ?? 0
}

/** Wednesday: the child's own score, rank and subjects, to the parents of every child who took the test. */
export async function sendResultsToParents(db: Db, schoolId: number, testIds: number[]): Promise<number> {
  if (!testIds.length) return 0
  const { rows } = await db.query<{ parent_id: number; student_id: number; test_id: number; first: string; score: number; total: number; rank: number; participants: number }>(`
    SELECT sp.parent_id, r.student_id, r.test_id, split_part(s.name, ' ', 1) AS first, r.score, r.total, r.rank, r.participants
    FROM (
      SELECT a.test_id, a.student_id, a.correct_count AS score, a.total_count AS total,
             RANK() OVER (PARTITION BY a.test_id ORDER BY a.correct_count DESC)::int AS rank, COUNT(*) OVER (PARTITION BY a.test_id)::int AS participants
      FROM class_weekly_test_attempts a WHERE a.test_id = ANY($1::int[]) AND a.status = 'submitted'
    ) r
    JOIN students s ON s.id = r.student_id AND s.school_id = $2 AND s.status = 'active'
    JOIN student_parents sp ON sp.student_id = s.id JOIN parents p ON p.id = sp.parent_id AND p.school_id = $2
  `, [testIds, schoolId])
  if (!rows.length) return 0
  const scores = await subjectScores(db, { testIds })
  const messages = rows.map(r => {
    const { strongest, weakest } = strongestAndWeakest(scores.find(s => s.testId === r.test_id && s.studentId === r.student_id)?.subjects ?? [])
    return [
      `${r.first} scored ${r.score} out of ${r.total}`, `class rank ${r.rank} of ${r.participants}`,
      strongest && `strongest: ${strongest}`, weakest && `needs practice: ${weakest}`,
    ].filter(Boolean).join(' · ') + '.'
  })
  await db.query(`
    INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data)
    SELECT $1, r.parent_id, 'weekly_test_results', '🏆 Weekly test ranks are out', r.message, jsonb_build_object('test_id', r.test_id, 'student_id', r.student_id)
    FROM UNNEST($2::int[], $3::int[], $4::int[], $5::text[]) AS r(parent_id, student_id, test_id, message)
  `, [schoolId, rows.map(r => r.parent_id), rows.map(r => r.student_id), rows.map(r => r.test_id), messages])
  return rows.length
}
