// WLYL Offline Attendance Service Worker

self.addEventListener('install',  () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

// Intercept attendance POST requests when offline
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method === 'POST' && url.pathname === '/api/attendance') {
    e.respondWith(handleAttendancePost(e.request))
  }
})

async function handleAttendancePost(request) {
  // Read now: once the request has been sent its body can no longer be read.
  const copy = request.clone()
  try {
    return await fetch(request)
  } catch (error) {
    try {
      const body = await copy.json()
      const entry = { id: Date.now(), body, status: 'pending', queued_at: new Date().toISOString() }
      await withQueue('readwrite', store => store.put(entry))
      await tell({ type: 'QUEUED', id: entry.id, count: (await getQueue()).length })
      return new Response(JSON.stringify({ offline: true, queued: true, id: entry.id }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      })
    } catch {
      // It could not be kept on this device, so the page must hear that it was not saved.
      throw error
    }
  }
}

// Sync when back online
self.addEventListener('sync', e => {
  if (e.tag === 'attendance-sync') {
    e.waitUntil(syncQueue())
  }
})

// Also try sync on fetch (for browsers without Background Sync)
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET') {
    e.waitUntil(syncQueue().catch(() => {}))
  }
})

// The page asks for this on reconnect and from "Retry".
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SYNC') e.waitUntil(syncQueue())
})

// One run at a time: every page load asks for a sync, and two runs would send the same attendance twice.
let running = null
function syncQueue() {
  if (!running) running = runSync().finally(() => { running = null })
  return running
}

async function runSync() {
  const queue = await getQueue()
  const results = []
  for (const entry of queue) {
    // 'terminal' = the server understood and REFUSED it (already marked by someone else, holiday,
    // outside the allowed dates…). Retrying can never succeed, so it is kept for the user to see
    // — with the reason — and never re-sent.
    if (entry.terminal) continue
    try {
      const r = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry.body),
      })
      if (r.ok) {
        entry.status = 'synced'
      } else {
        entry.status = 'failed'
        if ([400, 403, 404, 409].includes(r.status)) {
          entry.terminal = true
          const j = await r.json().catch(() => ({}))
          entry.reason = j.error || 'Rejected by the server'
        }
      }
    } catch {
      // Still offline: it stays 'pending' and goes out next time.
      break
    }
    // Entry by entry, so attendance queued during this run is never wiped.
    await withQueue('readwrite', store => (entry.status === 'synced' ? store.delete(entry.id) : store.put(entry)))
    results.push({ id: entry.id, status: entry.status })
  }
  if (results.length > 0) await tell({ type: 'SYNC_COMPLETE', results, remaining: (await getQueue()).length })
}

async function tell(message) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true })
  clients.forEach(c => c.postMessage(message))
}

function getQueue() {
  return withQueue('readonly', store => store.getAll())
}

// IndexedDB requests are not promises: wait for the transaction, then hand back the request's result.
async function withQueue(mode, work) {
  const db = await openDB()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('queue', mode)
      const request = work(tx.objectStore('queue'))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('wlyl_offline', 1)
    req.onupgradeneeded = e => {
      const db = e.target.result
      if (!db.objectStoreNames.contains('queue')) {
        db.createObjectStore('queue', { keyPath: 'id' })
      }
    }
    req.onsuccess = e => resolve(e.target.result)
    req.onerror   = e => reject(e.target.error)
  })
}
