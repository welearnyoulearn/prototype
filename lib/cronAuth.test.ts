import test from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { bearerMatches, checkCronAuth, checkRestoreAuth } from './cronAuth'

const req = (auth?: string) =>
  new NextRequest('http://localhost/api/cron/x', auth ? { headers: { authorization: auth } } : undefined)

function withEnv(env: Record<string, string | undefined>, fn: () => void) {
  const saved = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]))
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  try { fn() } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  }
}

test('bearerMatches needs the exact header', () => {
  assert.equal(bearerMatches('Bearer s3cret', 's3cret'), true)
  assert.equal(bearerMatches('Bearer s3cre', 's3cret'), false)
  assert.equal(bearerMatches('s3cret', 's3cret'), false)
  assert.equal(bearerMatches('Bearer s3cretX', 's3cret'), false)
  assert.equal(bearerMatches(null, 's3cret'), false)
})

test('cron auth fails closed without a secret', () => {
  withEnv({ CRON_SECRET: undefined }, () => {
    assert.equal(checkCronAuth(req()), 503)
    assert.equal(checkCronAuth(req('Bearer anything')), 503)
  })
  withEnv({ CRON_SECRET: 'abc' }, () => {
    assert.equal(checkCronAuth(req()), 401)
    assert.equal(checkCronAuth(req('Bearer abd')), 401)
    assert.equal(checkCronAuth(req('Bearer abc')), null)
  })
})

test('restore prefers RESTORE_SECRET and falls back to CRON_SECRET', () => {
  withEnv({ RESTORE_SECRET: 'r', CRON_SECRET: 'c' }, () => {
    assert.equal(checkRestoreAuth(req('Bearer r')), null)
    assert.equal(checkRestoreAuth(req('Bearer c')), 401)
  })
  withEnv({ RESTORE_SECRET: undefined, CRON_SECRET: 'c' }, () => {
    assert.equal(checkRestoreAuth(req('Bearer c')), null)
  })
  withEnv({ RESTORE_SECRET: undefined, CRON_SECRET: undefined }, () => {
    assert.equal(checkRestoreAuth(req('Bearer c')), 503)
  })
})
