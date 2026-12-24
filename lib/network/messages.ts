// Plain-language text for every connection and server failure. One place, so no screen shows raw technical text.
export const NETWORK_TEXT = {
  offlineWrite: 'You are offline, so this was not saved. Please try again when your internet is back.',
  dropped: 'The connection dropped before we got a reply. Please check whether it was saved before trying again.',
  unreachable: 'We could not reach the server. Please check your internet and try again.',
  timeout: 'This is taking too long. Your internet may be slow. Please try again.',
  blocked: 'Your Wi-Fi is blocking the connection. It may need you to sign in to the network first.',
  server: 'Something went wrong on our side. Please try again in a moment.',
  busy: 'The server is busy right now. Please try again in a minute.',
} as const

export function statusMessage(status: number): string {
  if (status === 401) return 'Your session has ended. Please sign in again.'
  if (status === 403) return 'You do not have access to this.'
  if (status === 404) return 'We could not find what you were looking for.'
  if (status === 408 || status === 504) return NETWORK_TEXT.timeout
  if (status === 413) return 'This file is too large. Please choose a smaller one.'
  if (status === 429) return 'Too many tries. Please wait a minute and try again.'
  if (status === 502 || status === 503) return NETWORK_TEXT.busy
  if (status >= 500) return NETWORK_TEXT.server
  return 'That did not work. Please check and try again.'
}

// Database, runtime and framework wording that means nothing to a school. Only ever tested against 5xx replies.
const TECHNICAL = /internal server error|unexpected (token|end)|violates|duplicate key|relation "|column "|syntax error|deadlock|statement timeout|timeout exceeded|connection (terminated|timeout)|too many clients|max clients|E(CONN|TIMEDOUT|NOTFOUND|AI_AGAIN|PIPE)|cannot read propert|is not (a function|defined|iterable)|undefined|invalid input syntax|getaddrinfo|unknown error|permission denied for|password authentication|prepared statement|SQLSTATE|self.signed certificate|fetch failed|socket hang up|cannot destructure|ENOENT|EACCES|\bat .+:\d+:\d+|^\s*(server )?error\s*$/i
// Setting names such as GROQ_API_KEY. Case matters here, so it cannot be part of the pattern above.
const SETTING_NAME = /\b[A-Z][A-Z0-9]*(_[A-Z0-9]+)+\b/
export const isTechnical = (text: string) => !text.trim() || TECHNICAL.test(text) || SETTING_NAME.test(text)
