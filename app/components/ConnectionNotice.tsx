'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useNetworkStatus } from '@/lib/network/status'

const BACK_ONLINE_MS = 3_000

// Screens with their own bar at the bottom (Save attendance) sit on top of this one: see --connection-bar.
function shareHeight(bar: HTMLDivElement | null) {
  if (!bar) return
  const root = document.documentElement.style
  const observer = new ResizeObserver(() => root.setProperty('--connection-bar', `${bar.offsetHeight}px`))
  observer.observe(bar)
  return () => { observer.disconnect(); root.removeProperty('--connection-bar') }
}

// One slim bar for the whole site. It never covers the screen: people keep reading, and what they typed stays put.
export default function ConnectionNotice() {
  const { offline, slow, failed, pageError, setOffline, clearFailed } = useNetworkStatus()
  const [backOnline, setBackOnline] = useState(false)
  const pathname = usePathname()
  const wasOffline = useRef(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const sync = () => {
      const now = !navigator.onLine
      setOffline(now)
      clearTimeout(timer)
      if (now) setBackOnline(false)
      else if (wasOffline.current) {
        setBackOnline(true)
        timer = setTimeout(() => setBackOnline(false), BACK_ONLINE_MS)
      }
      wasOffline.current = now
    }
    sync()
    window.addEventListener('offline', sync)
    window.addEventListener('online', sync)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('offline', sync)
      window.removeEventListener('online', sync)
    }
  }, [setOffline])

  // A failure on the last page says nothing about this one.
  useEffect(() => clearFailed, [pathname, clearFailed])

  const notice = offline
    ? { id: 'offline', tone: 'bg-slate-900 text-white', text: 'You are offline. This page will catch up when your internet is back.' }
    : backOnline
      ? { id: 'back-online', tone: 'bg-green-700 text-white', text: 'You are back online.' }
      : failed.length > 0 && !pageError
        ? { id: 'load-failed', tone: 'bg-amber-100 text-amber-950 border-t border-amber-300', text: 'Some information on this page could not be loaded.' }
        : slow
          ? { id: 'slow', tone: 'bg-slate-900 text-white', text: 'Your internet looks slow. Still working on it…' }
          : null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[95]" role="status" aria-live="polite">
      {notice && (
        <div ref={shareHeight} data-testid={`connection-${notice.id}`} className={`pointer-events-auto flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2.5 text-center text-sm font-medium shadow-lg ${notice.tone}`}
          style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}>
          <span>{notice.text}</span>
          {notice.id === 'load-failed' && (
            <span className="flex gap-4">
              <button type="button" data-testid="connection-reload" onClick={() => window.location.reload()} className="min-h-8 font-semibold underline underline-offset-2">Reload page</button>
              <button type="button" data-testid="connection-dismiss" onClick={clearFailed} className="min-h-8 underline underline-offset-2">Dismiss</button>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
