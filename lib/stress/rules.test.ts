import test from 'node:test'
import assert from 'node:assert/strict'
import { QUESTIONS, isAnswers, istDay, levelOf, scoreOf, shouldAlertParent, suggestedTools, weekSummary } from './rules'

test('answers must be one 0-4 value per question', () => {
  assert.equal(isAnswers([0, 1, 2, 3, 4]), true)
  assert.equal(isAnswers([0, 1, 2, 3]), false)
  assert.equal(isAnswers([0, 1, 2, 3, 5]), false)
  assert.equal(isAnswers([0, 1, 2, 3, 1.5]), false)
  assert.equal(isAnswers('01234'), false)
  assert.equal(QUESTIONS.length, 5)
})

test('levels: 0-7 calm, 8-13 a bit stressed, 14-20 very stressed', () => {
  assert.equal(levelOf(scoreOf([0, 0, 0, 0, 0])), 'low')
  assert.equal(levelOf(7), 'low')
  assert.equal(levelOf(8), 'medium')
  assert.equal(levelOf(13), 'medium')
  assert.equal(levelOf(14), 'high')
  assert.equal(levelOf(scoreOf([4, 4, 4, 4, 4])), 'high')
})

test('tools follow the level and the causes', () => {
  assert.deepEqual(suggestedTools('low', []), ['breathing'])
  assert.deepEqual(suggestedTools('medium', ['exams']), ['breathing', 'exam_tips'])
  assert.deepEqual(suggestedTools('high', ['sleep', 'homework']), ['breathing', 'exam_tips', 'sleep_tips', 'grounding'])
})

test('parent alert needs 3 very stressed days', () => {
  const d = (day: string, level: 'low' | 'medium' | 'high') => ({ day, level })
  assert.equal(shouldAlertParent([d('2026-12-01', 'high'), d('2026-12-02', 'high'), d('2026-12-03', 'medium')]), false)
  assert.equal(shouldAlertParent([d('2026-12-01', 'high'), d('2026-12-02', 'high'), d('2026-12-05', 'high')]), true)
})

test('week summary counts levels and sorts days', () => {
  const s = weekSummary([{ day: '2026-12-03', level: 'high' }, { day: '2026-12-01', level: 'low' }])
  assert.deepEqual(s.days.map(d => d.day), ['2026-12-01', '2026-12-03'])
  assert.deepEqual(s.counts, { low: 1, medium: 0, high: 1 })
})

test('days are India dates', () => {
  assert.equal(istDay(new Date('2026-12-26T19:00:00Z')), '2026-12-27')
  assert.equal(istDay(new Date('2026-12-26T18:00:00Z')), '2026-12-26')
})
