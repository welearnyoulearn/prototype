import test from 'node:test'
import assert from 'node:assert/strict'
import { BADGE_DEFS } from '../../../lib/rewards'
import { STREAK_MILESTONES } from '../../../lib/quizRewardsRules'
import { QUIZ_STICKERS } from './quizStickers'

test('the album shows the same badges the server gives', () => {
  for (const s of QUIZ_STICKERS) {
    const def = BADGE_DEFS.find(d => d.type === s.type)
    assert.deepEqual([def?.label, def?.emoji], [s.label, s.emoji], s.type)
  }
  for (const m of STREAK_MILESTONES) assert.ok(QUIZ_STICKERS.some(s => s.type === m.badge && s.how.includes(`${m.days} school days`)), m.badge)
})
