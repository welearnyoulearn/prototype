// Wraps the browser's fetch for our own /api/ calls, so every screen gets the same behaviour:
//  - reads (GET) are retried, and while offline they wait and finish by themselves on reconnect;
//  - writes are NEVER repeated (a payment or a message must not go twice). A lost write comes back as a normal
//    failed response with a plain-language `error`, so a screen's own "not ok" path runs and no button spins forever;
//  - error pages and database text never reach a screen.
// Pure: everything it touches is passed in, so it can be tested without a browser.
import { NETWORK_TEXT, isTechnical, statusMessage } from './messages'

export type NetworkEvent =
  | { type: 'read-failed' | 'read-ok'; path: string }
  | { type: 'write-failed'; message: string }
  | { type: 'pending'; id: number }
  | { type: 'settled'; id: number }

export type SafeFetchEnv = {
  fetch: typeof fetch
  origin: string
  isOnline: () => boolean
  /** Resolves when the browser is back online; rejects if the signal aborts. */
  waitOnline: (signal?: AbortSignal | null) => Promise<void>
  emit: (event: NetworkEvent) => void
  sleep?: (ms: number) => Promise<void>
  readTimeoutMs?: number
}

/** A read that could not be completed. `message` is safe to show. */
export class NetworkError extends Error {
  constructor(message: string) { super(message); this.name = 'NetworkError' }
}

const RETRY_DELAYS = [800, 2500]
const GATEWAY = new Set([502, 503, 504])

// Pings and polls nobody asked for: they fail quietly and never raise a notice.
const BACKGROUND = /^\/api\/(usage\/|notifications|devices|auth\/session|plan\/status|help\/search-log|announcements\/\d+\/read|(student|teacher|parent)\/chat\/alerts|student\/search\/ai-open)/
export const isBackground = (path: string) => BACKGROUND.test(path)

const isJson = (res: Response) => (res.headers.get('content-type') ?? '').includes('json')
const isHtml = (res: Response) => (res.headers.get('content-type') ?? '').includes('text/html')

function errorResponse(status: number, error: string, code: string, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ ...extra, error, code }), { status, headers: { 'content-type': 'application/json' } })
}

// Fields a server may add for developers. They never belong in a screen, whatever the main message says.
const DIAGNOSTIC = new Set(['detail', 'details', 'stack', 'trace', 'hint', 'cause', 'query', 'sql', 'constraint', 'table', 'column', 'schema', 'routine', 'where', 'debug'])

/** Turns HTML error pages and technical server text into JSON with a plain message. Other replies pass untouched. */
export async function cleanFailure(res: Response): Promise<Response> {
  if (res.ok || (res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect') return res
  if (!isJson(res)) return errorResponse(res.status, statusMessage(res.status), `HTTP_${res.status}`)
  if (res.status < 500) return res
  const body: unknown = await res.clone().json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return errorResponse(res.status, statusMessage(res.status), `HTTP_${res.status}`)
  const fields = Object.fromEntries(Object.entries(body).filter(([key, value]) =>
    !DIAGNOSTIC.has(key.toLowerCase()) && !(key === 'message' && typeof value === 'string' && isTechnical(value))))
  const error = typeof fields.error === 'string' && !isTechnical(fields.error) ? fields.error : statusMessage(res.status)
  // Our own codes are words (FEATURE_CHECK_UNAVAILABLE); database ones are numbers (23505).
  const code = typeof fields.code === 'string' && /^[A-Z][A-Z_]+$/.test(fields.code) ? fields.code : `HTTP_${res.status}`
  return errorResponse(res.status, error, code, fields)
}

const abortReason = (signal?: AbortSignal | null): unknown => signal?.reason ?? new DOMException('Aborted', 'AbortError')

/** Calls `release` once the reply has been read. A reply nobody reads keeps its listener, so it can still be cancelled. */
function releaseWhenRead(res: Response, release: () => void): Response {
  if (!res.body) { release(); return res }
  for (const name of ['json', 'text', 'blob', 'arrayBuffer', 'formData'] as const) {
    const original = res[name].bind(res) as () => Promise<unknown>
    Object.defineProperty(res, name, { configurable: true, value: () => original().finally(release) })
  }
  return res
}

/** How long to wait before the next try: ours, or the server's Retry-After when that is longer (up to 10 seconds). */
function retryDelay(attempt: number, retryAfter: string | null): number {
  const asked = Number(retryAfter) * 1000
  return Math.max(RETRY_DELAYS[attempt], Number.isFinite(asked) ? Math.min(asked, 10_000) : 0)
}

type SharedRead = { reply: Promise<{ res: Response; body: ArrayBuffer }>; users: number; cancel: AbortController }

export function createSafeFetch(env: SafeFetchEnv): typeof fetch {
  const sleep = env.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)))
  const readTimeout = env.readTimeoutMs ?? 90_000
  // While offline, identical reads wait together and share one request on reconnect: a poll that ticks for an hour
  // must not send sixty. Every asker gets its own copy of the reply, and nobody's request cancels another's.
  const waiting = new Map<string, SharedRead>()
  let nextId = 0

  function readOnReconnect(url: string, path: string, init: RequestInit | undefined): Promise<Response> {
    const caller = init?.signal
    const key = JSON.stringify([(init?.method ?? 'GET').toUpperCase(), url, [...new Headers(init?.headers)]])
    let shared = waiting.get(key)
    if (!shared) {
      const cancel = new AbortController()
      const load = async () => {
        await env.waitOnline(cancel.signal)
        const res = await read(url, path, { ...init, signal: cancel.signal }, true)
        try { return { res, body: await res.arrayBuffer() } } catch { throw new NetworkError(NETWORK_TEXT.unreachable) }
      }
      const created: SharedRead = { users: 0, cancel, reply: load().finally(() => { if (waiting.get(key) === created) waiting.delete(key) }) }
      waiting.set(key, created)
      shared = created
    }
    const mine = shared
    mine.users++
    return new Promise((resolve, reject) => {
      const leave = () => {
        reject(abortReason(caller))
        // Only when the last asker has gone is there nobody left to load it for.
        if (--mine.users > 0) return
        if (waiting.get(key) === mine) waiting.delete(key)
        mine.cancel.abort()
      }
      caller?.addEventListener('abort', leave, { once: true })
      mine.reply.then(({ res, body }) => {
        resolve(new Response([204, 205, 304].includes(res.status) ? null : body.slice(0), { status: res.status, statusText: res.statusText, headers: res.headers }))
      }, reject).finally(() => caller?.removeEventListener('abort', leave))
    })
  }

  async function read(url: string, path: string, init: RequestInit | undefined, isShared = false): Promise<Response> {
    const caller = init?.signal
    const quiet = isBackground(path)
    for (let attempt = 0; ; attempt++) {
      if (caller?.aborted) throw abortReason(caller)
      const timer = new AbortController()
      let timedOut = false
      const forward = () => timer.abort(caller?.reason)
      const release = () => caller?.removeEventListener('abort', forward)
      caller?.addEventListener('abort', forward, { once: true })
      // Covers the wait for a reply, not the download: a large export may take as long as it needs once it starts.
      const clock = setTimeout(() => { timedOut = true; timer.abort() }, readTimeout)
      let failure: string
      let retryAfter: string | null = null
      let handedOver = false
      try {
        const res = await env.fetch(url, { ...init, signal: timer.signal })
        if (res.ok && isHtml(res)) failure = NETWORK_TEXT.blocked
        // JSON or not: our own routes also answer 503 when busy. After the last try the reply itself goes back,
        // so a route's own wording is kept.
        else if (GATEWAY.has(res.status) && !quiet && attempt < RETRY_DELAYS.length) {
          failure = NETWORK_TEXT.busy
          retryAfter = res.headers.get('retry-after')
        } else {
          const reply = await cleanFailure(res)
          handedOver = true
          // The caller must still be able to cancel the download, so its listener stays until the reply is read.
          return caller ? releaseWhenRead(reply, release) : reply
        }
      } catch (error) {
        if (caller?.aborted) throw error
        if (timedOut) throw new NetworkError(NETWORK_TEXT.timeout)
        failure = NETWORK_TEXT.unreachable
      } finally {
        clearTimeout(clock)
        if (!handedOver) release()
      }
      if (!env.isOnline() && !quiet) {
        if (!isShared) return readOnReconnect(url, path, init)
        await env.waitOnline(caller)
        attempt = -1
        continue
      }
      if (attempt >= RETRY_DELAYS.length || quiet) throw new NetworkError(failure)
      await sleep(retryDelay(attempt, retryAfter))
    }
  }

  async function write(url: string, path: string, init: RequestInit | undefined): Promise<Response> {
    const wasOnline = env.isOnline()
    let message: string
    try {
      const res = await env.fetch(url, init)
      if (!(res.ok && isHtml(res))) return await cleanFailure(res)
      message = NETWORK_TEXT.blocked
    } catch (error) {
      if (init?.signal?.aborted) throw error
      message = wasOnline ? NETWORK_TEXT.dropped : NETWORK_TEXT.offlineWrite
    }
    if (!isBackground(path)) env.emit({ type: 'write-failed', message })
    return errorResponse(503, message, 'NETWORK')
  }

  return async function safeFetch(input, init) {
    // Request objects and our own pages keep the browser's behaviour.
    if (typeof input !== 'string' && !(input instanceof URL)) return env.fetch(input, init)
    let target: URL
    try { target = new URL(String(input), env.origin) } catch { return env.fetch(input, init) }
    if (target.origin !== env.origin) {
      // Uploads and lookups on other sites: same request, but never the browser's own "Failed to fetch".
      try { return await env.fetch(input, init) } catch (error) {
        if (init?.signal?.aborted || !(error instanceof TypeError)) throw error
        throw new NetworkError(NETWORK_TEXT.unreachable)
      }
    }
    if (!target.pathname.startsWith('/api/')) return env.fetch(input, init)

    const path = target.pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    const isRead = method === 'GET' || method === 'HEAD'
    const quiet = isBackground(path)
    const id = ++nextId
    if (!quiet) env.emit({ type: 'pending', id })
    try {
      const res = isRead ? await read(String(input), path, init) : await write(String(input), path, init)
      if (isRead && !quiet) env.emit({ type: res.status >= 500 ? 'read-failed' : 'read-ok', path })
      return res
    } catch (error) {
      if (isRead && !quiet && error instanceof NetworkError) env.emit({ type: 'read-failed', path })
      throw error
    } finally {
      if (!quiet) env.emit({ type: 'settled', id })
    }
  }
}
