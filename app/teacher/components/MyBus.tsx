'use client'

// Staff portal → My bus (#663). For the staff member the school put on a route: start a trip, keep this screen open
// so the phone's position reaches parents, tick children on and off, and end the trip. Location is sent only while
// a trip runs and this screen is open.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bus, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/use-confirm'
import { DIRECTION_LABEL, SEND_EVERY_SECONDS, type Direction } from '@/lib/bus/rules'
import type { StaffRoute } from '@/lib/bus/service'

type Fix = { lat: number; lng: number; accuracy: number | null; at: number }
type WakeLockLike = { release: () => Promise<void> }

async function post(body: Record<string, unknown>): Promise<Response> {
  return fetch('/api/teacher/bus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

export default function MyBus() {
  const { confirm, ConfirmDialog } = useConfirm()
  const [routes, setRoutes] = useState<StaffRoute[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  // What the phone's location reported for the trip being tracked; set only from the location callbacks.
  const [gpsFor, setGpsFor] = useState<{ tripId: number; state: 'on' | 'denied' | 'waiting' } | null>(null)
  const [lastSent, setLastSent] = useState<Date | null>(null)
  const fix = useRef<Fix | null>(null)
  const sentAt = useRef(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])

  useEffect(() => {
    let cancelled = false
    fetch('/api/teacher/bus', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<{ routes: StaffRoute[] }> })
      .then(d => { if (!cancelled) { setRoutes(d.routes); setError('') } })
      .catch(() => { if (!cancelled) setError('Could not load your bus routes.') })
    return () => { cancelled = true }
  }, [reloadKey])

  const running = routes?.find(r => r.trip)?.trip ?? null
  const tripId = running?.id ?? null
  const geoSupported = typeof navigator !== 'undefined' && !!navigator.geolocation
  const gps: 'off' | 'waiting' | 'on' | 'denied' | 'unsupported' = tripId === null ? 'off' : !geoSupported ? 'unsupported'
    : gpsFor?.tripId === tripId ? gpsFor.state : 'waiting'

  // While a trip runs: watch the phone's position, send it every few seconds, and keep the screen awake.
  useEffect(() => {
    if (tripId === null || typeof navigator === 'undefined' || !navigator.geolocation) return
    const watch = navigator.geolocation.watchPosition(
      p => {
        fix.current = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null, at: Date.now() }
        setGpsFor({ tripId, state: 'on' })
      },
      e => setGpsFor({ tripId, state: e.code === e.PERMISSION_DENIED ? 'denied' : 'waiting' }),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
    )
    const send = async () => {
      const f = fix.current
      if (!f || f.at <= sentAt.current) return
      sentAt.current = f.at
      const res = await post({ action: 'position', tripId, lat: f.lat, lng: f.lng, accuracy: f.accuracy }).catch(() => null)
      if (res?.ok) setLastSent(new Date())
      else if (res?.status === 409) reload() // the trip was ended elsewhere
    }
    const timer = setInterval(() => { void send() }, SEND_EVERY_SECONDS * 1000)

    let lock: WakeLockLike | null = null
    const wake = async () => {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockLike> } }).wakeLock
      if (wl && document.visibilityState === 'visible') lock = await wl.request('screen').catch(() => null)
    }
    void wake()
    const onVisible = () => { if (document.visibilityState === 'visible') void wake() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      navigator.geolocation.clearWatch(watch)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release().catch(() => {})
    }
  }, [tripId, reload])

  async function act(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setError('')
    try {
      const res = await post(body)
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? String(res.status))
      after?.()
      reload()
    } catch (err) {
      setError(`That did not work: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const start = (routeId: number, direction: Direction) => act({ action: 'start', routeId, direction }, () => { sentAt.current = 0 })
  async function end(r: StaffRoute) {
    if (!r.trip) return
    const msg = r.trip.direction === 'to_school'
      ? 'Parents of the children you ticked as on the bus will hear that the bus reached school.'
      : 'Location sharing stops. Children you didn’t mark as got off stay unmarked.'
    if (!await confirm(msg, { title: 'End the trip?', confirmText: 'End trip' })) return
    await act({ action: 'end', tripId: r.trip.id })
  }
  function saveStopHere(stopId: number) {
    const f = fix.current
    if (!f) { setError('Your phone has no position yet. Wait a few seconds and try again.'); return }
    void act({ action: 'stop', stopId, lat: f.lat, lng: f.lng })
  }

  const gpsText: Record<typeof gps, string> = {
    off: '',
    waiting: 'Waiting for your phone’s location…',
    on: lastSent ? `Sharing your location. Last sent at ${lastSent.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.` : 'Location found. Sending…',
    denied: 'Location is blocked. Allow location for this site in your browser settings, then open this page again.',
    unsupported: 'This browser can’t share location. Open WLYL in Chrome on your phone.',
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5" data-testid="teacher-bus">
      {ConfirmDialog}
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold text-gray-900"><Bus className="h-5 w-5" aria-hidden="true" />My bus</h2>
        <p className="mt-1 text-sm text-gray-500">Start a trip when the bus leaves. Keep this screen open until you end the trip: if you close it or the phone sleeps, parents stop seeing the bus.</p>
      </div>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="teacher-bus-error">{error}</p>}
      {!routes && !error && <div className="h-40 animate-pulse rounded-lg bg-gray-100" role="status" aria-label="Loading" />}
      {routes && routes.length === 0 && <p className="rounded-lg border bg-white p-6 text-sm text-gray-500" data-testid="teacher-bus-empty">The school hasn’t put you on a bus route.</p>}

      {routes?.map(r => (
        <section key={r.id} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" data-testid={`teacher-bus-route-${r.id}`}>
          <p className="font-semibold text-gray-900">{r.name}{r.vehicleNo && <span className="font-normal text-gray-500"> · {r.vehicleNo}</span>}</p>
          {!r.trip ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void start(r.id, 'to_school')} disabled={busy || !!running} data-testid={`teacher-bus-route-${r.id}-start-school`}>Start trip to school</Button>
              <Button variant="outline" onClick={() => void start(r.id, 'to_home')} disabled={busy || !!running} data-testid={`teacher-bus-route-${r.id}-start-home`}>Start trip home</Button>
            </div>
          ) : (
            <>
              <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status" data-testid={`teacher-bus-route-${r.id}-gps`}>
                {DIRECTION_LABEL[r.trip.direction]} trip running. {gpsText[gps]}
              </p>
              <ul className="divide-y" data-testid={`teacher-bus-route-${r.id}-riders`}>
                {r.stops.map(st => {
                  const here = r.riders.filter(x => x.stopId === st.id)
                  return (
                    <li key={st.id} className="py-2" data-testid={`teacher-bus-stop-${st.id}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-gray-800">{st.name}{st.lat === null && <span className="font-normal text-amber-700"> · no position yet</span>}</p>
                        <Button variant="ghost" size="sm" onClick={() => saveStopHere(st.id)} disabled={busy || gps !== 'on'} data-testid={`teacher-bus-stop-${st.id}-here`}>
                          <MapPin className="mr-1 h-4 w-4" aria-hidden="true" />{st.lat === null ? 'Save this stop’s position' : 'Update position'}
                        </Button>
                      </div>
                      {here.map(c => (
                        <div key={c.studentId} className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-3" data-testid={`teacher-bus-rider-${c.studentId}`}>
                          <span className="text-sm">{c.name} <span className="text-gray-500">({c.grade}{c.section ? ` ${c.section}` : ''})</span></span>
                          <span className="flex gap-2">
                            {c.boarded ? <span className="text-sm text-emerald-700">On the bus</span>
                              : <Button size="sm" onClick={() => void act({ action: 'rider', tripId: r.trip!.id, studentId: c.studentId, kind: 'boarded' })} disabled={busy} data-testid={`teacher-bus-rider-${c.studentId}-boarded`}>Got on</Button>}
                            {r.trip!.direction === 'to_home' && (c.dropped ? <span className="text-sm text-emerald-700">Got off</span>
                              : <Button size="sm" variant="outline" onClick={() => void act({ action: 'rider', tripId: r.trip!.id, studentId: c.studentId, kind: 'dropped' })} disabled={busy} data-testid={`teacher-bus-rider-${c.studentId}-dropped`}>Got off</Button>)}
                          </span>
                        </div>
                      ))}
                    </li>
                  )
                })}
                {r.riders.filter(x => x.stopId === null).length > 0 && (
                  <li className="py-2 text-sm text-gray-600">No stop set: {r.riders.filter(x => x.stopId === null).map(x => x.name).join(', ')}</li>
                )}
              </ul>
              <Button variant="outline" onClick={() => void end(r)} disabled={busy} data-testid={`teacher-bus-route-${r.id}-end`}>End trip</Button>
            </>
          )}
        </section>
      ))}
    </div>
  )
}
