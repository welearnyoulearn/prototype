import { create } from 'zustand'
import type { NetworkEvent } from './safeFetch'

// A request still running after this long earns the "slow connection" notice.
export const SLOW_AFTER_MS = 8_000

type NetworkStatus = {
  offline: boolean
  slow: boolean
  /** Addresses on this page that failed to load and have not loaded since. */
  failed: string[]
  /** A full-page error is showing, which already says what the notice would. */
  pageError: boolean
  setOffline: (offline: boolean) => void
  clearFailed: () => void
}

export const useNetworkStatus = create<NetworkStatus>()(set => ({
  offline: false,
  slow: false,
  failed: [],
  pageError: false,
  setOffline: offline => set({ offline }),
  clearFailed: () => set({ failed: [] }),
}))

const timers = new Map<number, ReturnType<typeof setTimeout>>()
const slowIds = new Set<number>()

export function recordNetworkEvent(event: NetworkEvent): void {
  const { getState, setState } = useNetworkStatus
  if (event.type === 'pending') {
    timers.set(event.id, setTimeout(() => { slowIds.add(event.id); setState({ slow: true }) }, SLOW_AFTER_MS))
  } else if (event.type === 'settled') {
    clearTimeout(timers.get(event.id))
    timers.delete(event.id)
    if (slowIds.delete(event.id) && slowIds.size === 0) setState({ slow: false })
  } else if (event.type === 'read-failed') {
    if (!getState().failed.includes(event.path)) setState({ failed: [...getState().failed, event.path] })
  } else if (event.type === 'read-ok') {
    if (getState().failed.includes(event.path)) setState({ failed: getState().failed.filter(p => p !== event.path) })
  }
}
