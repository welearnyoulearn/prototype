'use client'

// Bus tracking (#663), parent side: the child's route and stop and, while a trip runs, where the bus was last seen on
// a map and roughly how long until it reaches the stop. Nothing is shown between trips except today's events.
import { useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import { agoLabel, DIRECTION_LABEL, mapEmbedUrl, mapLinkUrl } from '@/lib/bus/rules'
import type { ParentBus as ParentBusView } from '@/lib/bus/service'

type Data = { enabled: false } | ({ enabled: true } & ParentBusView)

const EVENT_LABEL = { near: 'The bus was near the stop', boarded: 'Got on the bus', dropped: 'Got off the bus' } as const
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

export default function ParentBus({ studentId, studentName }: { studentId: number; studentName: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [problem, setProblem] = useState('')
  const [now, setNow] = useState(() => new Date())
  const running = data?.enabled ? !!data.trip : false

  useEffect(() => {
    let cancelled = false
    const load = () => fetch(`/api/parent/bus?student_id=${studentId}`, { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Data> })
      .then(d => { if (!cancelled) { setData(d); setProblem(''); setNow(new Date()) } })
      .catch(() => { if (!cancelled) setProblem('Could not load the bus. Please try again.') })
    void load()
    // Every 15 seconds while the bus is running; every minute otherwise, to notice when a trip starts.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, running ? 15_000 : 60_000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [studentId, running])

  if (problem && !data) return <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{problem}</p>
  if (!data) return <Loading />
  if (!data.enabled) return <p className="text-sm text-gray-600">Bus tracking isn’t switched on for this school.</p>
  if (!data.route) return <p className="text-sm text-gray-600" data-testid="parent-bus-no-route">{studentName} isn’t on a school bus route. If {studentName} takes the bus, please tell the school.</p>

  const trip = data.trip
  const pos = trip && trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="parent-bus">
      <div>
        <h2 className="text-xl font-bold text-gray-900">{studentName}’s bus</h2>
        <p className="text-sm text-gray-600">
          {data.route.name}{data.route.vehicleNo && ` · ${data.route.vehicleNo}`}{data.stop ? ` · stop: ${data.stop.name}` : ' · no stop set yet'}
        </p>
      </div>
      {data.driver && (
        <p className="rounded-2xl border bg-white p-4 text-sm text-gray-700" data-testid="parent-bus-driver">
          On the bus: <b>{data.driver.name}</b>
          {data.driver.phone && <> · <a className="text-indigo-700 underline" href={`tel:${data.driver.phone.replace(/[^\d+]/g, '')}`} data-testid="parent-bus-driver-phone">{data.driver.phone}</a></>}
        </p>
      )}
      {problem && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{problem}</p>}

      {!trip && <p className="rounded-2xl border bg-white p-4 text-sm text-gray-600" data-testid="parent-bus-not-running">The bus isn’t running now. You’ll see it here, and get alerts, as soon as the next trip starts.</p>}

      {trip && (
        <section className="space-y-3 rounded-2xl border bg-white p-4" data-testid="parent-bus-trip">
          <p className="font-semibold text-gray-900">
            {DIRECTION_LABEL[trip.direction]} trip running
            {trip.minutes !== null && <span data-testid="parent-bus-eta"> · about {trip.minutes} min from {data.stop?.name}</span>}
          </p>
          {pos && trip.lastAt ? (
            <>
              <p className={`text-sm ${trip.stale ? 'text-amber-800' : 'text-gray-600'}`} data-testid="parent-bus-last-seen">
                Last seen {agoLabel(new Date(trip.lastAt), now)}.
                {trip.stale && ' The bus phone may be out of signal, so the bus may be further along.'}
              </p>
              <iframe
                title={`Where ${studentName}’s bus is`} src={mapEmbedUrl(pos)} className="h-72 w-full rounded-xl border" loading="lazy"
                referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" data-testid="parent-bus-map"
              />
              <a className="text-sm text-indigo-700 underline" href={mapLinkUrl(pos)} target="_blank" rel="noopener noreferrer" data-testid="parent-bus-map-link">Open a bigger map</a>
            </>
          ) : <p className="text-sm text-gray-600">Waiting for the bus’s location.</p>}
          {data.stop && !data.stop.hasPosition && <p className="text-xs text-gray-500">The school hasn’t marked where your stop is yet, so there’s no time estimate or “near” alert.</p>}
          <p className="text-xs text-gray-500">Times are rough, from the distance to your stop. Traffic can change them.</p>
        </section>
      )}

      {data.today.length > 0 && (
        <section className="rounded-2xl border bg-white p-4" data-testid="parent-bus-today">
          <h3 className="font-semibold text-gray-900">Today</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {data.today.map(e => <li key={`${e.kind}-${e.at}`}>{time(e.at)}: {EVENT_LABEL[e.kind]}</li>)}
          </ul>
        </section>
      )}
    </div>
  )
}
