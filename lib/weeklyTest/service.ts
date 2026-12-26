// Weekly Test: taking it, the class results, a student's history, and the scheduled job.
//
// The deadline is enforced here, on the server: starting, answering and finishing are all refused from closes_at on.
// What a student gets, and when:
//   their own score, subjects and the right answers   as soon as they finish, never before
//   ranks and classmates' scores                      from results_at (Wednesday), for everyone at once
// Identity always comes from the session: every function takes the student id the route resolved.
import pool from '../db'
import { schoolHasFeature } from '../auth'
import { cached } from '../ttlCache'
import { schoolSettings } from '../dailyQuiz'
import { gradeNumber } from '../dailyQuizRules'
import { notifyParentsOfCompletion, sendResultsToParents } from './parents'
import { prepareClassTest, type ClassRow } from './prepare'
import { TOTAL_QUESTIONS, currentRound, nextRound, noticeDue, phaseOf, rankByScore, roundToPrepare, studentOrder, type Notice } from './rules'
import type { SubjectScore } from './subjects'

export class WeeklyTestError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message) }
}
const deadlinePassed = () => new WeeklyTestError('The deadline has passed. This test closed on Tuesday at 9 PM. Answers you saved before that were counted.', 409, 'DEADLINE_PASSED')

async function studentClass(studentId: number, schoolId: number): Promise<ClassRow | null> {
  const { rows: [s] } = await pool.query<{ class_id: number | null; grade: string; section: string }>(`
    SELECT s.grade, s.section,
           (SELECT c.id FROM classes c WHERE c.school_id = s.school_id AND c.grade = s.grade AND c.section = s.section AND c.deleted_at IS NULL ORDER BY c.id LIMIT 1) AS class_id
    FROM students s WHERE s.id = $1 AND s.school_id = $2 AND s.status = 'active'
  `, [studentId, schoolId])
  if (!s) throw new WeeklyTestError('Student not found', 404)
  return s.class_id === null ? null : { id: s.class_id, school_id: schoolId, grade: s.grade, section: s.section }
}

async function gradeIsOn(cls: ClassRow): Promise<boolean> {
  const g = gradeNumber(cls.grade)
  return g !== null && (await schoolSettings(cls.school_id)).effective.grades.includes(g)
}

type TestRow = { id: number; class_id: number; week_start: string; opens_at: Date; closes_at: Date; results_at: Date }
const TEST_COLS = `t.id, t.class_id, TO_CHAR(t.week_start, 'YYYY-MM-DD') AS week_start, t.opens_at, t.closes_at, t.results_at`

// ── The deadline ──────────────────────────────────────────────────────────────
/**
 * Finishes attempts left open at the deadline with the answers saved before it. One with nothing answered is
 * removed: that student did not take part.
 */
export async function closeOverdue(now: Date, where: { testId?: number; studentId?: number } = {}): Promise<void> {
  const params = [now, where.testId ?? null, where.studentId ?? null]
  const overdue = `a.status = 'in_progress' AND t.id = a.test_id AND t.closes_at <= $1
    AND ($2::int IS NULL OR a.test_id = $2) AND ($3::int IS NULL OR a.student_id = $3)`
  await pool.query(`
    DELETE FROM class_weekly_test_attempts a USING class_weekly_tests t
    WHERE ${overdue} AND NOT EXISTS (SELECT 1 FROM class_weekly_test_answers x WHERE x.attempt_id = a.id)
  `, params)
  await pool.query(`
    UPDATE class_weekly_test_attempts a SET status = 'submitted', submitted_at = t.closes_at, auto_submitted = TRUE, ${SCORE}
    FROM class_weekly_tests t WHERE ${overdue}
  `, params)
}

/** Unanswered questions count as wrong. */
const SCORE = `
  correct_count = (SELECT COUNT(*)::int FROM class_weekly_test_answers x JOIN class_weekly_test_questions q ON q.id = x.question_id
                   WHERE x.attempt_id = a.id AND x.chosen_index = q.correct_index),
  total_count = (SELECT COUNT(*)::int FROM class_weekly_test_questions q WHERE q.test_id = a.test_id)`

// ── The student's page ────────────────────────────────────────────────────────
export type HistoryRow = {
  testId: number; weekStart: string; taken: boolean
  /** False until Wednesday: rank and participants are then null. */
  resultsOut: boolean; resultsAt: string
  /** The student's own score, from the moment they finish. Null when they missed the test. */
  score: number | null; total: number; rank: number | null; participants: number | null
}
export type Overview = {
  state: 'no_class' | 'grade_off' | 'open' | 'no_test' | 'marking' | 'results'
  now: string
  weekStart: string; opensAt: string; closesAt: string; resultsAt: string; nextOpensAt: string
  totalQuestions: number
  testId: number | null
  attempt: { id: number; status: 'in_progress' | 'submitted'; answered: number } | null
  /** How many classmates have finished so far. */
  participants: number; classSize: number
  history: HistoryRow[]
}

export async function overview(studentId: number, schoolId: number, now: Date = new Date()): Promise<Overview> {
  const cls = await studentClass(studentId, schoolId)
  await closeOverdue(now, { studentId })
  const round = currentRound(now)
  const phase = phaseOf(round, now)
  const base: Overview = {
    state: 'no_class', now: now.toISOString(), weekStart: round.weekStart, opensAt: round.opensAt.toISOString(), closesAt: round.closesAt.toISOString(),
    resultsAt: round.resultsAt.toISOString(), nextOpensAt: nextRound(round).opensAt.toISOString(), totalQuestions: TOTAL_QUESTIONS,
    testId: null, attempt: null, participants: 0, classSize: 0, history: await history(studentId, schoolId, cls?.id ?? null, now),
  }
  if (!cls) return base
  if (!await gradeIsOn(cls)) return { ...base, state: 'grade_off' }

  const load = async () => (await pool.query<TestRow>(`SELECT ${TEST_COLS} FROM class_weekly_tests t WHERE t.class_id = $1 AND t.week_start = $2`, [cls.id, round.weekStart])).rows[0]
  let test = await load()
  // The scheduled run was missed: the first student to open the page gets the test made.
  if (phase === 'open' && !test) {
    await prepareClassTest(cls, round)
    test = await load()
  }
  if (!test) return { ...base, state: 'no_test' }

  const [{ rows: [mine] }, counts, { rows: [{ total }] }] = await Promise.all([
    pool.query<{ id: number; status: 'in_progress' | 'submitted'; answered: number }>(`
      SELECT a.id, a.status, (SELECT COUNT(*)::int FROM class_weekly_test_answers x WHERE x.attempt_id = a.id) AS answered
      FROM class_weekly_test_attempts a WHERE a.test_id = $1 AND a.student_id = $2
    `, [test.id, studentId]),
    participation(test.id, cls),
    pool.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM class_weekly_test_questions WHERE test_id = $1', [test.id]),
  ])
  return { ...base, state: phase, testId: test.id, totalQuestions: total, attempt: mine ?? null, ...counts }
}

async function participation(testId: number, cls: Pick<ClassRow, 'school_id' | 'grade' | 'section'>): Promise<{ participants: number; classSize: number }> {
  const { rows: [r] } = await pool.query<{ participants: number; class_size: number }>(`
    SELECT (SELECT COUNT(*)::int FROM class_weekly_test_attempts WHERE test_id = $1 AND status = 'submitted') AS participants,
           (SELECT COUNT(*)::int FROM students WHERE school_id = $2 AND grade = $3 AND section = $4 AND status = 'active') AS class_size
  `, [testId, cls.school_id, cls.grade, cls.section])
  return { participants: r.participants, classSize: Math.max(r.class_size, r.participants) }
}

/** Every test the student has finished (in any class), plus the closed ones their current class had and they missed. */
async function history(studentId: number, schoolId: number, classId: number | null, now: Date): Promise<HistoryRow[]> {
  const { rows } = await pool.query<{ id: number; week_start: string; results_at: Date; taken: boolean; score: number | null; total: number; rank: number; participants: number }>(`
    SELECT t.id, TO_CHAR(t.week_start, 'YYYY-MM-DD') AS week_start, t.results_at, a.id IS NOT NULL AS taken, a.correct_count AS score,
           (SELECT COUNT(*)::int FROM class_weekly_test_questions q WHERE q.test_id = t.id) AS total,
           1 + (SELECT COUNT(*)::int FROM class_weekly_test_attempts b WHERE b.test_id = t.id AND b.status = 'submitted' AND b.correct_count > a.correct_count) AS rank,
           (SELECT COUNT(*)::int FROM class_weekly_test_attempts b WHERE b.test_id = t.id AND b.status = 'submitted') AS participants
    FROM class_weekly_tests t
    LEFT JOIN class_weekly_test_attempts a ON a.test_id = t.id AND a.student_id = $1 AND a.status = 'submitted'
    WHERE t.school_id = $2 AND (a.id IS NOT NULL OR (t.class_id = $3 AND t.closes_at <= $4))
    ORDER BY t.week_start DESC, t.id DESC
  `, [studentId, schoolId, classId, now])
  return rows.map(r => {
    const out = r.results_at <= now
    return {
      testId: r.id, weekStart: r.week_start, taken: r.taken, resultsOut: out, resultsAt: r.results_at.toISOString(), total: r.total,
      score: r.taken ? r.score : null, rank: out && r.taken ? r.rank : null, participants: out ? r.participants : null,
    }
  })
}

// ── Taking the test ───────────────────────────────────────────────────────────
export type TestQuestion = { id: number; subject: string; stem: string; options: string[]; language: string; chosenIndex: number | null }
export type AttemptView = { testId: number; status: 'in_progress' | 'submitted'; now: string; closesAt: string; questions: TestQuestion[] }

/** The test, if it belongs to the student's class now. */
async function testForClass(studentId: number, schoolId: number, testId: number): Promise<TestRow> {
  const cls = await studentClass(studentId, schoolId)
  const { rows: [t] } = await pool.query<TestRow>(`SELECT ${TEST_COLS} FROM class_weekly_tests t WHERE t.id = $1 AND t.class_id = $2`, [testId, cls?.id ?? 0])
  if (!t) throw new WeeklyTestError('Test not found', 404)
  return t
}

/** Starts the test, or carries on where the student left off. */
export async function startAttempt(studentId: number, schoolId: number, testId: number, now: Date = new Date()): Promise<AttemptView> {
  const test = await testForClass(studentId, schoolId, testId)
  if (now < test.opens_at) throw new WeeklyTestError('This test has not opened yet. It opens on Sunday at 7 AM.', 409, 'NOT_OPEN')
  if (now >= test.closes_at) throw deadlinePassed()
  await pool.query('INSERT INTO class_weekly_test_attempts (test_id, student_id) VALUES ($1, $2) ON CONFLICT (test_id, student_id) DO NOTHING', [testId, studentId])
  const { rows: [a] } = await pool.query<{ id: number; status: 'in_progress' | 'submitted' }>('SELECT id, status FROM class_weekly_test_attempts WHERE test_id = $1 AND student_id = $2', [testId, studentId])
  if (a.status === 'submitted') throw new WeeklyTestError('You have already finished this test.', 409, 'ALREADY_FINISHED')
  // The answer key is never selected here, so it can't reach the browser.
  const { rows } = await pool.query<{ id: number; subject_name: string; stem: string; options: string[]; language: string; chosen_index: number | null }>(`
    SELECT q.id, q.subject_name, q.stem, q.options, q.language, x.chosen_index
    FROM class_weekly_test_questions q LEFT JOIN class_weekly_test_answers x ON x.question_id = q.id AND x.attempt_id = $2
    WHERE q.test_id = $1 ORDER BY q.position
  `, [testId, a.id])
  return {
    testId, status: a.status, now: now.toISOString(), closesAt: test.closes_at.toISOString(),
    questions: studentOrder(rows, studentId).map(r => ({ id: r.id, subject: r.subject_name, stem: r.stem, options: r.options, language: r.language, chosenIndex: r.chosen_index })),
  }
}

async function whyRefused(studentId: number, schoolId: number, testId: number, now: Date): Promise<WeeklyTestError> {
  const { rows: [a] } = await pool.query<{ status: string; closes_at: Date }>(`
    SELECT a.status, t.closes_at FROM class_weekly_test_attempts a JOIN class_weekly_tests t ON t.id = a.test_id
    WHERE a.test_id = $1 AND a.student_id = $2 AND t.school_id = $3
  `, [testId, studentId, schoolId])
  if (!a) return new WeeklyTestError('Test not found', 404)
  if (now >= a.closes_at) return deadlinePassed()
  if (a.status === 'submitted') return new WeeklyTestError('You have already finished this test.', 409, 'ALREADY_FINISHED')
  return new WeeklyTestError('Question not found in this test', 404)
}

/** Saves or changes one answer. Refused once the test is finished or the deadline has passed. */
export async function saveAnswer(studentId: number, schoolId: number, testId: number, questionId: number, chosenIndex: number, now: Date = new Date()) {
  // One statement: FOR SHARE makes it wait for a "finish" happening at the same moment, and then refuse.
  const { rowCount } = await pool.query(`
    WITH live AS (
      SELECT a.id FROM class_weekly_test_attempts a JOIN class_weekly_tests t ON t.id = a.test_id
      WHERE a.test_id = $1 AND a.student_id = $2 AND t.school_id = $3 AND a.status = 'in_progress' AND t.closes_at > $6
      FOR SHARE OF a
    )
    INSERT INTO class_weekly_test_answers (attempt_id, question_id, chosen_index)
    SELECT live.id, q.id, $5 FROM live JOIN class_weekly_test_questions q ON q.id = $4 AND q.test_id = $1
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET chosen_index = EXCLUDED.chosen_index, answered_at = NOW()
  `, [testId, studentId, schoolId, questionId, chosenIndex, now])
  if (!rowCount) throw await whyRefused(studentId, schoolId, testId, now)
  return { saved: true }
}

/** "Finish": marks the test. The student can see their own score from here on. */
export async function submitAttempt(studentId: number, schoolId: number, testId: number, now: Date = new Date()) {
  const client = await pool.connect()
  let claimed = false
  try {
    await client.query('BEGIN')
    const { rows: [a] } = await client.query<{ id: number }>(`
      UPDATE class_weekly_test_attempts a SET status = 'submitted', submitted_at = $4 FROM class_weekly_tests t
      WHERE t.id = a.test_id AND a.test_id = $1 AND a.student_id = $2 AND t.school_id = $3 AND a.status = 'in_progress' AND t.closes_at > $4
      RETURNING a.id
    `, [testId, studentId, schoolId, now])
    if (a) {
      // A second statement, so it sees every answer saved before the attempt was closed above.
      await client.query(`UPDATE class_weekly_test_attempts a SET ${SCORE} WHERE a.id = $1`, [a.id])
      claimed = true
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
  if (!claimed) {
    const refusal = await whyRefused(studentId, schoolId, testId, now)
    if (refusal.code !== 'ALREADY_FINISHED') throw refusal // a double tap on Finish is fine
  }
  return { finished: true }
}

// ── Results ───────────────────────────────────────────────────────────────────
export type ResultRow = { rank: number; name: string; score: number; isMe: boolean }
export type ReviewQuestion = TestQuestion & { topic: string | null; correctIndex: number; explanation: string | null }
export type ResultsView = {
  testId: number; weekStart: string; total: number; participants: number; classSize: number
  /** False until Wednesday: the ranking is then empty, and the student's rank, highest and average are null. */
  rankingOut: boolean; rankingAt: string
  highest: number | null; average: number | null
  me: { rank: number | null; score: number } | null
  ranking: ResultRow[]
  /** The student's own right answers per subject. Empty when they did not take the test. */
  subjects: SubjectScore[]
  /** The student's own answers with the key. Empty when they did not take the test. */
  review: ReviewQuestion[]
}

/** The student's own result once they have finished; from Wednesday also everyone's score and rank, for that class and anyone who took the test with them. */
export async function results(studentId: number, schoolId: number, testId: number, now: Date = new Date()): Promise<ResultsView> {
  const cls = await studentClass(studentId, schoolId)
  await closeOverdue(now, { testId })
  const { rows: [test] } = await pool.query<TestRow & { grade: string; section: string; attempt_id: number | null }>(`
    SELECT ${TEST_COLS}, c.grade, c.section, a.id AS attempt_id
    FROM class_weekly_tests t JOIN classes c ON c.id = t.class_id
    LEFT JOIN class_weekly_test_attempts a ON a.test_id = t.id AND a.student_id = $2 AND a.status = 'submitted'
    WHERE t.id = $1 AND t.school_id = $3 AND (a.id IS NOT NULL OR t.class_id = $4)
  `, [testId, studentId, schoolId, cls?.id ?? 0])
  if (!test) throw new WeeklyTestError('Test not found', 404)
  const rankingOut = now >= test.results_at
  if (!rankingOut && test.attempt_id === null) throw new WeeklyTestError('Your score shows as soon as you finish the test. The class ranking comes out on Wednesday at 7 AM.', 409, 'RESULTS_NOT_OUT')

  const { rows } = await pool.query<{ student_id: number; name: string; score: number; total: number }>(`
    SELECT a.student_id, s.name, a.correct_count AS score, a.total_count AS total
    FROM class_weekly_test_attempts a JOIN students s ON s.id = a.student_id WHERE a.test_id = $1 AND a.status = 'submitted'
  `, [testId])
  const ranked = rankByScore(rows)
  const mine = ranked.find(r => r.student_id === studentId)
  const { rows: answered } = mine ? await pool.query<{ id: number; subject_name: string; topic_name: string | null; stem: string; options: string[]; language: string; correct_index: number; explanation: string | null; chosen_index: number | null }>(`
    SELECT q.id, q.subject_name, q.topic_name, q.stem, q.options, q.language, q.correct_index, q.explanation, x.chosen_index
    FROM class_weekly_test_questions q LEFT JOIN class_weekly_test_answers x ON x.question_id = q.id AND x.attempt_id = $2
    WHERE q.test_id = $1 ORDER BY q.position
  `, [testId, test.attempt_id]) : { rows: [] }
  const subjects = new Map<string, SubjectScore>()
  for (const q of answered) {
    const s = subjects.get(q.subject_name) ?? { subject: q.subject_name, correct: 0, total: 0 }
    subjects.set(q.subject_name, { ...s, correct: s.correct + Number(q.chosen_index === q.correct_index), total: s.total + 1 })
  }
  return {
    testId, weekStart: test.week_start, total: rows[0]?.total ?? TOTAL_QUESTIONS,
    rankingOut, rankingAt: test.results_at.toISOString(),
    ...await participation(testId, { school_id: schoolId, grade: test.grade, section: test.section }),
    highest: rankingOut ? ranked[0]?.score ?? null : null,
    average: rankingOut && ranked.length ? Math.round(ranked.reduce((n, r) => n + r.score, 0) / ranked.length * 10) / 10 : null,
    me: mine ? { rank: rankingOut ? mine.rank : null, score: mine.score } : null,
    ranking: (rankingOut ? ranked : []).map(r => ({ rank: r.rank, name: r.name, score: r.score, isMe: r.student_id === studentId })),
    subjects: [...subjects.values()].sort((x, y) => x.subject.localeCompare(y.subject)),
    review: studentOrder(answered, studentId).map(r => ({
      id: r.id, subject: r.subject_name, topic: r.topic_name, stem: r.stem, options: r.options, language: r.language,
      chosenIndex: r.chosen_index, correctIndex: r.correct_index, explanation: r.explanation,
    })),
  }
}

// ── Scheduled job ─────────────────────────────────────────────────────────────
type NoticeText = {
  type: string; title: string; message: string
  /** What parents are told, after the child's first name. Null = this one goes to students only. */
  parentMessage: string | null
}

const RESULTS_NOTICE = { type: 'weekly_test_results', title: '🏆 Weekly test ranks are out', message: 'See your rank and how your class did.' }

/** Parents get "it is open" and, as with the Daily Quiz, one reminder close to the deadline. */
function openNoticeText(n: Notice): NoticeText {
  if (n.kind === 'open') return { type: 'weekly_test_ready', title: '📝 Weekly test is open', message: 'See what you remember from your class. Finish before Tuesday 9 PM.', parentMessage: '’s weekly test is open. It closes on Tuesday at 9 PM.' }
  const type = 'weekly_test_reminder'
  if (n.lastHour) return { type, title: '⏰ Weekly test closes at 9 PM tonight', message: 'You haven’t finished it yet. This is the last reminder.', parentMessage: ' hasn’t finished this week’s test yet. It closes at 9 PM tonight.' }
  if (n.lastDay) return { type, title: '⏰ Last day for the weekly test', message: 'You haven’t finished it yet. It closes at 9 PM today.', parentMessage: null }
  return { type, title: '⏰ Weekly test reminder', message: 'You haven’t finished this week’s test yet. It closes on Tuesday at 9 PM.', parentMessage: null }
}

type Sent = { students: number; parents: number }

/** "It is open" and the reminders, to the students who have not finished the test and, for some, their parents. */
async function notifyOpen(schoolId: number, notice: Notice, now: Date): Promise<Sent> {
  const n = openNoticeText(notice)
  // Claiming the test and writing its notices is one statement, so a repeated run can't send them twice.
  const { rows: [sent] } = await pool.query<Sent>(`
    WITH due AS (
      UPDATE class_weekly_tests t SET last_notice_at = GREATEST($1, $6::timestamptz) -- a run may come a little before the notice's time
      WHERE t.school_id = $2 AND t.opens_at <= $1 AND t.closes_at > $1 AND (t.last_notice_at IS NULL OR t.last_notice_at < $6)
      RETURNING t.id, t.class_id
    ), child AS (
      SELECT due.id AS test_id, s.id, split_part(s.name, ' ', 1) AS first
      FROM due JOIN classes c ON c.id = due.class_id
      JOIN students s ON s.school_id = c.school_id AND s.grade = c.grade AND s.section = c.section AND s.status = 'active'
      WHERE NOT EXISTS (SELECT 1 FROM class_weekly_test_attempts a WHERE a.test_id = due.id AND a.student_id = s.id AND a.status = 'submitted')
    ), to_students AS (
      INSERT INTO notifications (school_id, recipient_student_id, type, title, message, data)
      SELECT $2, child.id, $3, $4, $5, jsonb_build_object('test_id', child.test_id) FROM child
      RETURNING 1
    ), to_parents AS (
      INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data)
      SELECT $2, p.id, $3, $4, child.first || $7::text, jsonb_build_object('test_id', child.test_id, 'student_id', child.id)
      FROM child JOIN student_parents sp ON sp.student_id = child.id JOIN parents p ON p.id = sp.parent_id AND p.school_id = $2
      WHERE $7::text IS NOT NULL
      RETURNING 1
    )
    SELECT (SELECT COUNT(*)::int FROM to_students) AS students, (SELECT COUNT(*)::int FROM to_parents) AS parents
  `, [now, schoolId, n.type, n.title, n.message, notice.at, n.parentMessage])
  return sent
}

/** "Ranks are out", once per test: to the whole class, and to parents with their own child's result. Not for a week that ended long ago (the feature was off for a while). */
async function notifyResults(schoolId: number, now: Date): Promise<Sent> {
  const n = RESULTS_NOTICE
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: due } = await client.query<{ id: number }>(`
      UPDATE class_weekly_tests t SET results_notified_at = $1
      WHERE t.school_id = $2 AND t.results_notified_at IS NULL AND t.results_at <= $1 AND t.results_at > $1::timestamptz - INTERVAL '3 days'
      RETURNING t.id
    `, [now, schoolId])
    const testIds = due.map(t => t.id)
    const { rowCount } = await client.query(`
      INSERT INTO notifications (school_id, recipient_student_id, type, title, message, data)
      SELECT $2, s.id, $3, $4, $5, jsonb_build_object('test_id', t.id)
      FROM class_weekly_tests t JOIN classes c ON c.id = t.class_id
      JOIN students s ON s.school_id = c.school_id AND s.grade = c.grade AND s.section = c.section AND s.status = 'active'
      WHERE t.id = ANY($1::int[])
    `, [testIds, schoolId, n.type, n.title, n.message])
    const parents = await sendResultsToParents(client, schoolId, testIds)
    await client.query('COMMIT')
    return { students: rowCount ?? 0, parents }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

const CLASSES_AT_ONCE = 3

/** Does whatever is due: prepares tests, closes them at the deadline, and sends the "open", reminder and "results" notices. */
export async function runWeeklyTestCron(now: Date = new Date(), budgetMs = 240_000) {
  const deadline = Date.now() + budgetMs
  const summary = { schools: 0, ready: 0, noQuestions: 0, failed: 0, openNotices: 0, resultNotices: 0, parentNotices: 0, outOfTime: false }
  await closeOverdue(now)

  const { rows: all } = await pool.query<{ id: number }>('SELECT id FROM schools WHERE deleted_at IS NULL ORDER BY id')
  const schools: number[] = []
  for (const { id } of all) if (await cached(`feature:${id}:weekly-test`, 60_000, () => schoolHasFeature(id, 'weekly-test'))) schools.push(id)
  summary.schools = schools.length

  const due = roundToPrepare(now)
  if (due && schools.length) {
    const { rows: classes } = await pool.query<ClassRow>(`
      SELECT c.id, c.school_id, c.grade, c.section FROM classes c
      WHERE c.school_id = ANY($1::int[]) AND c.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM class_weekly_tests t WHERE t.class_id = c.id AND t.week_start = $2)
      ORDER BY c.id
    `, [schools, due.weekStart])
    await Promise.all(Array.from({ length: CLASSES_AT_ONCE }, async () => {
      for (let cls = classes.shift(); cls; cls = classes.shift()) {
        if (Date.now() >= deadline) { summary.outOfTime = true; return }
        try {
          if (!await gradeIsOn(cls)) continue
          summary[await prepareClassTest(cls, due) ? 'ready' : 'noQuestions']++
        } catch (err) {
          summary.failed++
          console.error(`[weekly-test] class ${cls.id}`, err)
        }
      }
    }))
  }
  const notice = noticeDue(now)
  for (const id of schools) {
    if (notice) {
      const sent = await notifyOpen(id, notice, now)
      summary.openNotices += sent.students
      summary.parentNotices += sent.parents
    }
    summary.parentNotices += await notifyParentsOfCompletion(id, now)
    const sent = await notifyResults(id, now)
    summary.resultNotices += sent.students
    summary.parentNotices += sent.parents
  }
  return summary
}
