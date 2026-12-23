import test from 'node:test'
import assert from 'node:assert/strict'
import { createSafeFetch, cleanFailure, NetworkError, type NetworkEvent, type SafeFetchEnv } from './safeFetch'
import { NETWORK_TEXT } from './messages'
import { readJson } from './readJson'

const ORIGIN = 'https://school.test'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const html = (status: number) => new Response('<html>nope</html>', { status, headers: { 'content-type': 'text/html' } })
const drop = () => { throw new TypeError('Failed to fetch') }

function setup(replies: (() => Response)[], over: Partial<SafeFetchEnv> = {}) {
  const calls: string[] = []
  const events: NetworkEvent[] = []
  const safe = createSafeFetch({
    fetch: (async (url: string | URL | Request) => {
      calls.push(String(url))
      const next = replies[Math.min(calls.length - 1, replies.length - 1)]
      return next()
    }) as typeof fetch,
    origin: ORIGIN, isOnline: () => true, waitOnline: async () => {}, emit: e => events.push(e), sleep: async () => {}, ...over,
  })
  return { safe, calls, events, types: () => events.map(e => e.type) }
}

test('a dropped read is retried and then succeeds without the screen knowing', async () => {
  const s = setup([drop, drop, () => json([1])])
  assert.deepEqual(await (await s.safe('/api/classes')).json(), [1])
  assert.equal(s.calls.length, 3)
  assert.ok(!s.types().includes('read-failed'))
})

test('a read that keeps failing stops after three tries with a plain message', async () => {
  const s = setup([drop])
  await assert.rejects(s.safe('/api/classes'), (e: Error) => e instanceof NetworkError && e.message === NETWORK_TEXT.unreachable)
  assert.equal(s.calls.length, 3)
  assert.ok(s.types().includes('read-failed'))
})

test('a write is sent exactly once, and comes back as a failed response', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) {
    const s = setup([drop])
    const res = await s.safe('/api/fees/payments', { method, body: '{}' })
    assert.equal(s.calls.length, 1, method)
    assert.equal(res.ok, false)
    assert.deepEqual(await res.json(), { error: NETWORK_TEXT.dropped, code: 'NETWORK' })
    assert.ok(s.types().includes('write-failed'))
  }
})

test('a gateway error on a write is not repeated either', async () => {
  const s = setup([() => html(502)])
  const res = await s.safe('/api/fees/payments', { method: 'POST' })
  assert.equal(s.calls.length, 1)
  assert.equal(res.status, 502)
  assert.equal((await res.json() as { error: string }).error, NETWORK_TEXT.busy)
})

test('a write made while offline says it was not saved', async () => {
  const s = setup([drop], { isOnline: () => false })
  const res = await s.safe('/api/students', { method: 'POST' })
  assert.equal((await res.json() as { error: string }).error, NETWORK_TEXT.offlineWrite)
})

test('a read made while offline waits, then loads on reconnect', async () => {
  let online = false
  let reconnect = () => {}
  const s = setup([() => (online ? json({ ok: 1 }) : drop())], {
    isOnline: () => online, waitOnline: () => new Promise(r => { reconnect = () => { online = true; r() } }),
  })
  const pending = s.safe('/api/classes')
  await new Promise(r => setTimeout(r, 10))
  assert.equal(s.calls.length, 1)
  reconnect()
  assert.deepEqual(await (await pending).json(), { ok: 1 })
})

test('repeated offline reads of one address keep only the newest waiting', async () => {
  let online = false
  const go: (() => void)[] = []
  const s = setup([() => (online ? json(1) : drop())], {
    isOnline: () => online,
    waitOnline: signal => new Promise((r, x) => { go.push(r); signal?.addEventListener('abort', () => x(new Error('replaced'))) }),
  })
  const first = s.safe('/api/classes')
  const firstFails = assert.rejects(first, NetworkError)
  await new Promise(r => setTimeout(r, 5))
  const second = s.safe('/api/classes')
  await firstFails
  await new Promise(r => setTimeout(r, 5))
  online = true
  go.forEach(f => f())
  assert.equal((await second).ok, true)
})

test('cancelling a read passes the cancellation through, with no retry or notice', async () => {
  const c = new AbortController()
  const s = setup([() => { c.abort(); throw new DOMException('Aborted', 'AbortError') }])
  await assert.rejects(s.safe('/api/classes', { signal: c.signal }), (e: Error) => e.name === 'AbortError')
  assert.equal(s.calls.length, 1)
  assert.ok(!s.types().includes('read-failed'))
})

test('cancelling still works after a read has started downloading', async () => {
  const c = new AbortController()
  let inner: AbortSignal | null | undefined
  const safe = createSafeFetch({ fetch: (async (_u: unknown, init?: RequestInit) => { inner = init?.signal; return json(1) }) as typeof fetch, origin: ORIGIN, isOnline: () => true, waitOnline: async () => {}, emit: () => {} })
  await safe('/api/classes', { signal: c.signal })
  c.abort()
  assert.equal(inner?.aborted, true)
})

test('a read with no reply times out with a plain message', async () => {
  const safe = createSafeFetch({
    fetch: ((_u: unknown, init?: RequestInit) => new Promise((_r, x) => init?.signal?.addEventListener('abort', () => x(new DOMException('Aborted', 'AbortError'))))) as typeof fetch,
    origin: ORIGIN, isOnline: () => true, waitOnline: async () => {}, emit: () => {}, readTimeoutMs: 10,
  })
  await assert.rejects(safe('/api/classes'), (e: Error) => e.message === NETWORK_TEXT.timeout)
})

test('a Wi-Fi sign-in page is not mistaken for data', async () => {
  const s = setup([() => html(200)])
  await assert.rejects(s.safe('/api/classes'), (e: Error) => e.message === NETWORK_TEXT.blocked)
  const w = setup([() => html(200)])
  assert.equal((await w.safe('/api/students', { method: 'POST' })).ok, false)
})

test('technical server text is replaced; the route\'s own wording and other fields are kept', async () => {
  const cleaned = await (await cleanFailure(json({ error: 'relation "fees" does not exist', code: 'X', inserted: 2 }, 500))).json()
  assert.deepEqual(cleaned, { error: NETWORK_TEXT.server, code: 'X', inserted: 2 })
  assert.equal((await (await cleanFailure(json({ error: 'WhatsApp is not set up for this school' }, 503))).json() as { error: string }).error, 'WhatsApp is not set up for this school')
  assert.equal((await (await cleanFailure(json({ error: 'Column "Name" is missing' }, 400))).json() as { error: string }).error, 'Column "Name" is missing')
  assert.match((await (await cleanFailure(html(413))).json() as { error: string }).error, /too large/)
})

test('background pings fail quietly', async () => {
  const s = setup([drop])
  assert.equal((await s.safe('/api/usage/heartbeat', { method: 'POST' })).ok, false)
  await assert.rejects(s.safe('/api/notifications?unread_only=true'))
  assert.equal(s.calls.length, 2)
  assert.deepEqual(s.events, [])
})

test('other sites are asked once and fail in plain words; our own pages are left alone', async () => {
  const s = setup([drop])
  await assert.rejects(s.safe('https://api.cloudinary.com/x', { method: 'POST' }), (e: Error) => e.message === NETWORK_TEXT.unreachable)
  assert.equal(s.calls.length, 1)
  await assert.rejects(s.safe('/teacher?_rsc=1'), TypeError)
  assert.deepEqual(s.events, [])
})

test('readJson sends a refused request to catch with a message that can be shown', async () => {
  assert.deepEqual(await readJson(json([1])), [1])
  await assert.rejects(readJson(json({ error: 'Class not found' }, 404)), /Class not found/)
  await assert.rejects(readJson(json({ error: 'Internal server error' }, 500)), new RegExp(NETWORK_TEXT.server))
})
