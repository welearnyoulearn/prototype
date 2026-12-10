import test from 'node:test'
import assert from 'node:assert/strict'
import { GAME_CATALOG, GAME_CATEGORIES } from './catalog'
import { gameResultSchema } from './schema'

const good = { gameKey: 'echo', mode: 'classic', score: 120, level: 4, durationMs: 30_000 }
const accepts = (body: unknown) => gameResultSchema.safeParse(body).success

test('catalog keys are unique and kebab-case, categories are known', () => {
  const keys = GAME_CATALOG.map(g => g.key)
  assert.equal(new Set(keys).size, keys.length)
  for (const g of GAME_CATALOG) {
    assert.match(g.key, /^[a-z0-9]+(-[a-z0-9]+)*$/)
    assert.ok(GAME_CATEGORIES.some(c => c.key === g.category), g.key)
  }
})

test('a good result is accepted', () => {
  assert.ok(accepts(good))
  assert.ok(accepts({ ...good, mode: 'daily', meta: { moves: 12 } }))
})

test('bad results are rejected', () => {
  assert.ok(!accepts(null))
  assert.ok(!accepts({ ...good, gameKey: 'nope' }), 'unknown key')
  assert.ok(!accepts({ ...good, score: 1_000_001 }), 'score over max')
  assert.ok(!accepts({ ...good, score: -1 }))
  assert.ok(!accepts({ ...good, level: 1001 }))
  assert.ok(!accepts({ ...good, durationMs: 0 }))
  assert.ok(!accepts({ ...good, durationMs: 3_600_001 }))
  assert.ok(!accepts({ ...good, meta: { x: 'é'.repeat(1100) } }), 'meta over 2KB')
  assert.ok(!accepts({ ...good, meta: [1] }))
})

test('daily is rejected on a classic-only game', () => {
  const game = GAME_CATALOG.find(g => g.key === good.gameKey)!
  const modes = game.modes
  game.modes = ['classic']
  try {
    assert.ok(!accepts({ ...good, mode: 'daily' }))
  } finally {
    game.modes = modes
  }
})
