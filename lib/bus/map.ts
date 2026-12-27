// Web Mercator maths for the stop picker (#671): the same projection OpenStreetMap's 256-pixel tiles use.
import type { LatLng } from './rules'

export const TILE = 256
export const MIN_ZOOM = 3
export const MAX_ZOOM = 19
/** Where the picker opens when nothing is set yet: India, zoomed out. */
export const DEFAULT_VIEW = { center: { lat: 21.0, lng: 78.0 }, zoom: 5 }
export const STOP_ZOOM = 17

const clampLat = (lat: number) => Math.max(-85.05112878, Math.min(85.05112878, lat))

/** A position as world pixels at a zoom level. */
export function toWorld(p: LatLng, zoom: number): { x: number; y: number } {
  const size = TILE * 2 ** zoom
  const s = Math.sin((clampLat(p.lat) * Math.PI) / 180)
  return { x: ((p.lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size }
}

/** World pixels back to a position, rounded to about a metre. */
export function fromWorld(x: number, y: number, zoom: number): LatLng {
  const size = TILE * 2 ** zoom
  const lng = (x / size) * 360 - 180
  const n = Math.PI - (2 * Math.PI * y) / size
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n))
  const round = (v: number) => Math.round(v * 1e5) / 1e5
  return { lat: round(lat), lng: round(((lng + 540) % 360) - 180) }
}

/** The tiles that cover a box of width x height centred on `center`, with each tile's offset inside the box. */
export function tilesFor(center: LatLng, zoom: number, width: number, height: number): { key: string; url: string; left: number; top: number }[] {
  const c = toWorld(center, zoom)
  const x0 = c.x - width / 2
  const y0 = c.y - height / 2
  const n = 2 ** zoom
  const out: { key: string; url: string; left: number; top: number }[] = []
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + height) / TILE); ty++) {
    if (ty < 0 || ty >= n) continue
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + width) / TILE); tx++) {
      const wx = ((tx % n) + n) % n
      out.push({ key: `${zoom}/${tx}/${ty}`, url: `https://tile.openstreetmap.org/${zoom}/${wx}/${ty}.png`, left: Math.round(tx * TILE - x0), top: Math.round(ty * TILE - y0) })
    }
  }
  return out
}

/** The position under a click at (px, py) inside a box of width x height centred on `center`. */
export function pointAt(center: LatLng, zoom: number, width: number, height: number, px: number, py: number): LatLng {
  const c = toWorld(center, zoom)
  return fromWorld(c.x - width / 2 + px, c.y - height / 2 + py, zoom)
}

/** The new centre after dragging the map by (dx, dy) pixels. */
export function panBy(center: LatLng, zoom: number, dx: number, dy: number): LatLng {
  const c = toWorld(center, zoom)
  return fromWorld(c.x - dx, c.y - dy, zoom)
}
