import { test, expect } from '@playwright/test'
import pool from '../lib/db'
import { todayIST } from '../lib/istDate'
import { createAdminSchool, type AdminSchool } from './fixtures/admin-school'

// #508 — a closed fee day is locked until an admin reopens it with a reason, and every close is kept.

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

test.describe.serial('Day close locks the day (#508)', () => {
  const today = todayIST()
  const yesterday = addDays(today, -1)
  const YEAR = '3090-91'
  let school: AdminSchool
  let student = 0
  let bill = 0
  let first = 0

  const pay = (amount: number, paid_date: string = today) => school.admin.post('/api/fees/payments', { data: {
    school_id: school.schoolId, student_id: student, ledger_id: bill, amount, payment_mode: 'cash', collected_by_name: 'Counter', paid_date,
  } })
  const close = (date: string, actual_cash: unknown) => school.admin.post('/api/fees/day-close', { data: { school_id: school.schoolId, date, actual_cash } })
  const reopen = (date: string, reason?: string) => school.admin.post('/api/fees/day-close', { data: { school_id: school.schoolId, date, action: 'reopen', reason } })
  const correct = (payment_id: number, extra: object) => school.admin.post('/api/fees/payments/cancel', { data: { payment_id, reason: 'entered wrongly', ...extra } })
  const view = async (date: string) => await (await school.admin.get(`/api/fees/day-close?school_id=${school.schoolId}&date=${date}`)).json() as {
    already_closed: boolean; close_record: { total_cash: string; actual_cash: string; is_reopened: boolean } | null
    history: Array<{ action: string; done_by: string; reason: string | null; record: { actual_cash: number } }>
  }
  const paid = async () => (await pool.query<{ p: number }>('SELECT amount_paid::float8 AS p FROM student_fee_ledger WHERE id = $1', [bill])).rows[0].p
  const refused = async (res: Awaited<ReturnType<typeof pay>>) => {
    const body = await res.json() as { code?: string; error?: string }
    expect([res.status(), body.code], body.error).toEqual([409, 'DAY_CLOSED'])
  }

  test.beforeAll(async () => {
    school = await createAdminSchool('dayclose')
    await pool.query(`INSERT INTO school_feature_overrides (school_id, feature_key, enabled) VALUES ($1,'online-payments',TRUE)
                      ON CONFLICT (school_id, feature_key) DO UPDATE SET enabled = TRUE`, [school.schoolId])
    await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,$2,'3090-04-01','3091-03-31',TRUE)`, [school.schoolId, YEAR])
    const category = (await pool.query<{ id: number }>(`INSERT INTO fee_categories (school_id, name, frequency) VALUES ($1,'Annual','annual') RETURNING id`, [school.schoolId])).rows[0].id
    student = await school.addStudent('Day Close Child')
    bill = (await pool.query<{ id: number }>(
      `INSERT INTO student_fee_ledger (school_id, student_id, fee_category_id, academic_year, period_label, amount_due, due_date, status)
       VALUES ($1,$2,$3,$4,$4,10000,'3091-03-31','pending') RETURNING id`, [school.schoolId, student, category, YEAR])).rows[0].id
    const res = await pay(1000)
    expect(res.status(), await res.text()).toBe(201)
    first = (await res.json()).id
  })
  test.afterAll(async () => { await school?.cleanup() })

  test('a future date and negative or unreadable cash are refused', async () => {
    expect((await close(addDays(today, 1), 0)).status()).toBe(400)
    expect((await close('2026-02-31', 0)).status()).toBe(400)
    expect((await close(today, -1)).status()).toBe(400)
    expect((await close(today, '12abc')).status()).toBe(400)
  })

  test('after closing, nothing dated that day changes', async () => {
    // Reported by a parent before the close, waiting for approval.
    const waiting = (await pool.query<{ id: number }>(
      `INSERT INTO fee_payments (school_id, student_id, ledger_id, amount, payment_mode, payment_status, receipt_number, paid_date)
       VALUES ($1,$2,$3,200,'online','pending_verification',$4,$5) RETURNING id`, [school.schoolId, student, bill, `DC-${school.suffix}`, today])).rows[0].id
    const res = await close(today, 1000)
    expect(res.status(), await res.text()).toBe(200)

    await refused(await pay(500))
    await refused(await correct(first, { action: 'cancel' }))
    await refused(await correct(first, { action: 'correct', new_amount: 900 }))
    await refused(await school.admin.post('/api/fees/payments/verify', { data: { payment_id: waiting, action: 'approve' } }))
    expect(await paid()).toBe(1000)

    // Rejecting moves no money, so it stays possible.
    const rejected = await school.admin.post('/api/fees/payments/verify', { data: { payment_id: waiting, action: 'reject', rejection_reason: 'not received' } })
    expect(rejected.status(), await rejected.text()).toBe(200)
  })

  test('closing again does not overwrite the saved record', async () => {
    await refused(await close(today, 1))
    expect(Number((await view(today)).close_record!.actual_cash)).toBe(1000)
  })

  test('another day stays open, but a payment cannot be moved into a closed day', async () => {
    const res = await pay(300, yesterday)
    expect(res.status(), await res.text()).toBe(201)
    const id = (await res.json()).id as number
    await refused(await correct(id, { action: 'correct', new_paid_date: today }))
    // A valid new date on an open day is accepted.
    const moved = await correct(id, { action: 'correct', new_paid_date: addDays(today, -2) })
    expect(moved.status(), await moved.text()).toBe(200)
  })

  test('reopening needs a reason, unlocks the day, and the history keeps both closes', async () => {
    expect((await reopen(today)).status()).toBe(400)
    expect((await reopen(yesterday, 'never closed')).status()).toBe(409)
    const res = await reopen(today, 'late cash received')
    expect(res.status(), await res.text()).toBe(200)
    expect(await view(today)).toMatchObject({ already_closed: false, close_record: { is_reopened: true } })

    expect((await pay(500)).status()).toBe(201)
    expect((await close(today, 1500)).status()).toBe(200)
    await refused(await pay(100))

    const after = await view(today)
    expect(after.already_closed).toBe(true)
    expect(Number(after.close_record!.total_cash)).toBe(1500)
    expect(after.history.map(h => [h.action, h.reason, Number(h.record.actual_cash)])).toEqual([
      ['closed', null, 1000], ['reopened', 'late cash received', 1000], ['closed', null, 1500],
    ])
    expect(after.history.every(h => h.done_by.length > 0)).toBe(true)
  })

  test('screen: a closed day offers reopen instead of overwrite', async ({ page, baseURL }) => {
    await school.signIn(page, baseURL!)
    await page.goto('/school-admin')
    await page.getByText('Fee Management', { exact: true }).first().click()
    await page.getByTestId('tab-collect').click()
    await page.getByTestId('tab-collect-dayclose').click()
    await expect(page.getByTestId('dayclose-locked')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('btn-submit-dayclose')).toHaveCount(0)
    await expect(page.getByTestId('btn-reopen-day')).toBeDisabled()
    await page.getByTestId('input-reopen-reason').fill('one more receipt')
    await page.getByTestId('btn-reopen-day').click()
    await expect(page.getByTestId('dayclose-reopened')).toContainText('one more receipt')
    await expect(page.getByTestId('btn-submit-dayclose')).toHaveText('Close Day Again')
    await expect(page.getByTestId('dayclose-history').locator('li')).toHaveCount(4)
  })
})
