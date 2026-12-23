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

/** Turns HTML error pages and technical server text into JSON with a plain message. Other replies pass untouched. */
export async function cleanFailure(res: Response): Promise<Response> {
  if (res.ok || (res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect') return res
  if (!isJson(res)) return errorResponse(res.status, statusMessage(res.status), `HTTP_${res.status}`)
  if (res.status < 500) return res
  const body: unknown = await res.clone().json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return errorResponse(res.status, statusMessage(res.status), `HTTP_${res.status}`)
  const fields = body as Record<string, unknown>
  if (typeof fields.error === 'string' && !isTechnical(fields.error)) return res
  return errorResponse(res.status, statusMessage(res.status), typeof fields.code === 'string' ? fields.code : `HTTP_${res.status}`, fields)
}

export function createSafeFetch(env: SafeFetchEnv): typeof fetch {
  const sleep = env.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)))
  const readTimeout = env.readTimeoutMs ?? 90_000
  // One waiter per address: a poll that ticks for an hour offline must not send sixty requests on reconnect.
  const waiting = new Map<string, AbortController>()
  let nextId = 0

  async function waitForConnection(url: string, signal?: AbortSignal | null) {
    waiting.get(url)?.abort()
    const mine = new AbortController()
    waiting.set(url, mine)
    const forward = () => mine.abort()
    signal?.addEventListener('abort', forward)
    try {
      await env.waitOnline(mine.signal)
    } finally {
      signal?.removeEventListener('abort', forward)
      if (waiting.get(url) === mine) waiting.delete(url)
    }
  }

  async function read(url: string, path: string, init: RequestInit | undefined): Promise<Response> {
    const caller = init?.signal
    for (let attempt = 0; ; attempt++) {
      const timer = new AbortController()
      let timedOut = false
      const forward = () => timer.abort(caller?.reason)
      if (caller?.aborted) forward()
      caller?.addEventListener('abort', forward)
      // Covers the wait for a reply, not the download: a large export may take as long as it needs once it starts.
      const clock = setTimeout(() => { timedOut = true; timer.abort() }, readTimeout)
      let failure: string
      try {
        const res = await env.fetch(url, { ...init, signal: timer.signal })
        if (res.ok && isHtml(res)) failure = NETWORK_TEXT.blocked
        else if (GATEWAY.has(res.status) && !isJson(res) && attempt < RETRY_DELAYS.length) failure = NETWORK_TEXT.busy
        else return await cleanFailure(res)
      } catch (error) {
        if (caller?.aborted) throw error
        if (timedOut) throw new NetworkError(NETWORK_TEXT.timeout)
        failure = NETWORK_TEXT.unreachable
      } finally {
        clearTimeout(clock)
        // The caller must still be able to cancel the download, so its listener stays until the page drops it.
      }
      if (!env.isOnline() && !isBackground(path)) {
        try { await waitForConnection(url, caller) } catch {
          if (caller?.aborted) throw caller.reason ?? new DOMException('Aborted', 'AbortError')
          throw new NetworkError(NETWORK_TEXT.unreachable)
        }
        attempt = -1
        continue
      }
      if (attempt >= RETRY_DELAYS.length || isBackground(path)) throw new NetworkError(failure)
      await sleep(RETRY_DELAYS[attempt])
      if (caller?.aborted) throw caller.reason ?? new DOMException('Aborted', 'AbortError')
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
