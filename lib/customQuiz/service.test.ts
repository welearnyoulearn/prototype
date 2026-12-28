// Customized quizzes against a real Postgres: choosing chapters, marking, and who can see what.
// Runs only when TEST_DATABASE_URL is a throwaway LOCAL database that already has the app's schema:
//   DATABASE_URL=<url> npx tsx scripts/run-migrations.ts
//   TEST_DATABASE_URL=<url> npx tsx --test lib/customQuiz/service.test.ts
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { testDbOpts as opts, testDbUrl } from '../newspaperTestDb'
import { fingerprint } from '../quizBankRules'

let pool: Pool
let service: typeof import('./service')

before(async () => {
  if (!testDbUrl) return
  process.env.DATABASE_URL = testDbUrl
  pool = (await import('../db')).default
  service = await import('./service')
})
after(async () => { await pool?.end() })

const id = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, params)).rows[0].id
const status = (want: number) => (e: unknown) => { assert.equal((e as { status?: number }).status, want); return true }

async function question(topic: number, stem: string, state = 'active') {
  return id(`INSERT INTO quiz_questions (school_topic_id, stem, options, correct_index, explanation, source, status, fingerprint)
    VALUES ($1, $2, '["w1","right","w2","w3"]', 1, 'Because.', 'ai', $3, $4)`, [topic, stem, state, fingerprint(stem)])
}

/** A class with Maths (chapters 1 and 2) and Science (chapter 1), 3 questions per chapter, and two students. */
async function seed() {
  const school = await id(`INSERT INTO schools (name, board) VALUES ($1, 'CBSE')`, [`Custom ${Date.now()}-${Math.random()}`])
  await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1, '2026-27', '2026-06-01', '2027-04-30', TRUE)`, [school])
  const cls = await id(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '7', 'A')`, [school])
  const student = (name: string) => id(`INSERT INTO students (school_id, name, grade, section, status) VALUES ($1, $2, '7', 'A', 'active')`, [school, name])
  const chapters: { chapter: number; topic: number; questions: number[] }[] = []
  const subjects: number[] = []
  for (const [subject, names] of [['Maths', ['Integers', 'Fractions']], ['Science', ['Heat']]] as const) {
    await pool.query(`INSERT INTO class_subjects (class_id, subject_name) VALUES ($1, $2)`, [cls, subject])
    const s = await id(`INSERT INTO school_subjects (school_id, subject_name, grade, academic_year, category) VALUES ($1, $2, '7', '2026-27', 'academic')`, [school, subject])
    subjects.push(s)
    for (const [order, name] of names.entries()) {
      const chapter = await id(`INSERT INTO school_chapters (school_subject_id, chapter_name, chapter_order) VALUES ($1, $2, $3)`, [s, name, order])
      const topic = await id(`INSERT INTO school_topics (school_chapter_id, topic_name) VALUES ($1, $2)`, [chapter, `${name} basics`])
      const questions: number[] = []
      for (const n of [1, 2, 3]) questions.push(await question(topic, `${name} question ${n} of ${school}?`))
      chapters.push({ chapter, topic, questions })
    }
  }
  return { school, cls, subjects, chapters, me: await student('Me'), classmate: await student('Classmate') }
}
const asked = async (quiz: number) => (await pool.query<{ question_id: number }>('SELECT question_id FROM custom_quiz_answers WHERE quiz_id = $1 ORDER BY question_id', [quiz])).rows.map(r => r.question_id)

test('the choices are the class’s own chapters with how many questions each has', opts, async () => {
  const c = await seed()
  await pool.query(`INSERT INTO class_chapter_visibility (class_id, school_chapter_id, is_active) VALUES ($1, $2, FALSE)`, [c.cls, c.chapters[1].chapter])
  const o = await service.customQuizOverview(c.me, c.school)
  assert.deepEqual(o.subjects.map(s => [s.name, s.chapters.map(x => [x.name, x.questions])]), [['Maths', [['Integers', 3]]], ['Science', [['Heat', 3]]]])
  assert.equal(o.unfinished, null)
  assert.deepEqual(o.history, [])
  await assert.rejects(service.createCustomQuiz(c.me, c.school, [c.chapters[1].chapter]), status(404)) // hidden by the teacher
})

test('a quiz has every active question of the chosen chapters, once each, and no answers yet', opts, async () => {
  const c = await seed()
  await question(c.chapters[0].topic, `Pulled ${c.school}?`, 'pulled')
  const twin = await id(`INSERT INTO school_topics (school_chapter_id, topic_name) VALUES ($1, 'Integers again')`, [c.chapters[0].chapter])
  await question(twin, `Integers question 1 of ${c.school}?`)
  const quiz = await service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter, c.chapters[2].chapter, c.chapters[0].chapter])
  assert.equal(quiz.total, 6)
  assert.deepEqual([...new Set(quiz.questions.map(q => q.subject))].sort(), ['Maths', 'Science'])
  assert.deepEqual(quiz.questions.map(q => q.position), [1, 2, 3, 4, 5, 6])
  assert.doesNotMatch(JSON.stringify(quiz), /correctIndex|explanation|isCorrect|questionId|Because/)
})

test('questions of a master syllabus topic are used once its subject is published', opts, async () => {
  const c = await seed()
  const ms = await id(`INSERT INTO master_subjects (board, grade, subject_name) VALUES ('CBSE', '7', $1)`, [`Maths ${c.school}`])
  const mc = await id(`INSERT INTO master_chapters (subject_id, chapter_name) VALUES ($1, 'Integers')`, [ms])
  const mt = await id(`INSERT INTO master_topics (chapter_id, topic_name) VALUES ($1, 'Integers basics')`, [mc])
  await pool.query('UPDATE school_topics SET master_topic_id = $1 WHERE id = $2', [mt, c.chapters[0].topic])
  await pool.query(`INSERT INTO quiz_questions (master_subject_id, master_topic_id, stem, options, correct_index, source, fingerprint) VALUES ($1, $2, 'Master?', '["a","b","c","d"]', 0, 'ai', $3)`, [ms, mt, fingerprint(`Master ${c.school}?`)])
  const count = async () => (await service.customQuizOverview(c.me, c.school)).subjects[0].chapters[0].questions
  assert.equal(await count(), 3)
  await pool.query('INSERT INTO quiz_bank_subjects (master_subject_id, published_at) VALUES ($1, NOW())', [ms])
  assert.equal(await count(), 4)
})

test('submitting shows right, wrong and unanswered with explanations, and nothing changes afterwards', opts, async () => {
  const c = await seed()
  const quiz = await service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter])
  const [first, second, third] = quiz.questions
  await service.saveCustomAnswer(c.me, c.school, quiz.attemptId, first.itemId, 0)
  await service.saveCustomAnswer(c.me, c.school, quiz.attemptId, first.itemId, 1) // changed to the right one
  await service.saveCustomAnswer(c.me, c.school, quiz.attemptId, second.itemId, 2)
  assert.equal((await service.customQuizOverview(c.me, c.school)).unfinished?.answered, 2)
  assert.deepEqual(await service.submitCustomQuiz(c.me, c.school, quiz.attemptId), { completed: true, alreadyFinished: false })
  assert.deepEqual(await service.submitCustomQuiz(c.me, c.school, quiz.attemptId), { completed: true, alreadyFinished: true })

  const done = await service.customQuizView(c.me, c.school, quiz.attemptId)
  assert.deepEqual([done.status, done.correct, done.total], ['submitted', 1, 3])
  assert.deepEqual(done.questions.map(q => [q.chosenIndex, q.isCorrect, q.correctIndex, q.explanation]), [[1, true, 1, 'Because.'], [2, false, 1, 'Because.'], [null, false, 1, 'Because.']])
  await assert.rejects(service.saveCustomAnswer(c.me, c.school, quiz.attemptId, third.itemId, 1), status(409))
  const o = await service.customQuizOverview(c.me, c.school)
  assert.equal(o.unfinished, null)
  assert.deepEqual(o.history.map(h => [h.id, h.correct, h.total, h.chapters]), [[quiz.attemptId, 1, 3, ['Integers']]])
})

test('a quiz is private: a classmate can’t open, answer, submit or list it', opts, async () => {
  const c = await seed(), other = await seed()
  const quiz = await service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter])
  for (const [student, school] of [[c.classmate, c.school], [other.me, other.school]]) {
    await assert.rejects(service.customQuizView(student, school, quiz.attemptId), status(404))
    await assert.rejects(service.saveCustomAnswer(student, school, quiz.attemptId, quiz.questions[0].itemId, 1), status(404))
    await assert.rejects(service.submitCustomQuiz(student, school, quiz.attemptId), status(404))
    const o = await service.customQuizOverview(student, school)
    assert.deepEqual([o.unfinished, o.history], [null, []])
  }
  await assert.rejects(service.createCustomQuiz(c.me, c.school, [other.chapters[0].chapter]), status(404)) // another school's chapter
})

test('it leaves points, daily quiz results, topic mastery and notifications alone', opts, async () => {
  const c = await seed()
  const quiz = await service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter])
  await service.saveCustomAnswer(c.me, c.school, quiz.attemptId, quiz.questions[0].itemId, 1)
  await service.submitCustomQuiz(c.me, c.school, quiz.attemptId)
  for (const sql of ['student_points WHERE student_id = $1', 'daily_quiz_attempts WHERE student_id = $1', 'student_topic_mastery WHERE student_id = $1', 'notifications WHERE recipient_student_id = $1']) {
    assert.equal((await pool.query(`SELECT 1 FROM ${sql}`, [c.me])).rowCount, 0, sql)
  }
})

test('questions of a weekly test still to be announced, or of an unfinished daily quiz, are left out', opts, async () => {
  const c = await seed()
  const [weekly, daily] = c.chapters[0].questions
  const t = await id(`INSERT INTO class_weekly_tests (school_id, class_id, week_start, opens_at, closes_at, results_at) VALUES ($1, $2, '2026-12-20', NOW(), NOW() + INTERVAL '1 day', NOW() + INTERVAL '2 days')`, [c.school, c.cls])
  await pool.query(`INSERT INTO class_weekly_test_questions (test_id, position, source, question_id, subject_name, topic_name, language, stem, options, correct_index, fingerprint)
    SELECT $1, 1, 'bank', id, 'Maths', 'Integers', language, stem, options, correct_index, fingerprint FROM quiz_questions WHERE id = $2`, [t, weekly])
  const z = await id(`INSERT INTO daily_quizzes (school_id, class_id, quiz_date, opens_at, closes_at) VALUES ($1, $2, '2026-12-21', NOW(), NOW() + INTERVAL '1 hour')`, [c.school, c.cls])
  const item = await id(`INSERT INTO daily_quiz_items (quiz_id, position, school_subject_id, subject_name, source, topic_ids) VALUES ($1, 1, $2, 'Maths', 'covered', $3)`, [z, c.subjects[0], [c.chapters[0].topic]])
  const a = await id(`INSERT INTO daily_quiz_attempts (quiz_id, student_id, school_id) VALUES ($1, $2, $3)`, [z, c.me, c.school])
  await pool.query(`INSERT INTO daily_quiz_answers (attempt_id, item_id, question_id, position) VALUES ($1, $2, $3, 1)`, [a, item, daily])

  const mine = await service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter])
  assert.deepEqual(await asked(mine.attemptId), [c.chapters[0].questions[2]])
  const theirs = await service.createCustomQuiz(c.classmate, c.school, [c.chapters[0].chapter])
  assert.deepEqual(await asked(theirs.attemptId), [daily, c.chapters[0].questions[2]])
  await pool.query(`UPDATE class_weekly_tests SET opens_at = NOW() - INTERVAL '3 days', closes_at = NOW() - INTERVAL '2 days', results_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [t])
  await pool.query(`UPDATE daily_quiz_attempts SET status = 'submitted' WHERE id = $1`, [a])
  assert.equal((await service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter])).total, 3)
})

test('a new quiz replaces the unfinished one, even with two taps at once; finished ones stay', opts, async () => {
  const c = await seed()
  const done = await service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter])
  await service.submitCustomQuiz(c.me, c.school, done.attemptId)
  await Promise.allSettled([0, 1, 2].map(() => service.createCustomQuiz(c.me, c.school, [c.chapters[1].chapter])))
  const { rows } = await pool.query<{ status: string }>('SELECT status FROM custom_quizzes WHERE student_id = $1 ORDER BY id', [c.me])
  assert.deepEqual(rows.map(r => r.status), ['submitted', 'in_progress'])
})

test('no questions, or too many, is refused with a clear message', opts, async () => {
  const c = await seed()
  await pool.query(`UPDATE quiz_questions SET status = 'retired' WHERE school_topic_id = $1`, [c.chapters[0].topic])
  await assert.rejects(service.createCustomQuiz(c.me, c.school, [c.chapters[0].chapter]), /no questions for these chapters/)
  await pool.query(`INSERT INTO quiz_questions (school_topic_id, stem, options, correct_index, source, fingerprint)
    SELECT $1, 'Many ' || n, '["a","b","c","d"]', 0, 'ai', 'many-' || n FROM generate_series(1, $2) n`, [c.chapters[1].topic, service.MAX_QUESTIONS])
  await assert.rejects(service.createCustomQuiz(c.me, c.school, [c.chapters[1].chapter]), /Choose fewer chapters/)
})
