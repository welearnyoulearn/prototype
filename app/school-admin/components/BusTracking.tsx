'use client'

// School portal → Bus tracking (#663). Routes and stops, which staff member runs each route, who rides which bus,
// the buses running now, and a message to every parent on a route. The staff member starts each trip from their
// own portal (My bus), and their phone's position is what parents see.
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { ArrowDown, ArrowUp, Bus, MapPin, Pencil, Plus, Send, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/use-confirm'
import { agoLabel, DIRECTION_LABEL, isStale, mapLinkUrl, parseLatLng } from '@/lib/bus/rules'
import type { ClassRider, RouteSummary } from '@/lib/bus/service'

const MapPicker = dynamic(() => import('@/components/maps/MapPicker'), { ssr: false })

type View = { routes: RouteSummary[]; staff: { id: number; name: string; driver: boolean }[]; classes: { id: number; grade: string; section: string }[] }
type StopDraft = { id?: number; name: string; position: string }
type RouteDraft = { id?: number; name: string; vehicleNo: string; attendantId: string; stops: StopDraft[] }

const EMPTY: RouteDraft = { name: '', vehicleNo: '', attendantId: '', stops: [{ name: '', position: '' }] }
const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm'

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch('/api/school/bus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : String(res.status))
  return data
}

export default function BusTracking() {
  const { confirm, ConfirmDialog } = useConfirm()
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [draft, setDraft] = useState<RouteDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [messageFor, setMessageFor] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [classId, setClassId] = useState('')
  const [riders, setRiders] = useState<ClassRider[] | null>(null)
  const [mapFor, setMapFor] = useState<number | null>(null)
  const reload = () => setReloadKey(k => k + 1)

  useEffect(() => {
    let cancelled = false
    const load = () => fetch('/api/school/bus', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<View> })
      .then(d => { if (!cancelled) { setView(d); setError('') } })
      .catch(() => { if (!cancelled) setError('Could not load bus tracking.') })
    load()
    const timer = setInterval(load, 30_000) // keeps "last seen" fresh for running buses
    return () => { cancelled = true; clearInterval(timer) }
  }, [reloadKey])

  useEffect(() => {
    if (!classId) return
    let cancelled = false
    fetch(`/api/school/bus?class_id=${encodeURIComponent(classId)}`, { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<{ riders: ClassRider[] }> })
      .then(d => { if (!cancelled) setRiders(d.riders) })
      .catch(() => { if (!cancelled) setError('Could not load the class.') })
    return () => { cancelled = true }
  }, [classId])

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('')
    try { await fn() } catch (err) { setError(`That did not work: ${(err as Error).message}`) } finally { setBusy(false) }
  }

  function edit(r: RouteSummary) {
    setMapFor(null)
    setDraft({
      id: r.id, name: r.name, vehicleNo: r.vehicleNo ?? '', attendantId: r.attendant ? String(r.attendant.id) : '',
      stops: r.stops.map(s => ({ id: s.id, name: s.name, position: s.lat !== null && s.lng !== null ? `${s.lat}, ${s.lng}` : '' })),
    })
  }

  function saveDraft() {
    if (!draft) return
    const stops = draft.stops.filter(s => s.name.trim())
    for (const s of stops) {
      if (s.position.trim() && !parseLatLng(s.position)) { setError(`The position of ${s.name} should look like 17.38504, 78.48667`); return }
    }
    void run(async () => {
      await post({
        action: 'route', ...(draft.id ? { id: draft.id } : {}), name: draft.name, vehicleNo: draft.vehicleNo.trim() || null,
        attendantId: draft.attendantId ? Number(draft.attendantId) : null,
        stops: stops.map(s => {
          const p = s.position.trim() ? parseLatLng(s.position) : null
          return { ...(s.id ? { id: s.id } : {}), name: s.name.trim(), lat: p?.lat ?? null, lng: p?.lng ?? null }
        }),
      })
      setDraft(null); setNotice('Route saved.'); reload()
    })
  }

  async function remove(r: RouteSummary) {
    if (!await confirm(`${r.name} and its stops will be deleted, and its ${r.riders} riders taken off the bus.`, { title: 'Delete route?', confirmText: 'Delete route', destructive: true })) return
    void run(async () => { await post({ action: 'delete', id: r.id }); setNotice('Route deleted.'); reload() })
  }

  function sendMessage(routeId: number) {
    void run(async () => {
      const d = await post({ action: 'message', routeId, message })
      setNotice(`Message sent to ${String(d.parents)} parents.`); setMessage(''); setMessageFor(null)
    })
  }

  function assign(studentId: number, routeId: number | null, stopId: number | null) {
    void run(async () => {
      await post({ action: 'rider', studentId, routeId, stopId })
      setRiders(prev => prev?.map(r => r.id === studentId ? { ...r, routeId, stopId } : r) ?? null)
      reload()
    })
  }

  const moveStop = (i: number, d: -1 | 1) => { setMapFor(null); setDraft(prev => {
    if (!prev) return prev
    const stops = [...prev.stops]; const j = i + d
    if (j < 0 || j >= stops.length) return prev
    ;[stops[i], stops[j]] = [stops[j], stops[i]]
    return { ...prev, stops }
  }) }
  const setStop = (i: number, patch: Partial<StopDraft>) => setDraft(prev => prev && { ...prev, stops: prev.stops.map((s, k) => k === i ? { ...s, ...patch } : s) })
  const now = new Date()

  return (
    <div className="space-y-6" data-testid="school-bus">
      {ConfirmDialog}
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold text-gray-900"><Bus className="h-5 w-5" aria-hidden="true" />Bus tracking</h2>
        <p className="mt-1 text-sm text-gray-500">
          Add each route with its stops in order and the driver (or staff member) on the bus. Add drivers under Staff with the staff
          type <b>Bus driver</b>: their login opens only <b>My bus</b>, where they start each trip and keep the screen open. Parents of
          children on the route then see the bus on a map, the driver’s name and phone, and get alerts.
        </p>
      </div>

      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="school-bus-error">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" data-testid="school-bus-notice">{notice}</p>}
      {!view && !error && <div className="h-40 animate-pulse rounded-lg bg-gray-100" role="status" aria-label="Loading" />}

      {view && !draft && (
        <Button onClick={() => setDraft(EMPTY)} data-testid="school-bus-add-route"><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Add a route</Button>
      )}

      {draft && view && (
        <section className="space-y-4 rounded-lg border border-indigo-200 bg-white p-4" data-testid="school-bus-route-form">
          <h3 className="font-semibold text-gray-900">{draft.id ? 'Edit route' : 'New route'}</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">Route name
              <input className={input} value={draft.name} maxLength={80} onChange={e => setDraft({ ...draft, name: e.target.value })} data-testid="school-bus-route-name" />
            </label>
            <label className="text-sm">Vehicle number
              <input className={input} value={draft.vehicleNo} maxLength={30} onChange={e => setDraft({ ...draft, vehicleNo: e.target.value })} data-testid="school-bus-route-vehicle" />
            </label>
            <label className="text-sm">Staff member on the bus
              <select className={input} value={draft.attendantId} onChange={e => setDraft({ ...draft, attendantId: e.target.value })} data-testid="school-bus-route-staff">
                <option value="">Not set yet</option>
                {view.staff.map(s => <option key={s.id} value={s.id}>{s.name}{s.driver ? ' (bus driver)' : ''}</option>)}
              </select>
            </label>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-700">Stops, in the order the bus reaches them in the morning</p>
            <p className="text-xs text-gray-500">
              Tap <b>Map</b> to place a stop on the map, or paste a position from a map app as “17.38504, 78.48667”. You can also leave it
              empty and the driver can save it while standing at the stop. Without a position, parents at that stop get no “bus is near”
              alert or time estimate.
            </p>
            {draft.stops.map((s, i) => (
              <div key={s.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2" data-testid={`school-bus-stop-${i}`}>
                <span className="w-6 text-sm text-gray-500">{i + 1}.</span>
                <input className={`${input} max-w-xs`} placeholder="Stop name" aria-label={`Stop ${i + 1} name`} value={s.name} maxLength={80}
                  onChange={e => setStop(i, { name: e.target.value })} data-testid={`school-bus-stop-${i}-name`} />
                <input className={`${input} max-w-xs`} placeholder="Position (optional)" aria-label={`Stop ${i + 1} position`} value={s.position}
                  onChange={e => setStop(i, { position: e.target.value })} data-testid={`school-bus-stop-${i}-position`} />
                <Button variant={mapFor === i ? 'default' : 'outline'} size="sm" aria-expanded={mapFor === i} onClick={() => setMapFor(mapFor === i ? null : i)} data-testid={`school-bus-stop-${i}-map`}>
                  <MapPin className="mr-1 h-4 w-4" aria-hidden="true" />Map
                </Button>
                <Button variant="ghost" size="sm" aria-label="Move up" onClick={() => moveStop(i, -1)} disabled={i === 0} data-testid={`school-bus-stop-${i}-up`}><ArrowUp className="h-4 w-4" /></Button>
                <Button variant="ghost" size="sm" aria-label="Move down" onClick={() => moveStop(i, 1)} disabled={i === draft.stops.length - 1} data-testid={`school-bus-stop-${i}-down`}><ArrowDown className="h-4 w-4" /></Button>
                <Button variant="ghost" size="sm" aria-label="Remove stop" onClick={() => { setMapFor(null); setDraft({ ...draft, stops: draft.stops.filter((_, k) => k !== i) }) }} data-testid={`school-bus-stop-${i}-remove`}><X className="h-4 w-4" /></Button>
                {mapFor === i && (
                  <div className="basis-full pl-8">
                    <MapPicker
                      label={`Map for stop ${i + 1}${s.name ? `, ${s.name}` : ''}`} testId={`school-bus-stop-${i}-picker`}
                      value={parseLatLng(s.position)}
                      near={draft.stops.slice(0, i).map(x => parseLatLng(x.position)).filter(Boolean).pop() ?? null}
                      onChange={p => setStop(i, { position: `${p.lat}, ${p.lng}` })}
                    />
                  </div>
                )}
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setDraft({ ...draft, stops: [...draft.stops, { name: '', position: '' }] })} data-testid="school-bus-add-stop">
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />Add a stop
            </Button>
          </div>
          <div className="flex gap-2">
            <Button onClick={saveDraft} disabled={busy || !draft.name.trim()} data-testid="school-bus-route-save">Save route</Button>
            <Button variant="outline" onClick={() => setDraft(null)} data-testid="school-bus-route-cancel">Cancel</Button>
          </div>
        </section>
      )}

      {view && view.routes.length === 0 && !draft && (
        <p className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-500" data-testid="school-bus-empty">No routes yet. Add your first route to start.</p>
      )}

      {view && view.routes.map(r => (
        <section key={r.id} className="rounded-lg border border-gray-200 bg-white p-4" data-testid={`school-bus-route-${r.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-gray-900">{r.name}{r.vehicleNo && <span className="font-normal text-gray-500"> · {r.vehicleNo}</span>}</p>
              <p className="text-sm text-gray-600">{r.attendant ? `On the bus: ${r.attendant.name}` : 'No staff member set, so no one can start a trip.'} · {r.riders} riders</p>
              <p className="mt-1 text-xs text-gray-500">{r.stops.map(s => s.lat === null ? `${s.name} (no position)` : s.name).join(' → ') || 'No stops yet'}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => edit(r)} data-testid={`school-bus-route-${r.id}-edit`}><Pencil className="mr-1 h-4 w-4" aria-hidden="true" />Edit</Button>
              <Button variant="outline" size="sm" onClick={() => { setMessageFor(r.id); setMessage('') }} data-testid={`school-bus-route-${r.id}-message`}><Send className="mr-1 h-4 w-4" aria-hidden="true" />Message parents</Button>
              <Button variant="ghost" size="sm" aria-label={`Delete ${r.name}`} onClick={() => void remove(r)} data-testid={`school-bus-route-${r.id}-delete`}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </div>
          {r.trip ? (
            <p className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid={`school-bus-route-${r.id}-trip`}>
              Running now: {DIRECTION_LABEL[r.trip.direction].toLowerCase()}, started {agoLabel(new Date(r.trip.startedAt), now)}.{' '}
              {r.trip.lastAt && r.trip.lat !== null && r.trip.lng !== null
                ? <>Last seen {agoLabel(new Date(r.trip.lastAt), now)}{isStale(new Date(r.trip.lastAt), now) && ' (the phone may be out of signal or the screen closed)'}.{' '}
                    <a className="underline" href={mapLinkUrl({ lat: r.trip.lat, lng: r.trip.lng })} target="_blank" rel="noopener noreferrer" data-testid={`school-bus-route-${r.id}-map`}>Open the map</a></>
                : 'No position from the phone yet.'}
            </p>
          ) : <p className="mt-3 text-sm text-gray-500">Not running.</p>}
          {messageFor === r.id && (
            <div className="mt-3 space-y-2" data-testid={`school-bus-route-${r.id}-message-form`}>
              <label className="block text-sm">Message to every parent on {r.name}
                <textarea className={input} rows={2} maxLength={300} value={message} onChange={e => setMessage(e.target.value)} placeholder="The bus is about 20 minutes late this morning." data-testid={`school-bus-route-${r.id}-message-text`} />
              </label>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => sendMessage(r.id)} disabled={busy || !message.trim()} data-testid={`school-bus-route-${r.id}-message-send`}>Send to parents</Button>
                <Button size="sm" variant="outline" onClick={() => setMessageFor(null)} data-testid={`school-bus-route-${r.id}-message-cancel`}>Cancel</Button>
              </div>
            </div>
          )}
        </section>
      ))}

      {view && view.routes.length > 0 && (
        <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" data-testid="school-bus-riders">
          <h3 className="font-semibold text-gray-900">Who rides which bus</h3>
          <label className="block max-w-xs text-sm">Class
            <select className={input} value={classId} onChange={e => { setClassId(e.target.value); setRiders(null) }} data-testid="school-bus-riders-class">
              <option value="">Pick a class</option>
              {view.classes.map(c => <option key={c.id} value={c.id}>Class {c.grade} {c.section}</option>)}
            </select>
          </label>
          {classId && !riders && <div className="h-20 animate-pulse rounded-lg bg-gray-100" role="status" aria-label="Loading" />}
          {riders && riders.length === 0 && <p className="text-sm text-gray-500">No students in this class.</p>}
          {riders && riders.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="school-bus-riders-table">
                <thead className="text-left text-gray-600"><tr><th scope="col" className="p-2">Student</th><th scope="col" className="p-2">Route</th><th scope="col" className="p-2">Stop</th></tr></thead>
                <tbody>
                  {riders.map(s => {
                    const route = view.routes.find(r => r.id === s.routeId)
                    return (
                      <tr key={s.id} className="border-t" data-testid={`school-bus-rider-${s.id}`}>
                        <td className="p-2">{s.roll ? `${s.roll}. ` : ''}{s.name}</td>
                        <td className="p-2">
                          <select className={input} aria-label={`Route for ${s.name}`} value={s.routeId ?? ''} disabled={busy}
                            onChange={e => assign(s.id, e.target.value ? Number(e.target.value) : null, null)} data-testid={`school-bus-rider-${s.id}-route`}>
                            <option value="">Doesn’t take the bus</option>
                            {view.routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </select>
                        </td>
                        <td className="p-2">
                          <select className={input} aria-label={`Stop for ${s.name}`} value={s.stopId ?? ''} disabled={busy || !route}
                            onChange={e => assign(s.id, s.routeId, e.target.value ? Number(e.target.value) : null)} data-testid={`school-bus-rider-${s.id}-stop`}>
                            <option value="">Pick a stop</option>
                            {route?.stops.map(st => <option key={st.id} value={st.id}>{st.name}</option>)}
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
