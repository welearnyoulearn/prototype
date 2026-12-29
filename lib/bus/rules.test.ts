import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agoLabel, distanceMeters, etaMinutes, isLatLng, isStale, mapEmbedUrl, parseLatLng, stopsNowNear, tripRunning } from './rules'

test('distance between two points is about right', () => {
  // 0.054 degrees of latitude apart: about 6 km.
  const d = distanceMeters({ lat: 17.3616, lng: 78.4747 }, { lat: 17.4156, lng: 78.4747 })
  assert.ok(d > 5900 && d < 6100, String(d))
  assert.equal(distanceMeters({ lat: 17.4, lng: 78.4 }, { lat: 17.4, lng: 78.4 }), 0)
})

test('time to the stop is rough and never zero', () => {
  assert.equal(etaMinutes(0), 1)
  assert.equal(etaMinutes(5000), 20) // 6.5 km by road at 20 km/h
})

test('a trip stops counting as running after 4 hours or when ended', () => {
  const start = new Date('2026-12-27T07:00:00Z')
  assert.equal(tripRunning(start, null, new Date('2026-12-27T10:59:00Z')), true)
  assert.equal(tripRunning(start, null, new Date('2026-12-27T11:00:00Z')), false)
  assert.equal(tripRunning(start, new Date('2026-12-27T08:00:00Z'), new Date('2026-12-27T08:01:00Z')), false)
})

test('positions: valid ranges only, and 0,0 is a phone that has no fix', () => {
  assert.equal(isLatLng({ lat: 17.4, lng: 78.4 }), true)
  assert.equal(isLatLng({ lat: 0, lng: 0 }), false)
  assert.equal(isLatLng({ lat: 91, lng: 78 }), false)
  assert.equal(isLatLng({ lat: '17', lng: 78 }), false)
  assert.deepEqual(parseLatLng('17.38504, 78.48667'), { lat: 17.38504, lng: 78.48667 })
  assert.deepEqual(parseLatLng(' 17.3 78.4 '), { lat: 17.3, lng: 78.4 })
  assert.equal(parseLatLng('Charminar'), null)
})

test('near alerts: only stops with a position, close enough, once per trip', () => {
  const bus = { lat: 17.4, lng: 78.4 }
  const stops = [
    { id: 1, lat: 17.402, lng: 78.4 },  // ~220 m
    { id: 2, lat: 17.41, lng: 78.4 },   // ~1.1 km
    { id: 3, lat: null, lng: null },
    { id: 4, lat: 17.4, lng: 78.401 },  // ~100 m, already alerted
  ]
  assert.deepEqual(stopsNowNear(stops, bus, new Set([4])).map(s => s.id), [1])
})

test('labels and the map address', () => {
  const now = new Date('2026-12-27T08:00:00Z')
  assert.equal(agoLabel(new Date('2026-12-27T07:59:40Z'), now), 'just now')
  assert.equal(agoLabel(new Date('2026-12-27T07:55:00Z'), now), '5 min ago')
  assert.equal(agoLabel(new Date('2026-12-27T06:50:00Z'), now), '1 h 10 min ago')
  assert.equal(isStale(new Date('2026-12-27T07:59:00Z'), now), false)
  assert.equal(isStale(new Date('2026-12-27T07:57:00Z'), now), true)
  assert.equal(isStale(null, now), true)
  assert.match(mapEmbedUrl({ lat: 17.4, lng: 78.4 }), /^https:\/\/www\.openstreetmap\.org\/export\/embed\.html\?bbox=.*&marker=17\.40000,78\.40000$/)
})
