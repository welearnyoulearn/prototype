// Use as `.then(readJson)` in place of `.then(r => r.json())`: a refused or failed request goes to the caller's
// catch with a message that is safe to show, instead of an { error } object landing where a list was expected.
import { isTechnical, statusMessage } from './messages'

// Typed exactly like res.json(), so it drops into existing code.
export async function readJson(res: Response): ReturnType<Response['json']> {
  if (res.ok) return res.json()
  const body = await res.json().catch(() => null) as { error?: unknown } | null
  const text = typeof body?.error === 'string' ? body.error : ''
  throw new Error(isTechnical(text) ? statusMessage(res.status) : text)
}
