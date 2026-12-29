import test from 'node:test'
import assert from 'node:assert/strict'
import { fromWorld, panBy, pointAt, tilesFor, toWorld } from './map'

test('world pixels round-trip', () => {
  const p = { lat: 17.38504, lng: 78.48667 }
  const w = toWorld(p, 16)
  assert.deepEqual(fromWorld(w.x, w.y, 16), p)
})

test('the centre of the box is the centre position', () => {
  const c = { lat: 12.97194, lng: 77.59369 }
  assert.deepEqual(pointAt(c, 17, 600, 320, 300, 160), c)
  const right = pointAt(c, 17, 600, 320, 400, 160)
  assert.ok(right.lng > c.lng && Math.abs(right.lat - c.lat) < 1e-5)
})

test('dragging right moves the map west', () => {
  const c = { lat: 12.97, lng: 77.59 }
  assert.ok(panBy(c, 15, 100, 0).lng < c.lng)
})

test('tiles cover the box and use OpenStreetMap', () => {
  const t = tilesFor({ lat: 17.385, lng: 78.486 }, 16, 600, 320)
  assert.ok(t.length >= 6 && t.length <= 12)
  assert.ok(t.every(x => /^https:\/\/tile\.openstreetmap\.org\/16\/\d+\/\d+\.png$/.test(x.url)))
  assert.ok(t.some(x => x.left <= 0 && x.top <= 0))
})
