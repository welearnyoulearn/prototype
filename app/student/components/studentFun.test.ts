import test from 'node:test'
import assert from 'node:assert/strict'
import { mapStops, newsSticker, perfectWeeks } from './studentFun'

const ch = (covered: number, total: number) => ({ covered, topics: Array(total).fill(0) })

test('Infi stands at the first chapter that is not finished', () => {
  assert.deepEqual(mapStops([ch(3, 3), ch(1, 4), ch(0, 2)]), { states: ['done', 'started', 'ahead'], infiAt: 1 })
})
test('a chapter without topics neither counts as done nor holds Infi up', () => {
  assert.deepEqual(mapStops([ch(0, 0), ch(2, 2), ch(0, 1)]), { states: ['ahead', 'done', 'ahead'], infiAt: 2 })
})
test('everything taught: Infi reaches the treasure', () => {
  assert.equal(mapStops([ch(1, 1), ch(2, 2)]).infiAt, 2)
  assert.equal(mapStops([ch(0, 0)]).infiAt, 0)
})

// 1 December 2026 is a Tuesday.
const month = (s: Record<number, 'absent' | 'late' | 'holiday' | 'future' | 'half' | 'not_marked'>, last = 31) => Array.from({ length: last }, (_, i) => {
  const date = `2026-12-${String(i + 1).padStart(2, '0')}`
  return { date, status: s[i + 1] ?? (new Date(`${date}T00:00:00Z`).getUTCDay() === 0 ? 'weekly_off' as const : 'present' as const) }
})
test('a perfect week has every school day fully attended; holidays do not break it', () => {
  assert.equal(perfectWeeks(month({})), 5)
  assert.equal(perfectWeeks(month({ 9: 'absent', 16: 'late', 25: 'holiday' })), 3)
})
test('a week that is not over yet, or a short piece of one, wins no medal', () => {
  assert.equal(perfectWeeks(month({ 5: 'future' }, 5)), 0)
  assert.equal(perfectWeeks(month({}, 2)), 0)
})
test('news stickers fall back to an idea', () => {
  assert.equal(newsSticker('Science & Space'), 'rocket')
  assert.equal(newsSticker('Something else'), 'light-bulb')
})
