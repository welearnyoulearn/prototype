import type { GameStorage } from './types'

/**
 * `WlylGameProps.storage`: one JSON object per game in localStorage at `wlyl-games:<gameKey>`. Writes are serialised
 * (read-modify-write can't lose an update). Private mode / full storage fail quietly: the game just forgets.
 */
export function createGameStorage(gameKey: string): GameStorage {
  const key = `wlyl-games:${gameKey}`
  let chain: Promise<unknown> = Promise.resolve()
  const queue = <T,>(fn: () => T): Promise<T> => {
    const next = chain.then(fn, fn)
    chain = next.catch(() => {})
    return next
  }
  const read = (): Record<string, unknown> => {
    try {
      const o: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
      return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  const write = (o: Record<string, unknown>) => {
    try {
      localStorage.setItem(key, JSON.stringify(o))
    } catch {
      // storage full or blocked: nothing to do
    }
  }
  return {
    get: <T,>(k: string, fallback: T) => queue(() => {
      const o = read()
      return k in o ? (o[k] as T) : fallback
    }),
    set: (k, value) => queue(() => write({ ...read(), [k]: value })),
    remove: (k) => queue(() => {
      const o = read()
      delete o[k]
      write(o)
    }),
    clear: () => queue(() => {
      try { localStorage.removeItem(key) } catch { /* blocked */ }
    }),
  }
}
