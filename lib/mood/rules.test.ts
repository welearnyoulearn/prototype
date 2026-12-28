import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alertFor, weekSummary } from './rules'

test('very low alerts at once', () => {
  assert.equal(alertFor({ day: '2026-12-26', mood: 'very_low' }, []), 'very_low')
})

test('worried three days running alerts; a gap or a good day breaks the run', () => {
  const two = [{ day: '2026-12-25', mood: 'worried' as const }, { day: '2026-12-24', mood: 'worried' as const }]
  assert.equal(alertFor({ day: '2026-12-26', mood: 'worried' }, two), 'worried_streak')
  assert.equal(alertFor({ day: '2026-12-26', mood: 'worried' }, [two[0]]), null)
  assert.equal(alertFor({ day: '2026-12-26', mood: 'worried' }, [two[0], { day: '2026-12-23', mood: 'worried' }]), null)
  assert.equal(alertFor({ day: '2026-12-26', mood: 'worried' }, [two[0], { day: '2026-12-24', mood: 'okay' }]), null)
  assert.equal(alertFor({ day: '2026-12-26', mood: 'okay' }, two), null)
})

test('a very low day counts towards a worried run', () => {
  const recent = [{ day: '2026-12-25', mood: 'very_low' as const }, { day: '2026-12-24', mood: 'worried' as const }]
  assert.equal(alertFor({ day: '2026-12-26', mood: 'worried' }, recent), 'worried_streak')
})

test('the streak crosses a month end', () => {
  const recent = [{ day: '2026-11-30', mood: 'worried' as const }, { day: '2026-11-29', mood: 'worried' as const }]
  assert.equal(alertFor({ day: '2026-12-01', mood: 'worried' }, recent), 'worried_streak')
})

test('the week summary counts days, not which day', () => {
  const s = weekSummary([
    { mood: 'great', reason: null }, { mood: 'okay', reason: null }, { mood: 'okay', reason: 'studies' },
    { mood: 'worried', reason: 'studies' }, { mood: 'okay', reason: null },
  ])
  assert.equal(s.answered, 5)
  assert.equal(s.counts.okay, 3)
  assert.equal(s.reasons.studies, 2)
  assert.equal(s.headline, 'Mostly fine this week, with a few harder days, mostly about studies.')
})

test('headlines for an empty, a hard and a tired week', () => {
  assert.equal(weekSummary([]).headline, 'No check-ins this week.')
  assert.equal(weekSummary([{ mood: 'worried', reason: 'home' }, { mood: 'very_low', reason: 'home' }, { mood: 'okay', reason: null }]).headline,
    'Often worried or low this week, mostly about home.')
  assert.equal(weekSummary([{ mood: 'tired', reason: 'sleep' }, { mood: 'tired', reason: null }]).headline, 'Often tired this week, mostly about sleep.')
})
