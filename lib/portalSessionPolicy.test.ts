import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MOBILE_IDLE_DAYS,
  MOBILE_SESSION_DAYS,
  SESSION_IDLE_MINUTES,
  SESSION_MAX_HOURS,
  isMobileClient,
  parentLoginChanged,
  parentSessionLimits,
  removeParentDevices,
  removeStudentDevices,
  removeTeacherDevices,
  studentSessionLimits,
  teacherSessionLimits,
} from './portalSessionPolicy'

test('web parents keep the short session: 20 min idle, 12 h cap, browser-session cookie', () => {
  for (const mobile of [undefined, false]) {
    assert.deepEqual(parentSessionLimits(mobile), {
      idleMinutes: SESSION_IDLE_MINUTES,
      maxHours: SESSION_MAX_HOURS,
      cookieMaxAgeSeconds: null,
    })
  }
  assert.equal(SESSION_IDLE_MINUTES, 20)
  assert.equal(SESSION_MAX_HOURS, 12)
})

test('mobile parents stay signed in while they use the app: 90 days idle, 50-year cap, persistent cookie', () => {
  const limits = parentSessionLimits(true)
  assert.ok(MOBILE_SESSION_DAYS >= 50 * 365)
  assert.ok(limits.cookieMaxAgeSeconds! < 2 ** 31)
  assert.equal(MOBILE_IDLE_DAYS, 90)
  assert.equal(limits.idleMinutes, MOBILE_IDLE_DAYS * 24 * 60)
  assert.equal(limits.maxHours, MOBILE_SESSION_DAYS * 24)
  assert.equal(limits.cookieMaxAgeSeconds, MOBILE_SESSION_DAYS * 24 * 60 * 60)
  assert.ok(limits.idleMinutes > SESSION_IDLE_MINUTES * 1000)
  // The cookie must outlive the session row, otherwise the phone would drop it first.
  assert.ok(limits.cookieMaxAgeSeconds! >= limits.maxHours * 3600)
})

test('only the exact "mobile" client header value opts in', () => {
  assert.equal(isMobileClient('mobile'), true)
  for (const v of [null, '', 'Mobile', 'web', 'true', '1', 'mobile ']) assert.equal(isMobileClient(v), false)
})

test('a new parent email or phone changes the login; the name or the same values do not', () => {
  const current = { email: 'old@example.com', phone: '9000000001' }
  const fields = (entries: Record<string, unknown>) => Object.entries(entries)
  assert.equal(parentLoginChanged(current, fields({ parent_email: 'new@example.com' })), true)
  assert.equal(parentLoginChanged(current, fields({ parent_phone: '9000000002' })), true)
  assert.equal(parentLoginChanged(current, fields({ parent_email: null })), true)
  assert.equal(parentLoginChanged(current, fields({ parent_name: 'New Name' })), false)
  assert.equal(parentLoginChanged(current, fields({ parent_email: 'old@example.com', parent_phone: '9000000001' })), false)
  assert.equal(parentLoginChanged({ email: null, phone: null }, fields({ parent_email: null })), false)
})

test('removing a parent\'s devices deletes only that parent\'s device_tokens, on the given client', async () => {
  const calls: { sql: string; params: unknown[] }[] = []
  await removeParentDevices({ query: async (sql, params) => { calls.push({ sql, params }) } }, 42)
  assert.equal(calls.length, 1)
  assert.match(calls[0].sql, /^DELETE FROM device_tokens WHERE recipient_role = 'parent' AND recipient_id = \$1$/)
  assert.deepEqual(calls[0].params, [42])
})

test('teachers follow the same policy: short on the web, long-lived in the mobile app', () => {
  for (const mobile of [undefined, false, true]) assert.deepEqual(teacherSessionLimits(mobile), parentSessionLimits(mobile))
  assert.equal(teacherSessionLimits(undefined).cookieMaxAgeSeconds, null)
  assert.equal(teacherSessionLimits(true).idleMinutes, MOBILE_IDLE_DAYS * 24 * 60)
})

test('removing a teacher\'s devices deletes only that teacher\'s tokens', async () => {
  const calls: { sql: string; params: unknown[] }[] = []
  await removeTeacherDevices({ query: async (sql: string, params: unknown[]) => { calls.push({ sql, params }) } }, 42)
  assert.equal(calls.length, 1)
  assert.match(calls[0].sql, /DELETE FROM device_tokens WHERE recipient_role = 'teacher' AND recipient_id = \$1/)
  assert.deepEqual(calls[0].params, [42])
})

test('students (#552): the web portal keeps 20 min / 12 h, the student app stays signed in like parents', () => {
  for (const mobile of [undefined, false]) {
    assert.deepEqual(studentSessionLimits(mobile), { idleMinutes: SESSION_IDLE_MINUTES, maxHours: SESSION_MAX_HOURS, cookieMaxAgeSeconds: null })
  }
  assert.deepEqual(studentSessionLimits(true), parentSessionLimits(true))
  assert.ok(studentSessionLimits(true).cookieMaxAgeSeconds! < 2 ** 31)
})

test('removing a student\'s devices deletes only that student\'s rows', async () => {
  const calls: { sql: string; params: unknown[] }[] = []
  await removeStudentDevices({ query: async (sql, params) => { calls.push({ sql, params }); return {} } }, 42)
  assert.equal(calls.length, 1)
  assert.match(calls[0].sql, /recipient_role = 'student' AND recipient_id = \$1/)
  assert.deepEqual(calls[0].params, [42])
})
