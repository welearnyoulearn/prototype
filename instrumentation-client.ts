// Runs in the browser before any screen loads: puts every /api/ call behind lib/network/safeFetch.
import { toast } from 'sonner'
import { createSafeFetch } from '@/lib/network/safeFetch'
import { recordNetworkEvent } from '@/lib/network/status'
import { reloadForUpdate } from '@/lib/network/staleBuild'

function waitOnline(signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      window.removeEventListener('online', check)
      signal?.removeEventListener('abort', cancel)
      clearInterval(poll)
    }
    const check = () => { if (navigator.onLine) { stop(); resolve() } }
    const cancel = () => { stop(); reject(new DOMException('Aborted', 'AbortError')) }
    // Some phones never fire "online" after waking up, so look now and then as well.
    const poll = setInterval(check, 3_000)
    window.addEventListener('online', check)
    if (signal?.aborted) cancel()
    else signal?.addEventListener('abort', cancel)
  })
}

try {
  window.fetch = createSafeFetch({
    fetch: window.fetch.bind(window),
    origin: window.location.origin,
    isOnline: () => navigator.onLine,
    waitOnline,
    emit: event => {
      recordNetworkEvent(event)
      // One id: several failed saves show one message, not a pile of them.
      if (event.type === 'write-failed') toast.error(event.message, { id: 'network-write-failed', duration: 8_000 })
    },
  })
  window.addEventListener('unhandledrejection', e => { if (reloadForUpdate(e.reason)) e.preventDefault() })
} catch (error) {
  console.error('[network] could not start request handling:', error)
}
