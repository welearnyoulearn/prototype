// End to end: two-step sign-in for WLYL staff (#620). Turning it on, signing in with a code and a recovery code,
// a code not working twice, and turning it off.
//
// Seeds straight into the database, so it only runs against a throwaway LOCAL database:
//   E2E_LOCAL_DATABASE_URL=postgresql://localhost/wlyl_help_e2e PLAYWRIGHT_BASE_URL=http://localhost:3400 \
//     npx playwright test e2e/platform-two-step.spec.ts
import { randomUUID } from 'node:crypto'
import { test, expect, request as pwRequest } from '@playwright/test'
import { Pool } from 'pg'
import bcrypt from 'bcryptjs'
import { stepAt, totpAt } from '../lib/staff/totp'

try { process.loadEnvFile('.env.local') } catch { /* fall back to the dev default */ }

const DB_URL = process.env.E2E_LOCAL_DATABASE_URL
const isLocal = !!DB_URL && ['127.0.0.1', 'localhost'].includes(new URL(DB_URL).hostname)
test.skip(!isLocal, 'set E2E_LOCAL_DATABASE_URL to a throwaway local database (the spec seeds data directly)')
test.describe.configure({ mode: 'serial', timeout: 180_000 })

const tag = Date.now().toString(36)
const email = `two-step-${tag}@test.invalid`
const password = `E2e!${randomUUID()}aA1`
let pool: Pool
let userId = 0

test.beforeAll(async () => {
  pool = new Pool({ connectionString: DB_URL, ssl: false, max: 2 })
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (email, password_hash, role, platform_role, first_login, profile_completed, status, full_name)
     VALUES ($1, $2, 'platform_admin', 'support', FALSE, TRUE, 'active', 'Two Step Tester') RETURNING id`,
    [email, await bcrypt.hash(password, 10)])).rows[0].id
})
test.afterAll(async () => {
  await pool?.query(`DELETE FROM platform_audit_log WHERE actor_id = $1`, [userId])
  await pool?.query(`DELETE FROM users WHERE id = $1`, [userId])
  await pool?.end()
})

const login = async (baseURL: string) => {
  const api = await pwRequest.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } })
  const res = await api.post('/api/auth/login', { data: { email, password } })
  expect(res.ok()).toBeTruthy()
  return { api, body: await res.json() }
}
// A code from a time step that hasn't been used yet, so the test never trips the "only once" rule by accident.
const codeAfter = (secret: string, used: number) => totpAt(secret, Math.max(stepAt(Date.now()), used + 1))

let secret = ''
let lastStep = 0
let recovery: string[] = []

test('turn on two-step sign-in', async ({ baseURL }) => {
  const { api, body } = await login(baseURL!)
  expect(body.twoStepRequired).toBeFalsy()
  const start = await (await api.post('/api/platform/me/two-step', { data: { action: 'start' } })).json()
  secret = start.secret.replace(/\s/g, '')
  expect(start.qr).toMatch(/^data:image\/png;base64,/)
  expect((await api.post('/api/platform/me/two-step', { data: { action: 'confirm', code: '000000' } })).status()).toBe(400)
  lastStep = stepAt(Date.now())
  const on = await api.post('/api/platform/me/two-step', { data: { action: 'confirm', code: totpAt(secret, lastStep) } })
  expect(on.ok()).toBeTruthy()
  recovery = (await on.json()).recoveryCodes
  expect(recovery).toHaveLength(8)
  const stored = (await pool.query(`SELECT two_step_secret FROM users WHERE id = $1`, [userId])).rows[0].two_step_secret
  expect(stored).toMatch(/^v1\./)
  expect(stored).not.toContain(secret)
})

test('the password alone no longer signs in', async ({ baseURL }) => {
  const { api, body } = await login(baseURL!)
  expect(body.twoStepRequired).toBe(true)
  expect(body.usageSessionId).toBeUndefined()
  expect((await api.get('/api/platform/me')).status()).toBe(401)
  expect((await api.post('/api/auth/platform-two-step', { data: { ticket: body.twoStepTicket, code: '123456' } })).status()).toBe(401)
  expect((await api.post('/api/auth/platform-two-step', { data: { ticket: 'forged', code: '123456' } })).status()).toBe(401)
})

test('a code signs in once; the same code is refused next time', async ({ baseURL }) => {
  // Wait for a fresh time step: the code used to turn it on can't be used again.
  await expect.poll(() => stepAt(Date.now()), { timeout: 40_000, intervals: [1000] }).toBeGreaterThan(lastStep)
  const code = codeAfter(secret, lastStep)
  const first = await login(baseURL!)
  const ok = await first.api.post('/api/auth/platform-two-step', { data: { ticket: first.body.twoStepTicket, code } })
  expect(ok.ok()).toBeTruthy()
  expect((await ok.json()).home).toBe('/platform-admin/support')
  expect((await (await first.api.get('/api/platform/me')).json()).twoStepOn).toBe(true)
  const again = await login(baseURL!)
  expect((await again.api.post('/api/auth/platform-two-step', { data: { ticket: again.body.twoStepTicket, code } })).status()).toBe(401)
})

test('a recovery code works once and is counted', async ({ baseURL }) => {
  const a = await login(baseURL!)
  const res = await a.api.post('/api/auth/platform-two-step', { data: { ticket: a.body.twoStepTicket, code: recovery[0].toUpperCase() } })
  expect(res.ok()).toBeTruthy()
  expect((await res.json()).recoveryCodesLeft).toBe(7)
  const b = await login(baseURL!)
  expect((await b.api.post('/api/auth/platform-two-step', { data: { ticket: b.body.twoStepTicket, code: recovery[0] } })).status()).toBe(401)
  const { rows } = await pool.query(`SELECT action FROM platform_audit_log WHERE actor_id = $1`, [userId])
  expect(rows.map(r => r.action)).toEqual(expect.arrayContaining(['two_step_on', 'sign_in', 'two_step_recovery_used']))
})

test('turning it off needs a code', async ({ baseURL }) => {
  const a = await login(baseURL!)
  await a.api.post('/api/auth/platform-two-step', { data: { ticket: a.body.twoStepTicket, code: recovery[1] } })
  expect((await a.api.post('/api/platform/me/two-step', { data: { action: 'off', code: '000000' } })).status()).toBe(400)
  expect((await a.api.post('/api/platform/me/two-step', { data: { action: 'off', code: recovery[2] } })).ok()).toBeTruthy()
  expect((await login(baseURL!)).body.twoStepRequired).toBeFalsy()
})
