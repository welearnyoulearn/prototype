// Weekly Test against a real Postgres: a class's whole week, from choosing the questions to Wednesday's ranking.
// Runs only when TEST_DATABASE_URL is a throwaway LOCAL database that already has the app's schema:
//   DATABASE_URL=<url> npx tsx scripts/run-migrations.ts
//   TEST_DATABASE_URL=<url> npx tsx --test lib/weeklyTest/service.test.ts
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { testDbOpts as opts, testDbUrl } from '../newspaperTestDb'
import { fingerprint } from '../quizBankRules'
import { roundFor } from './rules'

const ist = (s: string) => new Date(`${s}:00+05:30`)
const round = roundFor('2026-12-20')
const OPEN = ist('2026-12-20T09:00'), LAST_MINUTE = ist('2026-12-22T20:59'), CLOSED = ist('2026-12-22T21:00'), RESULTS = ist('2026-12-23T07:00'), BEFORE_RESULTS = ist('2026-12-23T06:59')
type Cls = { id: number; school_id: number; grade: string; section: string }

let pool: Pool
let service: typeof import('./service')
let prepare: typeof import('./prepare')

before(async () => {
  if (!testDbUrl) return
  process.env.DATABASE_URL = testDbUrl
  pool = (await import('../db')).default
  service = await import('./service')
  prepare = await import('./prepare')
})
after(async () => { await pool?.end() })

const id = async (sql: string, params: unknown[]) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, params)).rows[0].id

/** A class with 3 subjects x 2 topics completed that week, `daily` questions asked in its daily quizzes and `bank` unused ones. */
async function seedClass(o: { students?: number; daily?: number; bank?: number; topics?: boolean } = {}) {
  const school = await id(`INSERT INTO schools (name, board) VALUES ($1, 'CBSE')`, [`Weekly ${Date.now()}-${Math.random()}`])
  await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1, '2026-27', '2026-06-01', '2027-04-30', TRUE)`, [school])
  await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, 'weekly-test', TRUE)`, [school])
  const cls: Cls = { id: await id(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '7', 'A')`, [school]), school_id: school, grade: '7', section: 'A' }
  const students: number[] = []
  for (let i = 0; i < (o.students ?? 4); i++) students.push(await id(`INSERT INTO students (school_id, name, grade, section, status) VALUES ($1, $2, '7', 'A', 'active')`, [school, `Student ${String.fromCharCode(65 + i)}`]))
  const topics: { id: number; subject: string; subjectId: number }[] = []
  for (const subject of ['English', 'Maths', 'Science']) {
    await pool.query(`INSERT INTO class_subjects (class_id, subject_name) VALUES ($1, $2)`, [cls.id, subject])
    const subjectId = await id(`INSERT INTO school_subjects (school_id, subject_name, grade, academic_year, category) VALUES ($1, $2, '7', '2026-27', 'academic')`, [school, subject])
    const chapter = await id(`INSERT INTO school_chapters (school_subject_id, chapter_name) VALUES ($1, 'Chapter 1')`, [subjectId])
    for (const t of ['one', 'two']) {
      const topic = await id(`INSERT INTO school_topics (school_chapter_id, topic_name) VALUES ($1, $2)`, [chapter, `${subject} ${t}`])
      topics.push({ id: topic, subject, subjectId })
      // 'two' was completed the week before, so it must not be used.
      if (o.topics !== false) await pool.query(`INSERT INTO school_topic_progress (class_id, school_topic_id, status, covered_date) VALUES ($1, $2, 'covered', $3)`, [cls.id, topic, t === 'one' ? '2026-12-16' : '2026-12-12'])
    }
  }
  const question = (topicId: number, stem: string) => id(`
    INSERT INTO quiz_questions (school_topic_id, language, stem, options, correct_index, explanation, difficulty, source, fingerprint)
    VALUES ($1, 'english', $2, '["w1","right","w2","w3"]', 1, 'Because.', 'easy', 'ai', $3)`, [topicId, stem, fingerprint(stem)])
  // One question per subject per student per day, Monday to Saturday, as the daily quiz really asks them.
  const quizzes = new Map<string, { quiz: number; items: number[] }>(), attempts = new Map<string, number>()
  for (let i = 0; i < (o.daily ?? 0); i++) {
    const day = `2026-12-${14 + Math.floor(i / 3) % 6}`, student = students[Math.floor(i / 18)]
    if (!quizzes.has(day)) {
      const quiz = await id(`INSERT INTO daily_quizzes (school_id, class_id, quiz_date, opens_at, closes_at) VALUES ($1, $2, $3::date, $3::date + INTERVAL '15 hours', $3::date + INTERVAL '21 hours')`, [school, cls.id, day])
      const items: number[] = []
      for (const t of topics.filter((_, n) => n % 2 === 0)) items.push(await id(`INSERT INTO daily_quiz_items (quiz_id, position, school_subject_id, subject_name, source, topic_ids) VALUES ($1, $2, $3, $4, 'covered', $5)`, [quiz, items.length + 1, t.subjectId, t.subject, [t.id]]))
      quizzes.set(day, { quiz, items })
    }
    const { quiz, items } = quizzes.get(day)!, key = `${day}-${student}`
    if (!attempts.has(key)) attempts.set(key, await id(`INSERT INTO daily_quiz_attempts (quiz_id, student_id, school_id, is_late) VALUES ($1, $2, $3, FALSE)`, [quiz, student, school]))
    const topic = topics[(i % 3) * 2].id
    await pool.query(`INSERT INTO daily_quiz_answers (attempt_id, item_id, question_id, school_topic_id, position) VALUES ($1, $2, $3, $4, $5)`, [attempts.get(key), items[i % 3], await question(topic, `Daily question number ${i} of ${cls.id}?`), topic, i % 3 + 1])
  }
  for (let i = 0; i < (o.bank ?? 0); i++) await question(topics[(i * 2) % 6].id, `Unused bank question ${i} of ${cls.id}?`)
  return { cls, students, school, topics }
}
type Q = { id: number; source: string; topic_name: string; stem: string; correct_index: number; options: string[]; position: number }
const testOf = async (cls: Cls) => (await pool.query<{ id: number }>('SELECT id FROM class_weekly_tests WHERE class_id = $1', [cls.id])).rows[0]
const questionsOf = async (testId: number) => (await pool.query<Q>('SELECT * FROM class_weekly_test_questions WHERE test_id = $1 ORDER BY position', [testId])).rows
const mixOf = (qs: Q[]) => ['daily', 'bank', 'earlier'].map(s => qs.filter(q => q.source === s).length)
const refused = (code: string) => (e: unknown) => (e as { code?: string }).code === code

/** Answers `right` questions correctly and `wrong` ones wrongly. */
async function answer(student: number, school: number, testId: number, right: number, wrong = 0) {
  await service.startAttempt(student, school, testId, OPEN)
  const qs = await questionsOf(testId)
  await Promise.all(qs.slice(0, right + wrong).map((q, i) => service.saveAnswer(student, school, testId, q.id, i < right ? q.correct_index : (q.correct_index + 1) % 4, OPEN)))
}

test('30 questions: 15 from the week\'s daily quizzes, 15 the class has never been asked, on that week\'s completed topics', opts, async () => {
  const { cls, topics } = await seedClass({ daily: 24, bank: 30 })
  // In the bank, but on a topic completed the week before.
  await pool.query(`INSERT INTO quiz_questions (school_topic_id, language, stem, options, correct_index, explanation, difficulty, source, fingerprint)
    SELECT $1::int, 'english', 'Old topic ' || n || ' of ' || $1::int, '["a","b","c","d"]', 0, 'x', 'easy', 'ai', 'old-' || $1::int || '-' || n FROM generate_series(1, 20) n`, [topics[1].id])
  assert.equal(await prepare.prepareClassTest(cls, round), true)
  const qs = await questionsOf((await testOf(cls)).id)
  assert.deepEqual(mixOf(qs), [15, 15, 0])
  assert.deepEqual(qs.map(q => q.position), Array.from({ length: 30 }, (_, i) => i + 1))
  assert.ok(qs.every(q => q.stem.startsWith(q.source === 'daily' ? 'Daily question' : 'Unused bank question')))
  assert.ok(qs.every(q => q.topic_name.endsWith('one')), 'only topics completed this week')
  assert.deepEqual(Object.values(Object.groupBy(qs, q => q.topic_name)).map(g => g!.length), [10, 10, 10], 'every subject gets the same share')
  assert.equal(await prepare.prepareClassTest(cls, round), true, 'preparing again changes nothing')
  assert.equal((await questionsOf((await testOf(cls)).id))[0].id, qs[0].id)
})

test('a question used in an earlier weekly test of the class is not new any more', opts, async () => {
  const { cls } = await seedClass({ daily: 24, bank: 36 })
  await prepare.prepareClassTest(cls, round)
  const used = new Set((await questionsOf((await testOf(cls)).id)).filter(q => q.source === 'bank').map(q => q.stem))
  await pool.query(`UPDATE school_topic_progress SET covered_date = '2026-12-22' WHERE class_id = $1 AND covered_date = '2026-12-16'`, [cls.id])
  await pool.query(`UPDATE daily_quizzes SET quiz_date = quiz_date + 7 WHERE class_id = $1`, [cls.id])
  assert.equal(await prepare.prepareClassTest(cls, roundFor('2026-12-27')), true)
  const { rows } = await pool.query<{ stem: string }>(`SELECT q.stem FROM class_weekly_test_questions q JOIN class_weekly_tests t ON t.id = q.test_id WHERE t.class_id = $1 AND t.week_start = '2026-12-27' AND q.source = 'bank'`, [cls.id])
  assert.equal(rows.length, 15)
  assert.ok(rows.every(r => !used.has(r.stem)))
})

test('few daily-quiz questions: the bank fills the rest', opts, async () => {
  const { cls } = await seedClass({ daily: 6, bank: 30 })
  assert.equal(await prepare.prepareClassTest(cls, round), true)
  assert.deepEqual(mixOf(await questionsOf((await testOf(cls)).id)), [6, 24, 0])
})

/** Moves everything the class did back by whole weeks, so the test's own week is empty. */
async function weeksAgo(cls: Cls, weeks: number) {
  await pool.query('UPDATE daily_quizzes SET quiz_date = quiz_date - $2::int * 7 WHERE class_id = $1', [cls.id, weeks])
  await pool.query('UPDATE school_topic_progress SET covered_date = covered_date - $2::int * 7 WHERE class_id = $1', [cls.id, weeks])
}

test('too few questions this week: the previous week\'s daily quizzes fill the gap, unused ones first', opts, async () => {
  // Last week: 45 daily questions, 15 of them used in last week's test. This week: 6 bank questions on one new topic.
  const { cls, topics } = await seedClass({ daily: 45, bank: 15 })
  await weeksAgo(cls, 1)
  await prepare.prepareClassTest(cls, roundFor('2026-12-13'))
  const used = new Set((await questionsOf((await testOf(cls)).id)).map(q => q.stem))
  await pool.query(`UPDATE school_topic_progress SET covered_date = '2026-12-15' WHERE class_id = $1 AND school_topic_id = $2`, [cls.id, topics[1].id])
  await pool.query(`INSERT INTO quiz_questions (school_topic_id, language, stem, options, correct_index, explanation, difficulty, source, fingerprint)
    SELECT $1::int, 'english', 'This week ' || n || ' of ' || $1::int, '["a","b","c","d"]', 0, 'x', 'easy', 'ai', 'week-' || $1::int || '-' || n FROM generate_series(1, 6) n`, [topics[1].id])
  assert.equal(await prepare.prepareClassTest(cls, round), true)
  const { rows: qs } = await pool.query<Q>(`SELECT q.* FROM class_weekly_test_questions q JOIN class_weekly_tests t ON t.id = q.test_id WHERE t.class_id = $1 AND t.week_start = '2026-12-20'`, [cls.id])
  assert.deepEqual(mixOf(qs), [0, 6, 24])
  assert.ok(qs.filter(q => q.source === 'earlier').every(q => q.stem.startsWith('Daily question') && !used.has(q.stem)))
})

test('a holiday week still has a full test, from older weeks and the bank on topics already taught', opts, async () => {
  const { cls } = await seedClass({ daily: 12, bank: 30 })
  await weeksAgo(cls, 4)
  assert.equal(await prepare.prepareClassTest(cls, round), true)
  const qs = await questionsOf((await testOf(cls)).id)
  assert.deepEqual(mixOf(qs), [0, 0, 30])
  assert.equal(qs.filter(q => q.stem.startsWith('Daily question')).length, 12, 'daily-quiz questions before bank ones')
})

test('every week has a test, even when all questions have been used before', opts, async () => {
  const { cls } = await seedClass({ daily: 24, bank: 10 })
  for (const sunday of ['2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10']) {
    assert.equal(await prepare.prepareClassTest(cls, roundFor(sunday)), true)
    const { rowCount } = await pool.query(`SELECT 1 FROM class_weekly_test_questions q JOIN class_weekly_tests t ON t.id = q.test_id WHERE t.class_id = $1 AND t.week_start = $2`, [cls.id, sunday])
    assert.equal(rowCount, 30, sunday)
  }
})

test('fewer than 30 questions in the whole year: a shorter test, marked out of its own total', opts, async () => {
  const { students, school } = await seedClass({ daily: 9 })
  const page = await service.overview(students[0], school, OPEN)
  assert.deepEqual([page.state, page.totalQuestions], ['open', 9])
  await answer(students[0], school, page.testId!, 7, 2)
  await service.submitAttempt(students[0], school, page.testId!, OPEN)
  const r = await service.results(students[0], school, page.testId!, RESULTS)
  assert.deepEqual([r.me!.score, r.total], [7, 9])
})

test('a class with nothing taught yet: no test, and it is made as soon as there is something', opts, async () => {
  const { cls, students, school, topics } = await seedClass({ topics: false, bank: 30 })
  assert.equal((await service.overview(students[0], school, OPEN)).state, 'no_test')
  assert.equal(await testOf(cls), undefined)
  await pool.query(`INSERT INTO school_topic_progress (class_id, school_topic_id, status, covered_date) SELECT $1, unnest($2::int[]), 'covered', '2026-12-18'`, [cls.id, topics.map(t => t.id)])
  assert.equal((await service.overview(students[0], school, OPEN)).state, 'open')
})

test('several callers at once make one test', opts, async () => {
  const { cls } = await seedClass({ daily: 24, bank: 30 })
  await Promise.all(Array.from({ length: 5 }, () => prepare.prepareClassTest(cls, round)))
  assert.equal((await pool.query('SELECT 1 FROM class_weekly_tests WHERE class_id = $1', [cls.id])).rowCount, 1)
  assert.equal((await questionsOf((await testOf(cls)).id)).length, 30)
})

test('a whole week: deadline, hidden scores, ranking, participants and history', opts, async () => {
  const { cls, students: [a, b, c, d], school } = await seedClass({ daily: 24, bank: 30 })
  // Nobody ran the job: the first student to open the page gets the test.
  const first = await service.overview(a, school, OPEN)
  assert.deepEqual([first.state, first.attempt, first.participants, first.classSize], ['open', null, 0, 4])
  const testId = first.testId!
  const [q1] = await questionsOf(testId)

  await assert.rejects(service.startAttempt(a, school, testId, ist('2026-12-20T06:59')), refused('NOT_OPEN'))
  await assert.rejects(service.saveAnswer(a, school, testId, q1.id, 0, OPEN), /not found/i, 'not started')
  const view = await service.startAttempt(a, school, testId, OPEN)
  assert.equal(view.questions.length, 30)
  assert.doesNotMatch(JSON.stringify(view), /correct|explanation|Because/i, 'no answer key in the browser')

  await answer(a, school, testId, 20, 10)
  await service.saveAnswer(a, school, testId, q1.id, (q1.correct_index + 1) % 4, OPEN) // changes a right answer to a wrong one
  await service.submitAttempt(a, school, testId, LAST_MINUTE)
  await service.submitAttempt(a, school, testId, LAST_MINUTE) // double tap

  // Finished while the test is still open: a's own score, subjects and the right answers at once, but no rank and no classmates.
  const own = await service.results(a, school, testId, LAST_MINUTE)
  assert.deepEqual([own.me, own.rankingOut, own.ranking, own.highest, own.average], [{ rank: null, score: 19 }, false, [], null, null])
  assert.deepEqual([own.subjects.reduce((n, s) => n + s.correct, 0), own.subjects.reduce((n, s) => n + s.total, 0)], [19, 30])
  assert.deepEqual([own.review.length, own.review.filter(x => x.chosenIndex === x.correctIndex).length], [30, 19])
  assert.doesNotMatch(JSON.stringify(own), /Student /, 'no classmate')
  const listed = (await service.overview(a, school, LAST_MINUTE)).history[0]
  assert.deepEqual([listed.testId, listed.score, listed.rank, listed.participants, listed.resultsOut], [testId, 19, null, null, false])
  await assert.rejects(service.saveAnswer(a, school, testId, q1.id, q1.correct_index, LAST_MINUTE), refused('ALREADY_FINISHED'))
  await assert.rejects(service.startAttempt(a, school, testId, LAST_MINUTE), refused('ALREADY_FINISHED'))

  await answer(b, school, testId, 25)          // saved but never pressed Finish
  await assert.rejects(service.results(b, school, testId, LAST_MINUTE), refused('RESULTS_NOT_OUT'), 'nothing before finishing')
  assert.equal((await service.overview(b, school, LAST_MINUTE)).history.length, 0)
  await answer(c, school, testId, 19)
  await service.submitAttempt(c, school, testId, OPEN)
  await service.startAttempt(d, school, testId, OPEN) // opened it, answered nothing

  // From Tuesday 9 PM everything is refused.
  await assert.rejects(service.saveAnswer(b, school, testId, q1.id, 0, CLOSED), refused('DEADLINE_PASSED'))
  await assert.rejects(service.submitAttempt(b, school, testId, CLOSED), refused('DEADLINE_PASSED'))
  await assert.rejects(service.startAttempt(d, school, testId, CLOSED), refused('DEADLINE_PASSED'))
  assert.equal((await pool.query('SELECT 1 FROM class_weekly_test_answers x JOIN class_weekly_test_attempts t ON t.id = x.attempt_id WHERE t.student_id = $1', [b])).rowCount, 25)

  // Closed: b, whose test the deadline finished, gets the same. Ranks still wait for Wednesday.
  const closed = await service.results(b, school, testId, CLOSED)
  assert.deepEqual([closed.me, closed.rankingOut, closed.ranking, closed.review.length], [{ rank: null, score: 25 }, false, [], 30])
  const waiting = await service.overview(a, school, BEFORE_RESULTS)
  assert.equal(waiting.state, 'marking')
  assert.equal(waiting.participants, 3)
  assert.deepEqual([waiting.history[0].score, waiting.history[0].rank, waiting.history[0].participants, waiting.history[0].resultsOut], [19, null, null, false])
  assert.deepEqual((await service.results(a, school, testId, BEFORE_RESULTS)).ranking, [])
  await assert.rejects(service.results(d, school, testId, BEFORE_RESULTS), refused('RESULTS_NOT_OUT'), 'missed it: only the class ranking is left to see')

  // Wednesday: b 25, a and c 19 (equal rank), d did not take part.
  const r = await service.results(a, school, testId, RESULTS)
  assert.deepEqual(r.ranking, [
    { rank: 1, name: 'Student B', score: 25, isMe: false }, { rank: 2, name: 'Student A', score: 19, isMe: true }, { rank: 2, name: 'Student C', score: 19, isMe: false },
  ])
  assert.deepEqual([r.participants, r.classSize, r.highest, r.average, r.total, r.me], [3, 4, 25, 21, 30, { rank: 2, score: 19 }])
  assert.equal(r.review.length, 30)
  assert.equal(r.review.filter(x => x.chosenIndex === x.correctIndex).length, 19)
  const absent = await service.results(d, school, testId, RESULTS)
  assert.deepEqual([absent.me, absent.review.length, absent.ranking.length], [null, 0, 3], 'a classmate who missed it still sees the results')

  // History: kept later, and after moving to another class; a missed test is listed as missed.
  const later = ist('2027-02-10T10:00')
  const mine = (await service.overview(a, school, later)).history[0]
  assert.deepEqual([mine.taken, mine.score, mine.rank, mine.participants, mine.total], [true, 19, 2, 3, 30])
  assert.equal((await service.overview(d, school, later)).history[0].taken, false)
  await pool.query(`UPDATE students SET grade = '8' WHERE id = $1`, [a])
  assert.equal((await service.overview(a, school, later)).history.length, 1)
  assert.equal((await service.results(a, school, testId, later)).me!.rank, 2)

  // Another school's student gets nothing.
  const other = await seedClass({ students: 1 })
  await assert.rejects(service.results(other.students[0], other.school, testId, RESULTS), /not found/i)
  await assert.rejects(service.startAttempt(other.students[0], other.school, testId, OPEN), /not found/i)
  assert.equal(cls.id > 0, true)
})

test('answers and Finish arriving together never leave a score that disagrees with the answers', opts, async () => {
  const { students, school } = await seedClass({ daily: 24, bank: 30, students: 6 })
  const testId = (await service.overview(students[0], school, OPEN)).testId!
  const qs = await questionsOf(testId)
  await Promise.all(students.map(async s => {
    await service.startAttempt(s, school, testId, OPEN)
    await Promise.allSettled([...qs.slice(0, 20).map(q => service.saveAnswer(s, school, testId, q.id, q.correct_index, OPEN)), service.submitAttempt(s, school, testId, OPEN)])
  }))
  const { rows } = await pool.query<{ correct_count: number; saved: number }>(`
    SELECT a.correct_count, (SELECT COUNT(*)::int FROM class_weekly_test_answers x WHERE x.attempt_id = a.id) AS saved
    FROM class_weekly_test_attempts a WHERE a.test_id = $1 AND a.status = 'submitted'`, [testId])
  assert.equal(rows.length, 6)
  for (const r of rows) assert.equal(r.correct_count, r.saved)
})

test('reminders at every time slot, once each, only to students who have not finished', opts, async () => {
  const { students: [a, b, c], school } = await seedClass({ daily: 24, bank: 30 })
  const run = async (t: string) => {
    const { rows: [{ max }] } = await pool.query<{ max: number }>('SELECT COALESCE(MAX(id), 0) AS max FROM notifications WHERE school_id = $1', [school])
    await service.runWeeklyTestCron(ist(`2026-12-${t}`))
    await service.runWeeklyTestCron(ist(`2026-12-${t}`)) // a repeated run sends nothing more
    const { rows } = await pool.query<{ title: string; student: number }>('SELECT title, recipient_student_id AS student FROM notifications WHERE school_id = $1 AND id > $2', [school, max])
    return [rows[0]?.title ?? null, rows.length, rows.some(r => r.student === a)]
  }
  assert.deepEqual(await run('20T07:01'), ['📝 Weekly test is open', 4, true])
  const testId = (await service.overview(a, school, OPEN)).testId!
  await answer(a, school, testId, 5)
  await service.submitAttempt(a, school, testId, OPEN)
  await answer(b, school, testId, 5) // started, not finished: still reminded
  for (const t of ['20T16:01', '20T20:01', '21T07:01', '21T16:01', '21T20:01']) assert.deepEqual(await run(t), ['⏰ Weekly test reminder', 3, false], t)
  assert.deepEqual(await run('22T07:01'), ['⏰ Last day for the weekly test', 3, false])
  await answer(c, school, testId, 5)
  await service.submitAttempt(c, school, testId, OPEN)
  assert.deepEqual(await run('22T16:01'), ['⏰ Last day for the weekly test', 2, false])
  assert.deepEqual(await run('22T20:01'), ['⏰ Weekly test closes at 9 PM tonight', 2, false])
  assert.deepEqual(await run('22T21:05'), [null, 0, false])
  assert.deepEqual(await run('23T07:01'), ['🏆 Weekly test ranks are out', 4, true])
})

test('the job prepares, opens and announces, each notice once', opts, async () => {
  const { students, school } = await seedClass({ daily: 24, bank: 30 })
  const notices = async () => (await pool.query<{ type: string; n: number }>(`SELECT type, COUNT(*)::int AS n FROM notifications WHERE school_id = $1 GROUP BY type ORDER BY type`, [school])).rows.map(r => [r.type, r.n])
  await service.runWeeklyTestCron(ist('2026-12-20T06:05'))
  assert.equal((await pool.query(`SELECT 1 FROM class_weekly_tests WHERE school_id = $1`, [school])).rowCount, 1)
  assert.deepEqual(await notices(), [])
  await service.runWeeklyTestCron(ist('2026-12-20T07:05'))
  await service.runWeeklyTestCron(ist('2026-12-20T07:05'))
  assert.deepEqual(await notices(), [['weekly_test_ready', 4]])
  const testId = (await service.overview(students[0], school, OPEN)).testId!
  await answer(students[0], school, testId, 5)
  await service.runWeeklyTestCron(ist('2026-12-22T21:05'))
  assert.deepEqual((await pool.query('SELECT status, auto_submitted, correct_count FROM class_weekly_test_attempts WHERE test_id = $1', [testId])).rows, [{ status: 'submitted', auto_submitted: true, correct_count: 5 }])
  await service.runWeeklyTestCron(ist('2026-12-23T07:05'))
  await service.runWeeklyTestCron(ist('2026-12-23T07:05'))
  assert.deepEqual(await notices(), [['weekly_test_ready', 4], ['weekly_test_results', 4]])
})

test('parents: open, one reminder near the deadline, completed or missed, then their own child\'s result', opts, async () => {
  const { students: [a, b, c], school } = await seedClass({ daily: 24, bank: 30, students: 3 })
  const parents = await import('./parents')
  // Parent 1 has children a and b; parent 2 has c. A parent record of another school linked to a must hear nothing.
  const [p1, p2] = [await id('INSERT INTO parents (school_id, name) VALUES ($1, $2)', [school, 'P One']), await id('INSERT INTO parents (school_id, name) VALUES ($1, $2)', [school, 'P Two'])]
  const elsewhere = await id(`INSERT INTO schools (name) VALUES ($1)`, ['Elsewhere'])
  const p3 = await id('INSERT INTO parents (school_id, name) VALUES ($1, $2)', [elsewhere, 'P Three'])
  for (const [s, p] of [[a, p1], [b, p1], [c, p2], [a, p3]]) await pool.query('INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)', [s, p])
  await pool.query(`UPDATE students SET name = CASE id WHEN $1 THEN 'Asha K' WHEN $2 THEN 'Bina K' ELSE 'Chitra R' END WHERE school_id = $3`, [a, b, school])
  const run = async (t: string) => {
    const { rows: [{ max }] } = await pool.query<{ max: number }>('SELECT COALESCE(MAX(id), 0) AS max FROM notifications')
    await service.runWeeklyTestCron(ist(`2026-12-${t}`))
    await service.runWeeklyTestCron(ist(`2026-12-${t}`))
    const { rows } = await pool.query<{ p: number; title: string; message: string; child: number }>(`
      SELECT recipient_parent_id AS p, title, message, (data->>'student_id')::int AS child FROM notifications WHERE id > $1 AND recipient_parent_id = ANY($2::int[]) ORDER BY child`, [max, [p1, p2, p3]])
    return rows
  }
  assert.deepEqual((await run('20T07:01')).map(r => [r.p, r.child, r.message]), [
    [p1, a, 'Asha’s weekly test is open. It closes on Tuesday at 9 PM.'], [p1, b, 'Bina’s weekly test is open. It closes on Tuesday at 9 PM.'], [p2, c, 'Chitra’s weekly test is open. It closes on Tuesday at 9 PM.'],
  ])
  assert.equal((await parents.parentView(a, school, OPEN)).status, 'not_started')
  const testId = (await service.overview(a, school, OPEN)).testId!
  await answer(a, school, testId, 20, 10)
  assert.equal((await parents.parentView(a, school, OPEN)).status, 'in_progress')
  await service.submitAttempt(a, school, testId, OPEN)
  const early = await parents.parentView(a, school, OPEN) // the score as soon as the child finishes, without a rank
  assert.deepEqual([early.status, early.resultsOut, early.tests[0].score, early.tests[0].rank, early.tests[0].subjects.reduce((n, s) => n + s.correct, 0)], ['completed', false, 20, null, 20])
  await answer(b, school, testId, 25)
  await service.submitAttempt(b, school, testId, OPEN)

  for (const t of ['20T16:01', '20T20:01', '21T07:01', '21T16:01', '21T20:01', '22T07:01', '22T16:01']) assert.deepEqual(await run(t), [], t)
  assert.deepEqual((await run('22T20:01')).map(r => [r.p, r.message]), [[p2, 'Chitra hasn’t finished this week’s test yet. It closes at 9 PM tonight.']])
  assert.deepEqual((await run('22T21:05')).map(r => [r.child, r.title]), [[a, '✅ Weekly test completed'], [b, '✅ Weekly test completed'], [c, '⏳ Weekly test missed']])

  // Until Wednesday parents get no rank either.
  const waiting = await parents.parentView(a, school, BEFORE_RESULTS)
  assert.deepEqual([waiting.status, waiting.resultsOut, waiting.tests[0].score, waiting.tests[0].rank, waiting.tests[0].participants], ['completed', false, 20, null, null])

  const results = await run('23T07:01')
  assert.deepEqual(results.map(r => [r.p, r.child]), [[p1, a], [p1, b]], 'a missed test has no result to send')
  assert.match(results[0].message, /^Asha scored 20 out of 30 · class rank 2 of 2( · strongest: \w+)?( · needs practice: \w+)?\.$/)
  assert.match(results[1].message, /^Bina scored 25 out of 30 · class rank 1 of 2/)

  const view = await parents.parentView(a, school, RESULTS)
  assert.deepEqual([view.status, view.resultsOut, view.tests[0].score, view.tests[0].rank, view.tests[0].participants], ['completed', true, 20, 2, 2])
  assert.deepEqual([view.tests[0].subjects.reduce((n, s) => n + s.correct, 0), view.tests[0].subjects.reduce((n, s) => n + s.total, 0)], [20, 30])
  assert.doesNotMatch(JSON.stringify(view), /Bina|Chitra/, 'no classmates')
  const missed = await parents.parentView(c, school, RESULTS)
  assert.deepEqual([missed.status, missed.tests[0].taken, missed.tests[0].score, missed.tests[0].subjects], ['missed', false, null, []])
})

test('a job that starts early and then runs again still sends each notice once', opts, async () => {
  const { school } = await seedClass({ daily: 24, bank: 30 })
  const count = async () => (await pool.query('SELECT 1 FROM notifications WHERE school_id = $1', [school])).rowCount
  const sent: (number | null)[] = []
  for (const t of ['20T06:31', '20T07:31', '20T15:31', '20T16:29', '20T19:31', '21T06:31', '21T07:29', '23T06:31', '23T07:31', '23T08:29']) {
    const before = await count()
    await service.runWeeklyTestCron(ist(`2026-12-${t}`))
    sent.push((await count())! - before!)
  }
  assert.deepEqual(sent, [0, 4, 4, 0, 4, 4, 0, 0, 4, 0])
})

test('a test made before the change moves its ranking from Thursday to Wednesday, once, and no other time changes', opts, async () => {
  const { ensureWeeklyTestSchema } = await import('./schema')
  const { cls, school } = await seedClass({ daily: 24, bank: 30 })
  const add = (sunday: string, notified: boolean) => id(`INSERT INTO class_weekly_tests (school_id, class_id, week_start, opens_at, closes_at, results_at, results_notified_at)
    VALUES ($1, $2, $3::date, $4::timestamptz, $4::timestamptz + INTERVAL '62 hours', $4::timestamptz + INTERVAL '4 days', CASE WHEN $5::boolean THEN NOW() END)`, [school, cls.id, sunday, ist(`${sunday}T07:00`), notified])
  const [old, pending] = [await add('2026-12-13', true), await add('2026-12-20', false)]
  await ensureWeeklyTestSchema(pool)
  await ensureWeeklyTestSchema(pool)
  const times = async (t: number) => (await pool.query<{ closes_at: Date; results_at: Date }>('SELECT closes_at, results_at FROM class_weekly_tests WHERE id = $1', [t])).rows[0]
  assert.deepEqual(await times(pending), { closes_at: CLOSED, results_at: RESULTS })
  assert.deepEqual((await times(old)).results_at, ist('2026-12-17T07:00'))
})

test('the daily quiz follows the student\'s level but keeps out of the pending weekly test', opts, async () => {
  const dailyQuiz = await import('../dailyQuiz')
  const { cls, students, school, topics } = await seedClass({ students: 8 })
  const { id: topic, subject, subjectId } = topics[0]
  const add = (name: string, difficulty: string) => id(`
    INSERT INTO quiz_questions (school_topic_id, language, stem, options, correct_index, explanation, difficulty, source, fingerprint)
    VALUES ($1, 'english', $2, '["a","b","c","d"]', 0, 'x', $3, 'ai', $4)`, [topic, `${name} of ${cls.id}`, difficulty, `${name}-${cls.id}`])
  const inTest = await add('Hard, in the weekly test', 'hard')
  const hard = await add('Hard', 'hard'), easy = await add('Easy', 'easy')
  const testId = await id(`INSERT INTO class_weekly_tests (school_id, class_id, week_start, opens_at, closes_at, results_at)
    VALUES ($1, $2, CURRENT_DATE, NOW() + INTERVAL '1 day', NOW() + INTERVAL '3 days', NOW() + INTERVAL '5 days')`, [school, cls.id])
  await pool.query(`INSERT INTO class_weekly_test_questions (test_id, position, source, question_id, subject_name, stem, options, correct_index, fingerprint)
    VALUES ($1, 1, 'bank', $2, $3, 'x', '["a","b","c","d"]', 0, 'x')`, [testId, inTest, subject])
  const quiz = await id(`INSERT INTO daily_quizzes (school_id, class_id, quiz_date, opens_at, closes_at)
    VALUES ($1, $2, (NOW() AT TIME ZONE 'Asia/Kolkata')::date, NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`, [school, cls.id])
  await pool.query(`INSERT INTO daily_quiz_items (quiz_id, position, school_subject_id, subject_name, source, topic_ids) VALUES ($1, 1, $2, $3, 'covered', $4)`, [quiz, subjectId, subject, [topic]])
  // Half the class at Challenge, half at Easy: eight draws, so a random pick could not pass by luck.
  for (const [i, student] of students.entries()) {
    const level = i % 2 ? 1 : 3
    await pool.query(`INSERT INTO student_subject_levels (student_id, school_subject_id, level) VALUES ($1, $2, $3)`, [student, subjectId, level])
    await dailyQuiz.startAttempt(student, school, quiz)
    const { rows } = await pool.query<{ question_id: number }>(`SELECT a.question_id FROM daily_quiz_answers a JOIN daily_quiz_attempts t ON t.id = a.attempt_id WHERE t.student_id = $1`, [student])
    assert.deepEqual(rows.map(r => r.question_id), [level === 3 ? hard : easy])
  }
})
