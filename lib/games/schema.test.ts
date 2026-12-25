import test from 'node:test'
import assert from 'node:assert/strict'
import { gameResultSchema, playedAtProblem } from './schema'
import { istDateOf } from './service'

const NOW = Date.parse('2026-12-16T06:00:00Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const DAY = 86_400_000

test('playedAt: the last 7 days are accepted, older or future ones are refused', () => {
  assert.equal(playedAtProblem(ago(0), NOW), null)
  assert.equal(playedAtProblem(ago(7 * DAY - 1000), NOW), null)
  assert.equal(playedAtProblem(ago(60_000 * -4), NOW), null, 'a few minutes of phone-clock drift is fine')
  assert.match(playedAtProblem(ago(7 * DAY + 1000), NOW) ?? '', /7 days/)
  assert.match(playedAtProblem(ago(-DAY), NOW) ?? '', /future/)
})

test('the schema refuses a bad playedAt and accepts a recent one', () => {
  const body = { gameKey: 'glimpse', mode: 'daily', score: 10, level: 2, durationMs: 5000 }
  assert.equal(gameResultSchema.safeParse(body).success, true)
  assert.equal(gameResultSchema.safeParse({ ...body, playedAt: new Date(Date.now() - DAY).toISOString() }).success, true)
  assert.equal(gameResultSchema.safeParse({ ...body, playedAt: new Date(Date.now() - 8 * DAY).toISOString() }).success, false)
  assert.equal(gameResultSchema.safeParse({ ...body, playedAt: new Date(Date.now() + DAY).toISOString() }).success, false)
  assert.equal(gameResultSchema.safeParse({ ...body, playedAt: 'yesterday' }).success, false)
})

test('a run counts on its IST day', () => {
  assert.equal(istDateOf('2026-12-15T18:29:00Z'), '2026-12-15')
  assert.equal(istDateOf('2026-12-15T18:31:00Z'), '2026-12-16')
})
