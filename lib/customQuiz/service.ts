// Customized quizzes: a student picks chapters and gets every question the bank has for them, then sees the right
// answers and explanations as soon as they submit.
//
// - Reuses the daily quiz's class, subject and "which questions may this class use" rules (lib/dailyQuiz.ts).
// - Private: every function takes the student id the route resolved from the session, and another student's quiz is
//   simply "not found". No points, levels, notices or reports come from these quizzes.
// - Questions whose answers must stay hidden for now are left out: the class's weekly test until its results are out,
//   and the student's own unfinished daily quiz.

import pool from '@/lib/db'
import { DailyQuizError, TOPIC_QUESTION_MATCH, classSyllabusSubjects, studentContext, type ClassRow } from '@/lib/dailyQuiz'

/** A quiz bigger than this is refused with a message, never cut short silently. */
export const MAX_QUESTIONS = 200
const HISTORY = 20

export type ChapterOption = { id: number; name: string; questions: number }
export type SubjectOption = { id: number; name: string; chapters: ChapterOption[] }
export type CustomQuizRow = {
  id: number; createdAt: string; subjects: string[]; chapters: string[]
  status: 'in_progress' | 'submitted'; answered: number; correct: number | null; total: number
}
export type CustomQuizOverview = {
  hasClass: boolean; maxQuestions: number; subjects: SubjectOption[]
  unfinished: CustomQuizRow | null; history: CustomQuizRow[]
}
export type CustomQuizQuestion = {
  itemId: number; position: number; subject: string; topic: string | null
  stem: string; options: string[]; language: string; chosenIndex: number | null
  // Only once submitted:
  correctIndex?: number; explanation?: string | null; isCorrect?: boolean | null; questionId?: number
}
export type CustomQuizView = {
  attemptId: number; createdAt: string; status: 'in_progress' | 'submitted'; chapters: string[]
  correct: number | null; total: number; questions: CustomQuizQuestion[]
}

/** Topics `st` of chapters `sc` that class $1 can see, with the questions `q` it may practise now. $2 = the student. */
const USABLE_QUESTIONS = `
  school_topics st
  LEFT JOIN class_topic_visibility tv ON tv.class_id = $1 AND tv.school_topic_id = st.id
  JOIN quiz_questions q ON ${TOPIC_QUESTION_MATCH}
  WHERE COALESCE(tv.is_active, TRUE)
    AND NOT EXISTS (SELECT 1 FROM class_weekly_test_questions wq JOIN class_weekly_tests w ON w.id = wq.test_id
                    WHERE wq.question_id = q.id AND w.class_id = $1 AND w.results_at > NOW())
    AND NOT EXISTS (SELECT 1 FROM daily_quiz_answers da JOIN daily_quiz_attempts dt ON dt.id = da.attempt_id
                    WHERE da.question_id = q.id AND dt.student_id = $2 AND dt.status = 'in_progress')`

/** The class's subjects and the chapters it can see, with how many questions each chapter has. */
async function chapterOptions(cls: ClassRow, studentId: number): Promise<SubjectOption[]> {
  const subjects = await classSyllabusSubjects(cls)
  if (!subjects.length) return []
  const { rows } = await pool.query<{ school_subject_id: number; id: number; name: string; questions: number }>(`
    SELECT sc.school_subject_id, sc.id, sc.chapter_name AS name,
           (SELECT COUNT(DISTINCT q.fingerprint)::int FROM ${USABLE_QUESTIONS} AND st.school_chapter_id = sc.id) AS questions
    FROM school_chapters sc
    LEFT JOIN class_chapter_visibility cv ON cv.class_id = $1 AND cv.school_chapter_id = sc.id
    WHERE sc.school_subject_id = ANY($3::int[]) AND COALESCE(cv.is_active, TRUE)
    ORDER BY sc.chapter_order, sc.id
  `, [cls.id, studentId, subjects.map(s => s.school_subject_id)])
  return subjects
    .map(s => ({
      id: s.school_subject_id, name: s.subject_name,
      chapters: rows.filter(r => r.school_subject_id === s.school_subject_id).map(r => ({ id: r.id, name: r.name, questions: r.questions })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** What the student can choose from, their unfinished quiz and their past ones. */
export async function customQuizOverview(studentId: number, schoolId: number): Promise<CustomQuizOverview> {
  const { cls } = await studentContext(studentId, schoolId)
  const subjects = cls ? await chapterOptions(cls, studentId) : []
  const { rows } = await pool.query<{ id: number; created_at: Date; subject_names: string[]; chapter_names: string[]; status: CustomQuizRow['status']; correct_count: number | null; total_count: number; answered: number }>(`
    SELECT z.id, z.created_at, z.subject_names, z.chapter_names, z.status, z.correct_count, z.total_count,
           (SELECT COUNT(a.chosen_index)::int FROM custom_quiz_answers a WHERE a.quiz_id = z.id) AS answered
    FROM custom_quizzes z WHERE z.student_id = $1 AND z.school_id = $2
    ORDER BY z.id DESC LIMIT $3
  `, [studentId, schoolId, HISTORY + 1])
  const quizzes = rows.map((r): CustomQuizRow => ({
    id: r.id, createdAt: r.created_at.toISOString(), subjects: r.subject_names, chapters: r.chapter_names,
    status: r.status, answered: r.answered, correct: r.correct_count, total: r.total_count,
  }))
  return {
    hasClass: cls !== null, maxQuestions: MAX_QUESTIONS, subjects,
    unfinished: quizzes.find(q => q.status === 'in_progress') ?? null,
    history: quizzes.filter(q => q.status === 'submitted').slice(0, HISTORY),
  }
}

/** Makes a quiz from every usable question of the chosen chapters, in random order. Replaces an unfinished one. */
export async function createCustomQuiz(studentId: number, schoolId: number, chapterIds: number[]): Promise<CustomQuizView> {
  const { cls } = await studentContext(studentId, schoolId)
  if (!cls) throw new DailyQuizError('You are not in a class yet, so there are no chapters to choose from.', 409)

  // Only chapters of the student's own class subjects that their teacher hasn't hidden.
  const wanted = [...new Set(chapterIds)]
  const subjects = await classSyllabusSubjects(cls)
  const { rows: chapters } = await pool.query<{ id: number; chapter_name: string; subject_name: string }>(`
    SELECT sc.id, sc.chapter_name, s.subject_name
    FROM school_chapters sc
    JOIN UNNEST($2::int[], $3::text[]) AS s(id, subject_name) ON s.id = sc.school_subject_id
    LEFT JOIN class_chapter_visibility cv ON cv.class_id = $1 AND cv.school_chapter_id = sc.id
    WHERE sc.id = ANY($4::int[]) AND COALESCE(cv.is_active, TRUE)
    ORDER BY s.subject_name, sc.chapter_order, sc.id
  `, [cls.id, subjects.map(s => s.school_subject_id), subjects.map(s => s.subject_name), wanted])
  if (chapters.length !== wanted.length) throw new DailyQuizError('One of these chapters is not available for your class. Refresh and choose again.', 404)

  // The same question can sit under two topics; it is asked once.
  const { rows: questions } = await pool.query<{ id: number; chapter_id: number; topic_name: string }>(`
    SELECT DISTINCT ON (q.fingerprint) q.id, st.school_chapter_id AS chapter_id, st.topic_name
    FROM ${USABLE_QUESTIONS} AND st.school_chapter_id = ANY($3::int[])
    ORDER BY q.fingerprint, st.id, q.id
  `, [cls.id, studentId, wanted])
  if (!questions.length) throw new DailyQuizError('There are no questions for these chapters yet. Try another chapter.', 409)
  if (questions.length > MAX_QUESTIONS) throw new DailyQuizError(`These chapters have ${questions.length} questions. Choose fewer chapters: a quiz can have up to ${MAX_QUESTIONS}.`, 409)

  const subjectOf = new Map(chapters.map(c => [c.id, c.subject_name]))
  const client = await pool.connect()
  let quizId: number
  try {
    await client.query('BEGIN')
    // Two taps on Create take turns, so the later one replaces the earlier instead of failing.
    await client.query('SELECT 1 FROM students WHERE id = $1 FOR UPDATE', [studentId])
    await client.query(`DELETE FROM custom_quizzes WHERE student_id = $1 AND status = 'in_progress'`, [studentId])
    const { rows: [quiz] } = await client.query<{ id: number }>(`
      INSERT INTO custom_quizzes (school_id, student_id, subject_names, chapter_names, total_count) VALUES ($1, $2, $3, $4, $5) RETURNING id
    `, [schoolId, studentId, [...new Set(chapters.map(c => c.subject_name))], chapters.map(c => c.chapter_name), questions.length])
    quizId = quiz.id
    await client.query(`
      INSERT INTO custom_quiz_answers (quiz_id, question_id, subject_name, topic_name, position)
      SELECT $1, u.question_id, u.subject_name, u.topic_name, ROW_NUMBER() OVER (ORDER BY random())
      FROM UNNEST($2::int[], $3::text[], $4::text[]) AS u(question_id, subject_name, topic_name)
    `, [quizId, questions.map(q => q.id), questions.map(q => subjectOf.get(q.chapter_id)!), questions.map(q => q.topic_name)])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally { client.release() }
  return customQuizView(studentId, schoolId, quizId)
}

const notFound = () => new DailyQuizError('Quiz not found', 404)

/** The student's own quiz. Right answers and explanations are included only once it is submitted. */
export async function customQuizView(studentId: number, schoolId: number, quizId: number): Promise<CustomQuizView> {
  const { rows: [z] } = await pool.query<{ id: number; created_at: Date; status: CustomQuizView['status']; chapter_names: string[]; correct_count: number | null }>(
    'SELECT id, created_at, status, chapter_names, correct_count FROM custom_quizzes WHERE id = $1 AND student_id = $2 AND school_id = $3', [quizId, studentId, schoolId])
  if (!z) throw notFound()
  const { rows } = await pool.query<{ id: number; position: number; subject_name: string; topic_name: string | null; stem: string; options: string[]; language: string; chosen_index: number | null; correct_index: number; explanation: string | null; is_correct: boolean | null; question_id: number }>(`
    SELECT a.id, a.position, a.subject_name, a.topic_name, q.stem, q.options, q.language, a.chosen_index,
           q.correct_index, q.explanation, a.is_correct, a.question_id
    FROM custom_quiz_answers a JOIN quiz_questions q ON q.id = a.question_id
    WHERE a.quiz_id = $1 ORDER BY a.position
  `, [z.id])
  const done = z.status === 'submitted'
  return {
    attemptId: z.id, createdAt: z.created_at.toISOString(), status: z.status, chapters: z.chapter_names,
    correct: done ? z.correct_count : null, total: rows.length,
    questions: rows.map(r => ({
      itemId: r.id, position: r.position, subject: r.subject_name, topic: r.topic_name,
      stem: r.stem, options: r.options, language: r.language, chosenIndex: r.chosen_index,
      ...(done ? { correctIndex: r.correct_index, explanation: r.explanation, isCorrect: r.is_correct, questionId: r.question_id } : {}),
    })),
  }
}

/** Saves or changes one answer while the quiz is unfinished. */
export async function saveCustomAnswer(studentId: number, schoolId: number, quizId: number, itemId: number, chosenIndex: number) {
  // Locking the quiz row makes an answer and a submit take turns, so nothing changes after marking.
  const { rows: [r] } = await pool.query<{ status: string | null; saved: number }>(`
    WITH z AS (SELECT id, status FROM custom_quizzes WHERE id = $1 AND student_id = $2 AND school_id = $3 FOR UPDATE),
    saved AS (
      UPDATE custom_quiz_answers a SET chosen_index = $5 FROM z
      WHERE a.quiz_id = z.id AND a.id = $4 AND z.status = 'in_progress' RETURNING a.id)
    SELECT (SELECT status FROM z) AS status, (SELECT COUNT(*)::int FROM saved) AS saved
  `, [quizId, studentId, schoolId, itemId, chosenIndex])
  if (!r.status) throw notFound()
  if (r.status === 'submitted') throw new DailyQuizError('This quiz is already finished.', 409)
  if (!r.saved) throw new DailyQuizError('Question not found in this quiz', 404)
  return { saved: true }
}

/** Marks the quiz. Unanswered questions count as not correct. Submitting twice changes nothing. */
export async function submitCustomQuiz(studentId: number, schoolId: number, quizId: number) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: [z] } = await client.query<{ status: string }>(
      'SELECT status FROM custom_quizzes WHERE id = $1 AND student_id = $2 AND school_id = $3 FOR UPDATE', [quizId, studentId, schoolId])
    if (!z) throw notFound()
    if (z.status === 'in_progress') {
      await client.query(`
        UPDATE custom_quiz_answers a SET is_correct = (a.chosen_index IS NOT NULL AND a.chosen_index = q.correct_index)
        FROM quiz_questions q WHERE q.id = a.question_id AND a.quiz_id = $1
      `, [quizId])
      await client.query(`
        UPDATE custom_quizzes z SET status = 'submitted', submitted_at = NOW(), correct_count = s.correct, total_count = s.total
        FROM (SELECT COUNT(*) FILTER (WHERE is_correct)::int AS correct, COUNT(*)::int AS total FROM custom_quiz_answers WHERE quiz_id = $1) s
        WHERE z.id = $1
      `, [quizId])
    }
    await client.query('COMMIT')
    return { completed: true, alreadyFinished: z.status === 'submitted' }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally { client.release() }
}
