'use client'

// A small map to place a point by tapping it (#671), drawn from OpenStreetMap tiles with no map library.
// Drag to move, use + and − to zoom, tap to set the point. "Use where I am" centres on the phone's position.
import { useEffect, useRef, useState } from 'react'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import { DEFAULT_VIEW, MAX_ZOOM, MIN_ZOOM, panBy, pointAt, STOP_ZOOM, tilesFor, toWorld } from '@/lib/bus/map'
import type { LatLng } from '@/lib/bus/rules'

const HEIGHT = 300

export default function MapPicker({ value, near, onChange, label, testId }: {
  value: LatLng | null
  /** Where to open when no point is set yet, such as the previous stop. */
  near?: LatLng | null
  onChange: (p: LatLng) => void
  label: string
  testId: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [center, setCenter] = useState<LatLng>(value ?? near ?? DEFAULT_VIEW.center)
  const [zoom, setZoom] = useState(value || near ? STOP_ZOOM : DEFAULT_VIEW.zoom)
  const drag = useRef<{ x: number; y: number; moved: boolean; center: LatLng } | null>(null)
  const [locating, setLocating] = useState(false)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 600))
    ro.observe(el)
    setWidth(el.clientWidth || 600)
    return () => ro.disconnect()
  }, [])

  const tiles = tilesFor(center, zoom, width, HEIGHT)
  const marker = value ? (() => { const c = toWorld(center, zoom); const m = toWorld(value, zoom); return { left: m.x - c.x + width / 2, top: m.y - c.y + HEIGHT / 2 } })() : null

  function down(e: React.PointerEvent) {
    drag.current = { x: e.clientX, y: e.clientY, moved: false, center }
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
  }
  function move(e: React.PointerEvent) {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 5) return
    d.moved = true
    setCenter(panBy(d.center, zoom, dx, dy))
  }
  function up(e: React.PointerEvent) {
    const d = drag.current
    drag.current = null
    if (!d || d.moved || !box.current) return
    const r = box.current.getBoundingClientRect()
    onChange(pointAt(center, zoom, width, HEIGHT, e.clientX - r.left, e.clientY - r.top))
  }
  function locate() {
    if (!navigator.geolocation) { setProblem('This browser can’t share its location.'); return }
    setLocating(true); setProblem('')
    navigator.geolocation.getCurrentPosition(
      p => { setCenter({ lat: p.coords.latitude, lng: p.coords.longitude }); setZoom(STOP_ZOOM); setLocating(false) },
      () => { setProblem('Could not get your location. You can move the map by hand.'); setLocating(false) },
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }

  return (
    <div className="space-y-1" data-testid={testId}>
      <div
        ref={box} role="application" aria-label={label}
        className="relative w-full cursor-crosshair touch-none select-none overflow-hidden rounded-lg border border-gray-300 bg-gray-100"
        style={{ height: HEIGHT }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null }}
      >
        {tiles.map(t => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={t.key} src={t.url} alt="" draggable={false} width={256} height={256} className="pointer-events-none absolute max-w-none" style={{ left: t.left, top: t.top }} />
        ))}
        {marker && (
          <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-full text-3xl leading-none" style={{ left: marker.left, top: marker.top }} aria-hidden="true">📍</span>
        )}
        <div className="absolute right-2 top-2 flex flex-col gap-1" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
          <button type="button" aria-label="Zoom in" className="rounded bg-white p-1.5 shadow" onClick={() => setZoom(z => Math.min(MAX_ZOOM, z + 1))} data-testid={`${testId}-zoom-in`}><Plus className="h-4 w-4" /></button>
          <button type="button" aria-label="Zoom out" className="rounded bg-white p-1.5 shadow" onClick={() => setZoom(z => Math.max(MIN_ZOOM, z - 1))} data-testid={`${testId}-zoom-out`}><Minus className="h-4 w-4" /></button>
          <button type="button" aria-label="Use where I am" className="rounded bg-white p-1.5 shadow" onClick={locate} disabled={locating} data-testid={`${testId}-locate`}><LocateFixed className="h-4 w-4" /></button>
        </div>
        <span className="pointer-events-none absolute bottom-0 right-0 bg-white/80 px-1 text-[10px] text-gray-700">© OpenStreetMap contributors</span>
      </div>
      <p className="text-xs text-gray-500">
        {value ? `Set at ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}. Tap again to move it.` : 'Drag the map to the stop, zoom in, and tap the exact spot.'}
      </p>
      {problem && <p className="text-xs text-amber-800" role="alert">{problem}</p>}
    </div>
  )
}
