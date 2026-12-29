import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requireSchoolPermission, schoolHasFeature } from '@/lib/auth'
import { isLatLng } from '@/lib/bus/rules'
import { classList, classRiders, deleteRoute, FEATURE, listRoutes, saveRoute, sendRouteMessage, setRider, staffList } from '@/lib/bus/service'

// Bus tracking for the school (#663): routes, stops, who rides which bus, the buses running now, and a message to a
// route's parents. Who can call: school staff with `portal`, for their own school.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const id = z.number().int().positive()
const coord = z.number().finite().nullable()
const stop = z.object({ id: id.optional(), name: z.string().trim().min(1).max(80), lat: coord, lng: coord }).strict()
  .refine(s => (s.lat === null) === (s.lng === null) && (s.lat === null || isLatLng({ lat: s.lat, lng: s.lng })), 'Give both a latitude and a longitude, or neither')
const body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('route'), id: id.optional(), name: z.string().trim().min(1).max(80),
    vehicleNo: z.string().trim().max(30).nullable(), attendantId: id.nullable(), stops: z.array(stop).max(60),
  }).strict(),
  z.object({ action: z.literal('delete'), id }).strict(),
  z.object({ action: z.literal('rider'), studentId: id, routeId: id.nullable(), stopId: id.nullable() }).strict(),
  z.object({ action: z.literal('message'), routeId: id, message: z.string().trim().min(1).max(300) }).strict(),
])

async function school(): Promise<number | NextResponse> {
  const session = await requireSchoolPermission('portal')
  if (!session?.schoolId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const schoolId = Number(session.schoolId)
  if (!await schoolHasFeature(schoolId, FEATURE)) {
    return NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: FEATURE }, { status: 403 })
  }
  return schoolId
}

// GET /api/school/bus — { routes, staff, classes }; with ?class_id= — { riders } for that class.
export async function GET(req: NextRequest) {
  try {
    const schoolId = await school()
    if (schoolId instanceof NextResponse) return schoolId
    const classParam = req.nextUrl.searchParams.get('class_id')
    if (classParam !== null) {
      const classId = z.coerce.number().int().positive().safeParse(classParam)
      if (!classId.success) return NextResponse.json({ error: 'Invalid class_id' }, { status: 400 })
      const riders = await classRiders(pool, schoolId, classId.data)
      if (!riders) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ riders }, NO_STORE)
    }
    const [routes, staff, classes] = await Promise.all([listRoutes(pool, schoolId, new Date()), staffList(pool, schoolId), classList(pool, schoolId)])
    return NextResponse.json({ routes, staff, classes }, NO_STORE)
  } catch (err) {
    console.error('[school/bus GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/school/bus — { action: 'route' | 'delete' | 'rider' | 'message', ... }
export async function POST(req: NextRequest) {
  try {
    const schoolId = await school()
    if (schoolId instanceof NextResponse) return schoolId
    const parsed = body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
    const b = parsed.data
    if (b.action === 'route') {
      const r = await saveRoute(pool, schoolId, { id: b.id, name: b.name, vehicleNo: b.vehicleNo || null, attendantId: b.attendantId, stops: b.stops })
      if (r === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 })
      if (r === 'bad_staff') return NextResponse.json({ error: 'Pick a staff member from this school' }, { status: 400 })
      if (r === 'bad_stop') return NextResponse.json({ error: 'A stop does not belong to this route' }, { status: 400 })
      return NextResponse.json({ id: r })
    }
    if (b.action === 'delete') {
      return await deleteRoute(pool, schoolId, b.id) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    if (b.action === 'rider') {
      return await setRider(pool, schoolId, b.studentId, b.routeId, b.routeId === null ? null : b.stopId)
        ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const sent = await sendRouteMessage(pool, schoolId, b.routeId, b.message)
    return sent === null ? NextResponse.json({ error: 'Not found' }, { status: 404 }) : NextResponse.json({ parents: sent })
  } catch (err) {
    console.error('[school/bus POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
