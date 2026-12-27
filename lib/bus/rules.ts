// Bus tracking rules (#663). Pure: no database, so the server, the portals and the tests read the same numbers.

/** A trip that nobody ended stops counting as running after this long. */
export const MAX_TRIP_HOURS = 4
/** Positions older than this are deleted. Only the latest position of a trip is kept on the trip itself. */
export const KEEP_POSITIONS_DAYS = 7
/** Parents hear that the bus is near when it comes this close to their child's stop. */
export const NEAR_METERS = 500
/** A position older than this is shown as "last seen", with a note that the phone may be out of signal. */
export const STALE_SECONDS = 120
/** The phone sends a new position at most this often. */
export const SEND_EVERY_SECONDS = 15
/** A position less accurate than this is ignored. */
export const MAX_ACCURACY_METERS = 300
/** Rough figures for the time until the bus reaches a stop: town roads are longer than a straight line. */
export const ROAD_FACTOR = 1.3
export const AVERAGE_KMH = 20

export const DIRECTIONS = ['to_school', 'to_home'] as const
export type Direction = (typeof DIRECTIONS)[number]
export const DIRECTION_LABEL: Record<Direction, string> = { to_school: 'To school', to_home: 'To home' }

export type LatLng = { lat: number; lng: number }

export function isLatLng(v: { lat: unknown; lng: unknown }): v is LatLng {
  return typeof v.lat === 'number' && typeof v.lng === 'number' && Number.isFinite(v.lat) && Number.isFinite(v.lng)
    && v.lat >= -90 && v.lat <= 90 && v.lng >= -180 && v.lng <= 180 && !(v.lat === 0 && v.lng === 0)
}

/** Straight-line distance in metres. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371000
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Rough minutes for the bus to cover a straight-line distance by road; at least 1. */
export function etaMinutes(meters: number): number {
  return Math.max(1, Math.round((meters * ROAD_FACTOR) / ((AVERAGE_KMH * 1000) / 60)))
}

/** Whether a trip started at `startedAt` still counts as running at `now`. */
export function tripRunning(startedAt: Date, endedAt: Date | null, now: Date): boolean {
  return endedAt === null && now.getTime() - startedAt.getTime() < MAX_TRIP_HOURS * 3600_000
}

export function isStale(lastAt: Date | null, now: Date): boolean {
  return !lastAt || now.getTime() - lastAt.getTime() > STALE_SECONDS * 1000
}

/** "just now", "3 min ago", "1 h 5 min ago" */
export function agoLabel(at: Date, now: Date): string {
  const min = Math.floor((now.getTime() - at.getTime()) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  return `${h} h ${min % 60} min ago`
}

/** OpenStreetMap's own embeddable map with a marker: no map library or key needed. */
export function mapEmbedUrl(p: LatLng): string {
  const d = 0.008
  const bbox = [p.lng - d, p.lat - d / 1.5, p.lng + d, p.lat + d / 1.5].map(n => n.toFixed(5)).join(',')
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`
}
export function mapLinkUrl(p: LatLng): string {
  return `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(5)}&mlon=${p.lng.toFixed(5)}#map=16/${p.lat.toFixed(5)}/${p.lng.toFixed(5)}`
}

/** Stops still worth a "near" alert: have a position, are within NEAR_METERS, and haven't had one this trip. */
export function stopsNowNear<T extends { id: number; lat: number | null; lng: number | null }>(stops: readonly T[], bus: LatLng, alreadyNear: ReadonlySet<number>): T[] {
  return stops.filter(s => s.lat !== null && s.lng !== null && !alreadyNear.has(s.id) && distanceMeters(bus, { lat: s.lat, lng: s.lng }) <= NEAR_METERS)
}

/** Parse "17.38504, 78.48667" (as copied from a map app) into a position. */
export function parseLatLng(text: string): LatLng | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/)
  if (!m) return null
  const p = { lat: Number(m[1]), lng: Number(m[2]) }
  return isLatLng(p) ? p : null
}
