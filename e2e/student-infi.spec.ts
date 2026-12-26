// Infi the owl, the celebrations and the playful pages of the student website (#642).
//
// It seeds its own school and student straight into the database, so it only runs against a throwaway LOCAL database
// (see student-games.spec.ts for the command). The quiz and birthday replies are stubbed: what is under test is how
// the screens react to a win, not the scoring.
import { test, expect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')

const RUN = `${Date.now()}`.slice(-7)
const PASSWORD = 'E2e-Test-Pass-123'
const ROLL = `e2e-infi-${RUN}`
let pool: Pool

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  const hash = await bcrypt.hash(PASSWORD, 10)
  const school = (await pool.query<{ id: number }>(`INSERT INTO schools (name, city) VALUES ($1, 'Hyderabad') RETURNING id`, [`E2E Infi School ${RUN}`])).rows[0].id
  await pool.query(`INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, 'premium')`, [school])
  for (const key of ['student-portal', 'daily-quiz', 'syllabus', 'attendance', 'library', 'student-games', 'daily-newspaper', 'calendar']) {
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1, $2, TRUE)`, [school, key])
  }
  await pool.query(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '6', 'A')`, [school])
  await pool.query(
    `INSERT INTO students (school_id, name, grade, section, roll_number, school_roll_number, password_hash, password_changed, date_of_birth, status)
     VALUES ($1, 'Infi Test', '6', 'A', $2, 7, $3, TRUE, '2014-05-01', 'active')`, [school, ROLL, hash])
})
test.afterAll(async () => { await pool?.end() })

async function openPortal(page: Page, tab: string) {
  const res = await page.request.post('/api/student/auth/login', { data: { rollNumber: ROLL, password: PASSWORD } })
  expect(res.status(), await res.text()).toBe(200)
  await page.goto(`/student?tab=${tab}`)
}

const confetti = (page: Page) => page.locator('body > canvas')

/** A two-question quiz that comes back with this many right. */
async function takeQuiz(page: Page, correct: number) {
  const date = new Date().toISOString().slice(0, 10)
  const closesAt = new Date(Date.now() + 3_600_000).toISOString()
  const question = (n: number) => ({ itemId: n, position: n, subject: 'Science', topic: null, stem: `Question ${n}`, options: ['One', 'Two', 'Three', 'Four'], language: 'english', chosenIndex: null })
  const attempt = { attemptId: 1, quizId: 1, date, status: 'in_progress', isLate: false, closesAt, answersVisible: false, correct: null, total: 2, questions: [question(1), question(2)] }
  await page.route('**/api/student/quiz/today', r => r.fulfill({ json: {
    studentName: 'Infi Test', today: date, status: 'ready', opensAt: null, closesAt, late: [], recent: [],
    quiz: { quizId: 1, date, opensAt: date, closesAt, phase: 'open', subjects: ['Science'], attempt: null, canStartLate: false },
  } }))
  await page.route('**/api/student/quiz/attempts', r => r.fulfill({ json: attempt }))
  await page.route('**/api/student/quiz/attempts/1/answers', r => r.fulfill({ json: { ok: true } }))
  await page.route('**/api/student/quiz/attempts/1/submit', r => r.fulfill({ json: { completed: true } }))
  await page.route('**/api/student/quiz/attempts/1', r => r.fulfill({ json: { ...attempt, status: 'submitted', answersVisible: true, correct } }))

  await openPortal(page, 'daily-quiz')
  await page.getByTestId('daily-quiz-start').click()
  await page.getByTestId('daily-quiz-option-0').click()
  await expect(page.getByTestId('daily-quiz-stem')).toHaveText('Question 2')
  await page.getByTestId('daily-quiz-option-0').click()
  await page.getByTestId('daily-quiz-finish').click()
  return page.getByTestId('daily-quiz-completed').getByTestId('infi')
}

test('Infi waves on the sign-in page and hides both eyes while a password is typed', async ({ page }) => {
  await page.goto('/student/login')
  const infi = page.locator('.auth-form-frame').getByTestId('infi')
  await expect(infi).toHaveAttribute('data-mood', 'wave')
  await page.getByTestId('auth-password-input').focus()
  await expect(infi).toHaveAttribute('data-mood', 'shy')
  await page.getByTestId('auth-password-input').blur()
  await expect(infi).toHaveAttribute('data-mood', 'wave')
})

test('other sign-in pages have no Infi', async ({ page }) => {
  for (const url of ['/teacher/login', '/parent/login']) {
    await page.goto(url)
    await expect(page.locator('.auth-form-frame')).toBeVisible()
    await expect(page.getByTestId('infi')).toHaveCount(0)
  }
})

test('Infi greets on the home page and says something new on a tap', async ({ page }) => {
  await openPortal(page, 'dashboard')
  await expect(page.getByTestId('student-infi-says')).toContainText('Ready to make today count?')
  await page.getByTestId('student-infi').click()
  await expect(page.getByTestId('student-infi-says')).toContainText('I’m Infi')
})

test('a birthday wish is celebrated', async ({ page }) => {
  await page.route('**/api/student/class-circle', r => r.fulfill({ json: { posts: [{ id: 9, personId: 5, personName: 'Diya Reddy', isOwnPost: false, wishes: [], wishedByMe: false }] } }))
  await page.route('**/api/student/class-circle/wish', r => r.fulfill({ json: { ok: true } }))
  await openPortal(page, 'class-circle')
  await page.getByTestId('birthday-card-9').click()
  await page.getByTestId('wish-btn-9').click()
  await expect(page.getByTestId('infi-celebration')).toContainText('Your wish is on its way!')
  await expect(confetti(page)).toHaveCount(1)
  await expect(page.getByTestId('infi-celebration')).toHaveCount(0)
})

test('half right or more: Infi cheers with confetti', async ({ page }) => {
  await expect(await takeQuiz(page, 1)).toHaveAttribute('data-mood', 'cheer')
  await expect(confetti(page)).toHaveCount(1)
})

test('below half: Infi smiles, without confetti', async ({ page }) => {
  await expect(await takeQuiz(page, 0)).toHaveAttribute('data-mood', 'happy')
  await expect(confetti(page)).toHaveCount(0)
})

test('reduced motion: Infi stands still and there is no confetti', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const infi = await takeQuiz(page, 2)
  await expect(infi).toHaveAttribute('data-mood', 'cheer')
  expect(await infi.locator('.infi-body').evaluate(el => getComputedStyle(el).animationName)).toBe('none')
  await expect(confetti(page)).toHaveCount(0)
})

const badge = (type: string, label: string, emoji: string) => ({ type, label, emoji, desc: label })
async function stubProgress(page: Page, streak: number, badges: ReturnType<typeof badge>[]) {
  const top = [[1, 'Diya Reddy', 60, false], [1, 'Infi Test', 60, true], [3, 'Aarav Kumar', 45, false], [4, 'Myra Das', 20, false]]
    .map(([rank, name, points, isMe]) => ({ rank, name, points, isMe }))
  await page.route('**/api/student/quiz/progress', r => r.fulfill({ json: {
    studentName: 'Infi Test', totalPoints: 100, weekPoints: 60, streak, badges, week: null, improved: null, classGoal: null,
    leaderboard: { me: { rank: 1, points: 60 }, classSize: 20, top },
  } }))
}

test('the first hello of the day plays once, under a sky that matches the time', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 28, 22, 0))
  await openPortal(page, 'dashboard')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Good evening')
  await expect(page.getByTestId('student-daily-hello')).toBeVisible()
  await expect(page.getByTestId('student-sky')).toHaveAttribute('data-time', 'night')
  await page.reload()
  await expect(page.getByTestId('student-infi')).toBeVisible()
  await expect(page.getByTestId('student-daily-hello')).toHaveCount(0)
})

test('Infi reacts to progress in a quiz without hinting at the answer', async ({ page }) => {
  await takeQuiz(page, 2)
  // How points are earned shows with the result, and again under the answers.
  const note = page.getByTestId('quiz-earn-points')
  await expect(note).toContainText('Finish the quiz on time+5')
  await expect(note).toContainText('Each right answer+2, up to 10')
  await page.getByTestId('daily-quiz-see-answers').click()
  await expect(note).toBeVisible()
  await expect(page.getByTestId('quiz-review-buddy')).toContainText('Every single one right')
  await page.getByTestId('daily-quiz-review-back').click()
  await page.getByTestId('daily-quiz-start').click()
  await expect(page.getByTestId('quiz-buddy')).toContainText('You’ve got this!')
  await page.getByTestId('daily-quiz-option-1').click()
  await expect(page.getByTestId('quiz-buddy')).toContainText('Just one more to go!')
})

test('the streak flame, sticker album and podium show the real numbers', async ({ page }) => {
  await stubProgress(page, 6, [badge('quiz_starter', 'Quiz Starter', '🧠'), badge('quiz_streak_5', '5-Day Streak', '🔥')])
  await openPortal(page, 'daily-quiz')
  await expect(page.getByTestId('streak-flame')).toHaveAttribute('data-level', '2')
  await expect(page.getByTestId('streak-flame')).toContainText('14 more to reach 20 days')
  await expect(page.getByTestId('quiz-badge-quiz_streak_5')).toBeVisible()
  await expect(page.locator('[data-testid^="quiz-badge-locked-"]')).toHaveCount(4)
  await expect(page.getByTestId('podium-1')).toContainText('Infi Test (you)')
  await expect(page.getByTestId('podium-1')).toContainText('Diya Reddy') // a shared rank shares the step
  await expect(page.getByTestId('podium-3')).toContainText('Aarav Kumar')
  await expect(page.getByTestId('podium')).not.toContainText('Myra Das')
  await expect(page.getByTestId('infi-celebration')).toHaveCount(0) // the first visit only remembers the stickers

  await stubProgress(page, 0, [badge('quiz_starter', 'Quiz Starter', '🧠'), badge('quiz_streak_5', '5-Day Streak', '🔥'), badge('sharp_shooter', 'Sharp Shooter', '🎯')])
  await page.reload()
  await expect(page.getByTestId('infi-celebration')).toContainText('New sticker: Sharp Shooter!')
  await expect(page.getByTestId('streak-flame')).toHaveAttribute('data-level', 'out')
})

test('the syllabus map puts Infi at the chapter being taught, and a stop jumps to its chapter', async ({ page }) => {
  const chapter = (n: number, covered: number) => ({
    chapter_name: `Chapter ${n}`, chapter_order: n, total: 6, covered,
    topics: Array.from({ length: 6 }, (_, i) => ({ id: n * 10 + i, subject: 'Science', chapter_name: `Chapter ${n}`, chapter_order: n, topic_name: `Topic ${n}.${i}`, topic_order: i, status: i < covered ? 'covered' : 'pending', covered_date: null, covered_by_name: null })),
  })
  await page.route('**/api/syllabus?*', r => r.fulfill({ json: { subjects: [{ subject: 'Science', total: 30, covered: 8, completion_pct: 27, chapters: [chapter(1, 6), chapter(2, 2), chapter(3, 0), chapter(4, 0), chapter(5, 0)] }] } }))
  await openPortal(page, 'syllabus')
  await expect(page.getByTestId('syllabus-map')).toHaveAttribute('data-infi-at', '1')
  await expect(page.getByTestId('syllabus-stop-0')).toHaveAttribute('data-state', 'done')
  await expect(page.getByTestId('topic-locked-55')).not.toBeInViewport()
  await page.getByTestId('syllabus-stop-4').click()
  await expect(page.locator('[data-stop="4"]')).toBeInViewport()
  await expect(page.getByTestId('topic-study-10')).toBeAttached() // the chapter list is still there
})

test('attendance: a star on each full day and a medal for a perfect week', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00+05:30'))
  const days = Array.from({ length: 31 }, (_, i) => {
    const date = `2026-12-${String(i + 1).padStart(2, '0')}`
    const sunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0
    return { date, status: i + 1 > 14 ? 'future' : sunday ? 'weekly_off' : i + 1 === 3 ? 'absent' : 'present', title: null, morning: 'present', afternoon: 'present' }
  })
  const summary = { present: 22, late: 0, absent: 2, marked: 24, attended: 22, pct: 92, band: 'good' }
  await page.route('**/api/student/attendance?*', r => r.fulfill({ json: {
    student: { id: 1, name: 'Infi Test', grade: '6', section: 'A' }, today: '2026-12-15', month: { month: '2026-12', days, summary, daysMarked: 12, absentDays: 1, halfDays: 0 },
    yearToDate: { from: '2026-06-01', summary }, trend: [], upcomingHolidays: [],
  } }))
  await openPortal(page, 'attendance')
  await expect(page.locator('.sb-day-stamp')).toHaveCount(11)
  await expect(page.getByTestId('att-perfect-weeks')).toHaveAttribute('data-count', '1') // 7 to 12 December
})

test('games: today’s Daily stamps, and a surprise game', async ({ page }) => {
  await openPortal(page, 'games')
  await expect(page.getByTestId('games-dailies')).toHaveAttribute('data-done', '0')
  await page.getByTestId('games-surprise').click()
  await expect(page).toHaveURL(/\/student\/games\/[a-z-]+$/)
})

test('announcements are notes on a pinboard that can be searched and filtered', async ({ page }) => {
  const notice = (id: number, title: string, seen: boolean) => ({ id, title, content: 'Body', announcement_type: 'general', priority: 'normal', seen, acked: false, requires_ack: false, pinned: false, created_at: '2026-12-01T00:00:00Z', published_at: null, expires_at: null, template_key: null, card_data: null, created_by_name: 'Office' })
  await page.route('**/api/announcements?*', r => r.fulfill({ json: r.request().url().includes('scope=past') ? [] : [notice(1, 'Sports day', true), notice(2, 'Book fair', false)] }))
  await page.route('**/api/announcements/*/read*', r => r.fulfill({ json: { ok: true } }))
  await openPortal(page, 'announcements')
  const popup = page.getByTestId('announcement-popup')
  await popup.waitFor({ timeout: 5000 }).then(() => popup.getByRole('button').last().click()).catch(() => {})
  const board = page.getByTestId('announcements-tab')
  await expect(board.getByTestId('notices-infi')).toBeVisible()
  await expect(board.locator('.sb-pin-note')).toHaveCount(2)
  await board.getByTestId('notices-search').fill('sports')
  await expect(board.locator('.sb-pin-note')).toHaveCount(1)
  await board.getByTestId('notice-row-1').click()
  await expect(page.getByTestId('notice-body')).toHaveText('Body')
})

test('the library keeps a bookmark at the last book opened', async ({ page, context }) => {
  await context.route('**/science.pdf', r => r.fulfill({ body: 'book' }))
  await page.route('**/api/school/library?*', r => r.fulfill({ json: [{ subject_id: 1, board: 'CBSE', grade: '6', subject_name: 'Science', category: 'core', material_id: 7, material_type: 'textbook', title: 'Science Book', file_url: '/science.pdf', created_at: '2026-06-01' }] }))
  await openPortal(page, 'library')
  await expect(page.getByTestId('library-infi')).toContainText('Which book')
  await page.getByTestId('library-material-link').click()
  await page.reload()
  await expect(page.getByTestId('library-bookmark')).toHaveText('Science Book')
})

test('marks: countdown to the next exam, and a newly released pass is celebrated once', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0))
  await page.route('**/api/exams/calendar?*', r => r.fulfill({ json: [{ id: 1, exam_name: 'Unit Test 3', exam_type: 'unit_test', exam_date: '2026-12-12', start_time: null, end_time: null, duration_minutes: null, room: null, status: 'scheduled', grade: '6', section: 'A', subjects: ['Science'], total_subjects: 1, submitted_subjects: 0, class_id: 1 }] }))
  const exam = (id: number, percentage: number) => ({ exam_id: id, exam_name: `Exam ${id}`, exam_type: 'unit_test', exam_date: '2026-11-01', passing_pct: 35, released_at: '2026-11-05', subjects: [], total_obtained: percentage, total_max: 100, percentage, pass: true, parent_acknowledged: false, parent_ack_name: null, parent_ack_at: null })
  let released = [exam(1, 60)]
  await page.route('**/api/students/*/exams?*', r => r.fulfill({ json: released }))
  await openPortal(page, 'my-marks')
  await expect(page.getByTestId('next-exam')).toHaveAttribute('data-days', '2')
  await page.getByTestId('student-exam-tab-results').click()
  await expect(page.getByTestId('exam-card-1')).toBeVisible()
  await expect(page.getByTestId('infi-celebration')).toHaveCount(0) // the first visit only remembers

  released = [exam(2, 72.5), exam(1, 60)]
  await page.reload()
  await page.getByTestId('student-exam-tab-results').click()
  await expect(page.getByTestId('infi-celebration')).toContainText('You passed Exam 2!')
  await expect(page.getByTestId('marks-climbed')).toContainText('12.5% higher than Exam 1')
  await expect(page.getByTestId('marks-shelf').getByRole('listitem')).toHaveCount(2)
})

// ── Festivals and Infi's wardrobe (step 5) ──
/** The portal on a chosen day, with the school calendar saying this. */
async function onDay(page: Page, date: string, events: { title: string; event_date: string; end_date: string | null; event_type: string }[]) {
  await page.clock.setFixedTime(new Date(`${date}T10:00:00+05:30`))
  await page.route('**/api/school-calendar?*', r => r.fulfill({ json: { events, weeklyOff: [0], today: date, canEdit: false } }))
  await openPortal(page, 'dashboard')
  await expect(page.getByTestId('student-dashboard-hero')).toBeVisible()
}

test('a festival in the school calendar decorates the home page, and only for that day', async ({ page }) => {
  await onDay(page, '2026-11-08', [{ title: 'Diwali', event_date: '2026-11-08', end_date: null, event_type: 'holiday' }])
  await expect(page.getByTestId('festival-card')).toContainText('Happy Diwali!')
  await expect(page.getByTestId('student-sky').getByTestId('garland-lamps')).toBeAttached()
  await page.getByTestId('festival-celebrate').click()
  await expect(page.getByTestId('infi-celebration')).toContainText('Happy Diwali!')
})

test('an ordinary holiday looks like every other day', async ({ page }) => {
  await onDay(page, '2026-11-10', [{ title: 'Holiday', event_date: '2026-11-10', end_date: null, event_type: 'holiday' }])
  await expect(page.getByTestId('student-quest-syllabus')).toBeVisible()
  await expect(page.getByTestId('festival-card')).toHaveCount(0)
})

test('Infi wears an outfit from a badge that is won, everywhere, and still does after a reload', async ({ page }) => {
  const badges = [{ type: 'quiz_streak_5', label: '5-Day Streak', emoji: '🔥', desc: 'Daily quiz 5 school days in a row' }]
  await page.route('**/api/student/quiz/progress', r => r.fulfill({ json: { studentName: 'Infi Test', totalPoints: 0, weekPoints: 0, streak: 6, badges, week: null, leaderboard: null, improved: null, classGoal: null } }))
  await openPortal(page, 'daily-quiz')
  const wardrobe = page.getByTestId('infi-wardrobe')
  await expect(wardrobe).toContainText('1 of 6 outfits')
  await expect(wardrobe.getByTestId('outfit-locked-crown')).toContainText('Win 60-Day Streak')
  await expect(wardrobe.getByTestId('outfit-crown')).toHaveCount(0)
  await expect(wardrobe.getByTestId('outfit-none')).toHaveAttribute('aria-pressed', 'true')
  await wardrobe.getByTestId('outfit-cape').click()
  await expect(wardrobe.getByTestId('outfit-cape')).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/student?tab=dashboard')
  await expect(page.getByTestId('student-infi').getByTestId('infi')).toHaveAttribute('data-outfit', 'cape')
  await page.goto('/student?tab=daily-quiz')
  await wardrobe.getByTestId('outfit-none').click()
  await page.goto('/student?tab=dashboard')
  await expect(page.getByTestId('student-infi').getByTestId('infi')).not.toHaveAttribute('data-outfit')
})
