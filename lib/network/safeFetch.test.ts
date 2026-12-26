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

// Offline until go(); each waiter can be cancelled on its own.
function offlineSetup(reply: () => Response) {
  let online = false
  const waiters: (() => void)[] = []
  const s = setup([() => (online ? reply() : drop())], {
    isOnline: () => online,
    waitOnline: signal => new Promise((r, x) => { waiters.push(r); signal?.addEventListener('abort', () => x(new Error('cancelled'))) }),
  })
  return { ...s, waiters, go: () => { online = true; waiters.forEach(f => f()) } }
}
const tick = () => new Promise(r => setTimeout(r, 5))

test('identical offline reads all succeed, from one request on reconnect', async () => {
  const s = offlineSetup(() => json([7]))
  const all = [s.safe('/api/classes'), s.safe('/api/classes'), s.safe('/api/classes')]
  await tick()
  assert.equal(s.waiters.length, 1)
  s.go()
  const replies = await Promise.all(all)
  assert.deepEqual(await Promise.all(replies.map(r => r.json())), [[7], [7], [7]])
  assert.equal(s.calls.length, 4) // three that failed offline, one that served everybody
})

test('one screen leaving while offline does not cancel another screen\'s read', async () => {
  const s = offlineSetup(() => json([7]))
  const c = new AbortController()
  const leaving = assert.rejects(s.safe('/api/classes', { signal: c.signal }), (e: Error) => e.name === 'AbortError')
  const staying = s.safe('/api/classes')
  await tick()
  c.abort()
  await leaving
  s.go()
  assert.deepEqual(await (await staying).json(), [7])
})

test('when every screen has left, nothing is sent on reconnect', async () => {
  const s = offlineSetup(() => json([7]))
  const c = new AbortController()
  const gone = assert.rejects(s.safe('/api/classes', { signal: c.signal }))
  await tick()
  c.abort()
  await gone
  s.go()
  await tick()
  assert.equal(s.calls.length, 1)
  assert.deepEqual(await (await s.safe('/api/classes')).json(), [7])
})

test('offline reads with different headers are not mixed up', async () => {
  const s = offlineSetup(() => json(1))
  const both = [s.safe('/api/classes', { headers: { 'x-child': '1' } }), s.safe('/api/classes', { headers: { 'x-child': '2' } })]
  await tick()
  assert.equal(s.waiters.length, 2)
  s.go()
  await Promise.all(both)
})

function countListeners(signal: AbortSignal) {
  let count = 0
  const add = signal.addEventListener.bind(signal), remove = signal.removeEventListener.bind(signal)
  signal.addEventListener = ((...a: Parameters<typeof add>) => { count++; add(...a) }) as typeof signal.addEventListener
  signal.removeEventListener = ((...a: Parameters<typeof remove>) => { count--; remove(...a) }) as typeof signal.removeEventListener
  return () => count
}

test('abort listeners are removed after a failed try, a failed read and a finished download', async () => {
  const c = new AbortController()
  const listeners = countListeners(c.signal)
  const ok = setup([drop, drop, () => json([1])])
  const res = await ok.safe('/api/classes', { signal: c.signal })
  assert.equal(listeners(), 1) // only the download still running
  await res.json()
  assert.equal(listeners(), 0)
  await assert.rejects(setup([drop]).safe('/api/classes', { signal: c.signal }))
  assert.equal(listeners(), 0)
  const off = offlineSetup(() => json(1))
  const pending = off.safe('/api/classes', { signal: c.signal })
  await tick()
  off.go()
  await pending
  await tick()
  assert.equal(listeners(), 0)
})

test('a JSON 502, 503 or 504 on a read is tried again', async () => {
  for (const status of [502, 503, 504]) {
    const s = setup([() => json({ error: 'busy' }, status), () => json([1])])
    assert.deepEqual(await (await s.safe('/api/classes')).json(), [1])
    assert.equal(s.calls.length, 2)
    assert.ok(!s.types().includes('read-failed'))
  }
})

test('a JSON 503 that keeps coming stops after three tries and keeps the route\'s wording', async () => {
  const s = setup([() => json({ error: 'WhatsApp is not set up for this school' }, 503)])
  const res = await s.safe('/api/classes')
  assert.equal(s.calls.length, 3)
  assert.equal(res.status, 503)
  assert.equal((await res.json() as { error: string }).error, 'WhatsApp is not set up for this school')
})

test('a JSON 503 on a write is still sent exactly once', async () => {
  const s = setup([() => json({ error: 'busy' }, 503)])
  assert.equal((await s.safe('/api/fees/payments', { method: 'POST' })).status, 503)
  assert.equal(s.calls.length, 1)
})

test('a JSON 500 on a read is not repeated', async () => {
  const s = setup([() => json({ error: 'x' }, 500)])
  await s.safe('/api/classes')
  assert.equal(s.calls.length, 1)
})

test('Retry-After is respected, up to ten seconds', async () => {
  for (const [asked, first] of [['5', 5_000], ['600', 10_000], ['0', 800], ['soon', 800]] as const) {
    const waits: number[] = []
    const busy = () => new Response('{"error":"busy"}', { status: 503, headers: { 'content-type': 'application/json', 'retry-after': asked } })
    await setup([busy, () => json(1)], { sleep: async ms => { waits.push(ms) } }).safe('/api/classes')
    assert.deepEqual(waits, [first])
  }
})

test('developer fields never reach a screen, even beside a plain message', async () => {
  const plain = await (await cleanFailure(json({ error: 'Backfill failed', detail: 'relation "x"', stack: 'at a.ts:1:2', message: 'duplicate key', code: '23505', inserted: 2 }, 500))).json()
  assert.deepEqual(plain, { error: 'Backfill failed', code: 'HTTP_500', inserted: 2 })
  for (const text of ['GROQ_API_KEY not set', 'permission denied for table users', 'fetch failed', 'password authentication failed for user "x"']) {
    assert.equal((await (await cleanFailure(json({ error: text }, 500))).json() as { error: string }).error, NETWORK_TEXT.server, text)
  }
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
  const cleaned = await (await cleanFailure(json({ error: 'relation "fees" does not exist', code: 'FEE_X', inserted: 2 }, 500))).json()
  assert.deepEqual(cleaned, { error: NETWORK_TEXT.server, code: 'FEE_X', inserted: 2 })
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
