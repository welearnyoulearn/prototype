// npx tsx --test lib/screenTime/rules.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildStatus, creditedSeconds, eyeProtectionOn, istDay, limitLabel, minutesLabel, secondsToIstMidnight, MAX_TICK_SECONDS, TICK_SLACK_SECONDS } from './rules'

// 2026-12-25 18:30 UTC = 2026-12-26 00:00 IST
const istMidnight = new Date('2026-12-25T18:30:00Z')

test('the day changes at midnight India time, not UTC', () => {
  assert.equal(istDay(new Date(istMidnight.getTime() - 1000)), '2026-12-25')
  assert.equal(istDay(istMidnight), '2026-12-26')
  assert.equal(secondsToIstMidnight(new Date(istMidnight.getTime() - 90_000)), 90)
})

test('evening eye protection is on from 7 PM to 6 AM India time', () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 25, h, m) - 330 * 60 * 1000)
  assert.equal(eyeProtectionOn('evening', at(18, 59)), false)
  assert.equal(eyeProtectionOn('evening', at(19, 0)), true)
  assert.equal(eyeProtectionOn('evening', at(2, 0)), true)
  assert.equal(eyeProtectionOn('evening', at(6, 0)), false)
  assert.equal(eyeProtectionOn('always', at(12)), true)
  assert.equal(eyeProtectionOn('off', at(22)), false)
})

test('a report counts at most two minutes and never more than the time since the last one', () => {
  const now = new Date('2026-12-25T10:00:00Z')
  assert.equal(creditedSeconds(60, null, now), 60)
  assert.equal(creditedSeconds(10_000, null, now), MAX_TICK_SECONDS)
  assert.equal(creditedSeconds(60, new Date(now.getTime() - 60_000), now), 60)
  // A second tab reporting 5 seconds after the first: only the 5 seconds plus slack count.
  assert.equal(creditedSeconds(60, new Date(now.getTime() - 5_000), now), 5 + TICK_SLACK_SECONDS)
  assert.equal(creditedSeconds(60, now, now), 0)
  assert.equal(creditedSeconds(-5, null, now), 0)
  assert.equal(creditedSeconds(Number.NaN, null, now), 0)
})

test('status: locked at the limit, warned in the last five minutes, nothing when the feature is off', () => {
  const now = new Date('2026-12-25T05:00:00Z') // 10:30 IST
  const base = { enabled: true, limitMinutes: 60, eyeMode: 'evening' as const }
  assert.deepEqual([buildStatus({ ...base, usedSeconds: 0 }, now).remainingSeconds, buildStatus({ ...base, usedSeconds: 0 }, now).locked], [3600, false])
  assert.equal(buildStatus({ ...base, usedSeconds: 3300 }, now).warn, true)
  assert.equal(buildStatus({ ...base, usedSeconds: 3299 }, now).warn, false)
  const done = buildStatus({ ...base, usedSeconds: 3700 }, now)
  assert.deepEqual([done.remainingSeconds, done.locked, done.warn], [0, true, false])
  const none = buildStatus({ ...base, limitMinutes: null, usedSeconds: 99_999 }, now)
  assert.deepEqual([none.remainingSeconds, none.locked], [null, false])
  const off = buildStatus({ ...base, enabled: false, eyeMode: 'always', usedSeconds: 99_999 }, now)
  assert.deepEqual([off.locked, off.limitMinutes, off.eyeProtection], [false, null, false])
})

test('labels', () => {
  assert.equal(minutesLabel(30), 'under a minute')
  assert.equal(minutesLabel(45 * 60), '45 min')
  assert.equal(minutesLabel(90 * 60), '1 h 30 min')
  assert.equal(minutesLabel(120 * 60), '2 h')
  assert.equal(limitLabel(null), 'No limit')
})
