import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getTeacherSession, schoolHasFeature } from '@/lib/auth'
import { DIRECTIONS, isLatLng, MAX_ACCURACY_METERS } from '@/lib/bus/rules'
import { endTrip, FEATURE, markRider, recordPosition, setStopPosition, staffView, startTrip } from '@/lib/bus/service'

// Bus tracking for the staff member who runs a route (#663): start and end trips, send the phone's position while
// a trip runs, mark children on and off, and save a stop's position. Who can call: a signed-in staff member, only
// for routes the school gave them.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const id = z.number().int().positive()
const position = { lat: z.number().finite(), lng: z.number().finite() }
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), routeId: id, direction: z.enum(DIRECTIONS) }).strict(),
  z.object({ action: z.literal('position'), tripId: id, ...position, accuracy: z.number().finite().nonnegative().nullable() }).strict(),
  z.object({ action: z.literal('rider'), tripId: id, studentId: id, kind: z.enum(['boarded', 'dropped']) }).strict(),
  z.object({ action: z.literal('stop'), stopId: id, ...position }).strict(),
  z.object({ action: z.literal('end'), tripId: id }).strict(),
])

async function staff(): Promise<{ teacherId: number; schoolId: number } | NextResponse> {
  const session = await getTeacherSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!await schoolHasFeature(session.schoolId, FEATURE)) return NextResponse.json({ error: 'Not available' }, { status: 403 })
  return { teacherId: session.teacherId, schoolId: session.schoolId }
}

// GET /api/teacher/bus — { routes } this staff member runs, with any running trip and its riders.
export async function GET() {
  try {
    const s = await staff()
    if (s instanceof NextResponse) return s
    return NextResponse.json({ routes: await staffView(pool, s.schoolId, s.teacherId, new Date()) }, NO_STORE)
  } catch (err) {
    console.error('[teacher/bus GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/teacher/bus — { action: 'start' | 'position' | 'rider' | 'stop' | 'end', ... }
export async function POST(req: NextRequest) {
  try {
    const s = await staff()
    if (s instanceof NextResponse) return s
    const parsed = body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    const b = parsed.data
    const now = new Date()
    if (b.action === 'start') {
      const r = await startTrip(pool, s.schoolId, s.teacherId, b.routeId, b.direction, now)
      if (r === 'not_yours') return NextResponse.json({ error: 'Not found' }, { status: 404 })
      if (r === 'running') return NextResponse.json({ error: 'A trip is already running on this route' }, { status: 409 })
      return NextResponse.json({ tripId: r })
    }
    if (b.action === 'position') {
      if (!isLatLng(b)) return NextResponse.json({ error: 'Invalid position' }, { status: 400 })
      // A rough fix (a phone indoors) is dropped rather than shown to parents.
      if (b.accuracy !== null && b.accuracy > MAX_ACCURACY_METERS) return NextResponse.json({ ok: true, ignored: true })
      const r = await recordPosition(pool, s.schoolId, s.teacherId, b.tripId, { lat: b.lat, lng: b.lng, accuracy: b.accuracy }, now)
      return r === 'ok' ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'The trip has ended' }, { status: 409 })
    }
    if (b.action === 'rider') {
      const r = await markRider(pool, s.schoolId, s.teacherId, b.tripId, b.studentId, b.kind, now)
      if (r === 'ok') return NextResponse.json({ ok: true })
      if (r === 'not_running') return NextResponse.json({ error: 'The trip has ended' }, { status: 409 })
      if (r === 'not_on_this_trip') return NextResponse.json({ error: 'Children get off at their stop only on the way home' }, { status: 400 })
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    if (b.action === 'stop') {
      if (!isLatLng(b)) return NextResponse.json({ error: 'Invalid position' }, { status: 400 })
      return await setStopPosition(pool, s.schoolId, s.teacherId, b.stopId, { lat: b.lat, lng: b.lng })
        ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const r = await endTrip(pool, s.schoolId, s.teacherId, b.tripId, now)
    return r === 'ok' ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'The trip has ended' }, { status: 409 })
  } catch (err) {
    console.error('[teacher/bus POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
