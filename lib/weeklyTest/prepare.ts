// Weekly Test: putting a class's 30 questions together.
//
//   15 come from the daily quizzes the class had that week, 15 are new to the class: question-bank questions on the
//   topics the teachers marked completed that week. A class has a test every week, so a gap is filled from the
//   previous week's daily quizzes, and if that is not enough from earlier in the school year. Only taught topics are used.
import pool from '../db'
import { addDays } from '../dailyQuizRules'
import { TOTAL_QUESTIONS, composeTest, type Round } from './rules'

export type ClassRow = { id: number; school_id: number; grade: string; section: string }

type Question = {
  id: number; subject: string; topic_name: string | null; language: string; stem: string; options: string[]
  correct_index: number; explanation: string | null; fingerprint: string
}
type AskedQuestion = Question & { last_asked: string; in_weekly_test: boolean }
type Year = { label: string; start: string }

/** The school's current year (else its newest). Nothing from before it counts: last year's class was other students. */
async function schoolYear(schoolId: number): Promise<Year | null> {
  const { rows: [y] } = await pool.query<Year>(`
    SELECT label, TO_CHAR(start_date, 'YYYY-MM-DD') AS start FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC NULLS LAST, start_date DESC LIMIT 1
  `, [schoolId])
  return y ?? null
}

/** The topics this class completed between two dates (visible ones only). */
async function completedTopics(cls: ClassRow, year: Year, from: string, to: string): Promise<number[]> {
  const { rows } = await pool.query<{ topic_id: number }>(`
    SELECT st.id AS topic_id
    FROM school_topic_progress p
    JOIN school_topics st ON st.id = p.school_topic_id
    JOIN school_chapters sc ON sc.id = st.school_chapter_id
    JOIN school_subjects ss ON ss.id = sc.school_subject_id
    LEFT JOIN class_chapter_visibility cv ON cv.class_id = p.class_id AND cv.school_chapter_id = sc.id
    LEFT JOIN class_topic_visibility tv ON tv.class_id = p.class_id AND tv.school_topic_id = st.id
    WHERE p.class_id = $1 AND p.status = 'covered' AND p.covered_date BETWEEN $4::date AND $5::date
      AND ss.school_id = $2 AND ss.academic_year = $3 AND ss.grade = $6 AND ss.category = 'academic'
      AND COALESCE(cv.is_active, TRUE) AND COALESCE(tv.is_active, TRUE)
      AND EXISTS (SELECT 1 FROM class_subjects cs WHERE cs.class_id = p.class_id AND LOWER(cs.subject_name) = LOWER(ss.subject_name))
  `, [cls.id, cls.school_id, year.label, from, to, cls.grade])
  return rows.map(r => r.topic_id)
}

/** Every question this class was asked in its daily quizzes between two dates: latest week first, random within a week. */
async function dailyQuestions(classId: number, yearStart: string, from: string, to: string): Promise<AskedQuestion[]> {
  const { rows } = await pool.query<AskedQuestion>(`
    SELECT d.*, TO_CHAR(d.quiz_date, 'YYYY-MM-DD') AS last_asked,
           EXISTS (SELECT 1 FROM class_weekly_test_questions wq JOIN class_weekly_tests w ON w.id = wq.test_id
                   WHERE wq.question_id = d.id AND w.class_id = $1 AND w.week_start >= $4::date) AS in_weekly_test
    FROM (
      SELECT DISTINCT ON (q.id) q.id, i.subject_name AS subject, st.topic_name, q.language, q.stem, q.options, q.correct_index, q.explanation, q.fingerprint, z.quiz_date
      FROM daily_quizzes z
      JOIN daily_quiz_items i ON i.quiz_id = z.id
      JOIN daily_quiz_answers a ON a.item_id = i.id
      JOIN quiz_questions q ON q.id = a.question_id AND q.status = 'active'
      LEFT JOIN school_topics st ON st.id = a.school_topic_id
      WHERE z.class_id = $1 AND z.quiz_date BETWEEN $2::date AND $3::date
      ORDER BY q.id, z.quiz_date DESC
    ) d ORDER BY ($3::date - d.quiz_date) / 7, random()
  `, [classId, from, to, yearStart])
  return rows
}

/** Question-bank questions on these topics, in random order. `onlyNew`: never asked in this class this year, in a daily quiz or a weekly test. */
async function bankQuestions(classId: number, yearStart: string, topicIds: number[], onlyNew: boolean): Promise<Question[]> {
  if (!topicIds.length) return []
  const { rows } = await pool.query<Question>(`
    SELECT * FROM (
      SELECT DISTINCT ON (q.id) q.id, ss.subject_name AS subject, st.topic_name, q.language, q.stem, q.options, q.correct_index, q.explanation, q.fingerprint
      FROM school_topics st
      JOIN school_chapters sc ON sc.id = st.school_chapter_id
      JOIN school_subjects ss ON ss.id = sc.school_subject_id
      JOIN quiz_questions q ON q.status = 'active' AND (q.school_topic_id = st.id
        OR (q.master_topic_id = st.master_topic_id
            AND EXISTS (SELECT 1 FROM quiz_bank_subjects b WHERE b.master_subject_id = q.master_subject_id AND b.published_at IS NOT NULL)))
      WHERE st.id = ANY($1::int[])
        AND NOT ($4::boolean AND (
          EXISTS (SELECT 1 FROM daily_quiz_answers a JOIN daily_quiz_attempts t ON t.id = a.attempt_id
                  JOIN daily_quizzes z ON z.id = t.quiz_id WHERE a.question_id = q.id AND z.class_id = $2 AND z.quiz_date >= $3::date)
          OR EXISTS (SELECT 1 FROM class_weekly_test_questions wq JOIN class_weekly_tests w ON w.id = wq.test_id
                     WHERE wq.question_id = q.id AND w.class_id = $2 AND w.week_start >= $3::date)))
      ORDER BY q.id
    ) b ORDER BY random()
  `, [topicIds, classId, yearStart, onlyNew])
  return rows
}

async function chooseQuestions(cls: ClassRow, round: Round) {
  const year = await schoolYear(cls.school_id)
  const yearStart = year?.start ?? addDays(round.coversFrom, -7)
  const daily = await dailyQuestions(cls.id, yearStart, round.coversFrom, round.coversTo)
  const bank = year ? await bankQuestions(cls.id, yearStart, await completedTopics(cls, year, round.coversFrom, round.coversTo), true) : []
  const chosen = composeTest({ daily, bank, earlier: [] })
  if (chosen.length === TOTAL_QUESTIONS) return chosen

  // Not enough this week.
  const before = addDays(round.coversFrom, -1)
  const asked = await dailyQuestions(cls.id, yearStart, yearStart, before)
  const lastWeek = asked.filter(q => q.last_asked >= addDays(round.coversFrom, -7))
  const older = asked.filter(q => q.last_asked < addDays(round.coversFrom, -7) && !q.in_weekly_test)
  const taught = year ? await completedTopics(cls, year, yearStart, round.coversTo) : []
  return composeTest({
    daily, bank,
    earlier: [
      lastWeek.filter(q => !q.in_weekly_test), // the previous week's questions that are left over
      lastWeek,
      older,
      await bankQuestions(cls.id, yearStart, taught, true),
      asked,
      await bankQuestions(cls.id, yearStart, taught, false),
    ],
  })
}

/**
 * Makes a class's test for the round, once. False only when the class has not been taught or asked anything this
 * school year; nothing is saved then, so the next run or the next visit tries again.
 * Safe to call again or from several places at the same moment: the first one to save wins.
 */
export async function prepareClassTest(cls: ClassRow, round: Round): Promise<boolean> {
  const { rowCount: exists } = await pool.query('SELECT 1 FROM class_weekly_tests WHERE class_id = $1 AND week_start = $2', [cls.id, round.weekStart])
  if (exists) return true
  const chosen = await chooseQuestions(cls, round)
  if (!chosen.length) return false

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: [test] } = await client.query<{ id: number }>(`
      INSERT INTO class_weekly_tests (school_id, class_id, week_start, opens_at, closes_at, results_at) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (class_id, week_start) DO NOTHING RETURNING id
    `, [cls.school_id, cls.id, round.weekStart, round.opensAt, round.closesAt, round.resultsAt])
    if (test) for (const [i, { source, question: q }] of chosen.entries()) await client.query(`
      INSERT INTO class_weekly_test_questions (test_id, position, source, question_id, subject_name, topic_name, language, stem, options, correct_index, explanation, fingerprint)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    `, [test.id, i + 1, source, q.id, q.subject, q.topic_name, q.language, q.stem, JSON.stringify(q.options), q.correct_index, q.explanation, q.fingerprint])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
  return true
}
