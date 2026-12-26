import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strongestAndWeakest } from './subjects'

const s = (subject: string, correct: number, total = 10) => ({ subject, correct, total })

test('strongest and weakest go by the share of right answers', () => {
  assert.deepEqual(strongestAndWeakest([s('English', 5), s('Maths', 3, 4), s('Science', 1)]), { strongest: 'Maths', weakest: 'Science' })
})

test('a tie at one end is left out, the other end is still named', () => {
  assert.deepEqual(strongestAndWeakest([s('English', 7), s('Maths', 7), s('Science', 10)]), { strongest: 'Science', weakest: null })
  assert.deepEqual(strongestAndWeakest([s('English', 0), s('Maths', 1), s('Science', 1)]), { strongest: null, weakest: 'English' })
})

test('one subject, equal subjects or none: nothing to point out', () => {
  for (const list of [[], [s('Maths', 9)], [s('Maths', 5), s('Science', 5)]]) assert.deepEqual(strongestAndWeakest(list), { strongest: null, weakest: null })
})
