// Bus tracking (#663): routes and riders for the school, trips for the staff member who runs a route, and the live
// bus for a parent. Parents only ever see their own child's route, and only while a trip is running.
import type { Pool, PoolClient } from 'pg'
import {
  distanceMeters, etaMinutes, isStale, KEEP_POSITIONS_DAYS, MAX_TRIP_HOURS, stopsNowNear,
  type Direction, type LatLng,
} from './rules'

type Db = Pick<Pool | PoolClient, 'query'>
export const FEATURE = 'bus-tracking'

export type Stop = { id: number; name: string; lat: number | null; lng: number | null }
export type RunningTrip = { id: number; direction: Direction; startedAt: string; lastAt: string | null; lat: number | null; lng: number | null }
export type RouteSummary = {
  id: number; name: string; vehicleNo: string | null; attendant: { id: number; name: string } | null
  stops: Stop[]; riders: number; trip: RunningTrip | null
}

const RUNNING = `ended_at IS NULL AND started_at > $NOW::timestamptz - INTERVAL '${MAX_TRIP_HOURS} hours'`
const running = (nowParam: number) => RUNNING.replace('$NOW', `$${nowParam}`)

function istTime(d: Date): string {
  return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
}

type TripRow = { id: number; route_id: number; direction: Direction; started_at: Date; last_at: Date | null; last_lat: number | null; last_lng: number | null }
const tripOut = (t: TripRow): RunningTrip => ({
  id: t.id, direction: t.direction, startedAt: t.started_at.toISOString(), lastAt: t.last_at?.toISOString() ?? null, lat: t.last_lat, lng: t.last_lng,
})

async function stopsOf(db: Db, routeIds: number[]): Promise<Map<number, Stop[]>> {
  const out = new Map<number, Stop[]>()
  if (!routeIds.length) return out
  const { rows } = await db.query<Stop & { route_id: number }>(
    `SELECT id, route_id, name, lat, lng FROM bus_stops WHERE route_id = ANY($1::int[]) ORDER BY route_id, position, id`, [routeIds])
  for (const r of rows) {
    if (!out.has(r.route_id)) out.set(r.route_id, [])
    out.get(r.route_id)!.push({ id: r.id, name: r.name, lat: r.lat, lng: r.lng })
  }
  return out
}

async function runningTrips(db: Db, routeIds: number[], now: Date): Promise<Map<number, TripRow>> {
  const out = new Map<number, TripRow>()
  if (!routeIds.length) return out
  const { rows } = await db.query<TripRow>(
    `SELECT id, route_id, direction, started_at, last_at, last_lat, last_lng FROM bus_trips WHERE route_id = ANY($1::int[]) AND ${running(2)}`,
    [routeIds, now])
  for (const r of rows) out.set(r.route_id, r)
  return out
}

/** Notifications to every parent of each child. `{name}` in the message becomes the child's first name. */
async function notifyParents(db: Db, schoolId: number, items: { studentId: number; type: string; title: string; message: string; routeId: number }[]): Promise<number> {
  if (!items.length) return 0
  const { rowCount } = await db.query(`
    INSERT INTO notifications (school_id, recipient_parent_id, type, title, message, data)
    SELECT $1, sp.parent_id, x.type, replace(x.title, '{name}', split_part(s.name, ' ', 1)), replace(x.message, '{name}', split_part(s.name, ' ', 1)),
           jsonb_build_object('student_id', s.id, 'route_id', x.route_id)
    FROM UNNEST($2::int[], $3::text[], $4::text[], $5::text[], $6::int[]) AS x(student_id, type, title, message, route_id)
    JOIN students s ON s.id = x.student_id AND s.school_id = $1 AND s.status = 'active'
    JOIN student_parents sp ON sp.student_id = s.id
    JOIN parents p ON p.id = sp.parent_id AND p.school_id = $1
  `, [schoolId, items.map(i => i.studentId), items.map(i => i.type), items.map(i => i.title), items.map(i => i.message), items.map(i => i.routeId)])
  return rowCount ?? 0
}

// ── School ───────────────────────────────────────────────────────────────────

export async function listRoutes(db: Db, schoolId: number, now: Date): Promise<RouteSummary[]> {
  const { rows } = await db.query<{ id: number; name: string; vehicle_no: string | null; attendant_id: number | null; attendant_name: string | null; riders: number }>(`
    SELECT r.id, r.name, r.vehicle_no, t.id AS attendant_id, t.name AS attendant_name,
           (SELECT COUNT(*)::int FROM bus_riders br JOIN students s ON s.id = br.student_id AND s.status = 'active' WHERE br.route_id = r.id) AS riders
    FROM bus_routes r LEFT JOIN teachers t ON t.id = r.attendant_teacher_id AND t.school_id = r.school_id AND t.removed_at IS NULL
    WHERE r.school_id = $1 ORDER BY r.name, r.id
  `, [schoolId])
  const ids = rows.map(r => r.id)
  const [stops, trips] = await Promise.all([stopsOf(db, ids), runningTrips(db, ids, now)])
  return rows.map(r => ({
    id: r.id, name: r.name, vehicleNo: r.vehicle_no,
    attendant: r.attendant_id ? { id: r.attendant_id, name: r.attendant_name ?? '' } : null,
    stops: stops.get(r.id) ?? [], riders: r.riders, trip: trips.has(r.id) ? tripOut(trips.get(r.id)!) : null,
  }))
}

/** Staff who can run a route: bus drivers first (#671), then everyone else. */
export async function staffList(db: Db, schoolId: number): Promise<{ id: number; name: string; driver: boolean }[]> {
  const { rows } = await db.query<{ id: number; name: string; driver: boolean }>(`
    SELECT id, name, COALESCE(staff_type, 'teaching') = 'bus_driver' AS driver FROM teachers
    WHERE school_id = $1 AND removed_at IS NULL AND COALESCE(status, 'active') = 'active'
    ORDER BY (COALESCE(staff_type, 'teaching') = 'bus_driver') DESC, name
  `, [schoolId])
  return rows
}

export type RouteInput = { id?: number; name: string; vehicleNo: string | null; attendantId: number | null; stops: { id?: number; name: string; lat: number | null; lng: number | null }[] }

/** Create or update a route and its stops in the order given. Stops left out are deleted. */
export async function saveRoute(pool: Pool, schoolId: number, input: RouteInput): Promise<number | 'not_found' | 'bad_staff' | 'bad_stop'> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    if (input.attendantId !== null) {
      const { rowCount } = await client.query(`SELECT 1 FROM teachers WHERE id = $1 AND school_id = $2 AND removed_at IS NULL`, [input.attendantId, schoolId])
      if (!rowCount) { await client.query('ROLLBACK'); return 'bad_staff' }
    }
    let routeId: number
    if (input.id) {
      const { rows } = await client.query<{ id: number }>(
        `UPDATE bus_routes SET name = $3, vehicle_no = $4, attendant_teacher_id = $5 WHERE id = $1 AND school_id = $2 RETURNING id`,
        [input.id, schoolId, input.name, input.vehicleNo, input.attendantId])
      if (!rows.length) { await client.query('ROLLBACK'); return 'not_found' }
      routeId = rows[0].id
    } else {
      const { rows } = await client.query<{ id: number }>(
        `INSERT INTO bus_routes (school_id, name, vehicle_no, attendant_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id`,
        [schoolId, input.name, input.vehicleNo, input.attendantId])
      routeId = rows[0].id
    }
    const keep = input.stops.flatMap(s => (s.id ? [s.id] : []))
    if (keep.length) {
      const { rowCount } = await client.query(`SELECT 1 FROM bus_stops WHERE id = ANY($1::int[]) AND route_id = $2`, [keep, routeId])
      if (rowCount !== new Set(keep).size) { await client.query('ROLLBACK'); return 'bad_stop' }
    }
    await client.query(`DELETE FROM bus_stops WHERE route_id = $1 AND NOT (id = ANY($2::int[]))`, [routeId, keep])
    for (const [i, s] of input.stops.entries()) {
      if (s.id) await client.query(`UPDATE bus_stops SET name = $2, lat = $3, lng = $4, position = $5 WHERE id = $1`, [s.id, s.name, s.lat, s.lng, i])
      else await client.query(`INSERT INTO bus_stops (route_id, school_id, name, lat, lng, position) VALUES ($1, $2, $3, $4, $5, $6)`, [routeId, schoolId, s.name, s.lat, s.lng, i])
    }
    await client.query('COMMIT')
    return routeId
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

export async function deleteRoute(db: Db, schoolId: number, routeId: number): Promise<boolean> {
  const { rowCount } = await db.query(`DELETE FROM bus_routes WHERE id = $1 AND school_id = $2`, [routeId, schoolId])
  return (rowCount ?? 0) > 0
}

export type ClassRider = { id: number; name: string; roll: string | null; routeId: number | null; stopId: number | null }

/** Students of one class with their route and stop, for assigning them. Null if the class isn't this school's. */
export async function classRiders(db: Db, schoolId: number, classId: number): Promise<ClassRider[] | null> {
  const { rows: [cls] } = await db.query<{ grade: string; section: string }>(
    `SELECT grade, section FROM classes WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL`, [classId, schoolId])
  if (!cls) return null
  const { rows } = await db.query<{ id: number; name: string; roll: string | null; route_id: number | null; stop_id: number | null }>(`
    SELECT s.id, s.name, s.roll_number AS roll, br.route_id, br.stop_id
    FROM students s LEFT JOIN bus_riders br ON br.student_id = s.id
    WHERE s.school_id = $1 AND s.grade = $2 AND s.section = $3 AND s.status = 'active'
    ORDER BY s.school_roll_number NULLS LAST, s.name
  `, [schoolId, cls.grade, cls.section])
  return rows.map(r => ({ id: r.id, name: r.name, roll: r.roll, routeId: r.route_id, stopId: r.stop_id }))
}

/** Put a student on a route and stop, or take them off (routeId null). */
export async function setRider(db: Db, schoolId: number, studentId: number, routeId: number | null, stopId: number | null): Promise<boolean> {
  const { rowCount: student } = await db.query(`SELECT 1 FROM students WHERE id = $1 AND school_id = $2 AND status = 'active'`, [studentId, schoolId])
  if (!student) return false
  if (routeId === null) {
    await db.query(`DELETE FROM bus_riders WHERE student_id = $1 AND school_id = $2`, [studentId, schoolId])
    return true
  }
  const { rowCount: route } = await db.query(`SELECT 1 FROM bus_routes WHERE id = $1 AND school_id = $2`, [routeId, schoolId])
  if (!route) return false
  if (stopId !== null) {
    const { rowCount: stop } = await db.query(`SELECT 1 FROM bus_stops WHERE id = $1 AND route_id = $2`, [stopId, routeId])
    if (!stop) return false
  }
  await db.query(`
    INSERT INTO bus_riders (student_id, school_id, route_id, stop_id) VALUES ($1, $2, $3, $4)
    ON CONFLICT (student_id) DO UPDATE SET route_id = EXCLUDED.route_id, stop_id = EXCLUDED.stop_id
  `, [studentId, schoolId, routeId, stopId])
  return true
}

/** The school's message to every parent on a route, for example a delay. Returns how many parents it reached, or null. */
export async function sendRouteMessage(db: Db, schoolId: number, routeId: number, message: string): Promise<number | null> {
  const { rows: [route] } = await db.query<{ name: string }>(`SELECT name FROM bus_routes WHERE id = $1 AND school_id = $2`, [routeId, schoolId])
  if (!route) return null
  const { rows } = await db.query<{ student_id: number }>(`SELECT student_id FROM bus_riders WHERE route_id = $1`, [routeId])
  return notifyParents(db, schoolId, rows.map(r => ({ studentId: r.student_id, type: 'bus_message', title: `🚌 ${route.name} bus`, message, routeId })))
}

// ── The staff member who runs a route ────────────────────────────────────────

export type StaffRider = { studentId: number; name: string; grade: string | null; section: string | null; stopId: number | null; boarded: boolean; dropped: boolean }
export type StaffRoute = { id: number; name: string; vehicleNo: string | null; stops: Stop[]; trip: RunningTrip | null; riders: StaffRider[] }

export async function staffView(db: Db, schoolId: number, teacherId: number, now: Date): Promise<StaffRoute[]> {
  const { rows } = await db.query<{ id: number; name: string; vehicle_no: string | null }>(
    `SELECT id, name, vehicle_no FROM bus_routes WHERE school_id = $1 AND attendant_teacher_id = $2 ORDER BY name, id`, [schoolId, teacherId])
  const ids = rows.map(r => r.id)
  const [stops, trips] = await Promise.all([stopsOf(db, ids), runningTrips(db, ids, now)])
  const tripIds = [...trips.values()].map(t => t.id)
  const { rows: riders } = await db.query<{ route_id: number; student_id: number; name: string; grade: string | null; section: string | null; stop_id: number | null; boarded: boolean; dropped: boolean }>(`
    SELECT br.route_id, s.id AS student_id, s.name, s.grade, s.section, br.stop_id,
           EXISTS (SELECT 1 FROM bus_trip_events e WHERE e.trip_id = ANY($2::int[]) AND e.student_id = s.id AND e.kind = 'boarded') AS boarded,
           EXISTS (SELECT 1 FROM bus_trip_events e WHERE e.trip_id = ANY($2::int[]) AND e.student_id = s.id AND e.kind = 'dropped') AS dropped
    FROM bus_riders br JOIN students s ON s.id = br.student_id AND s.status = 'active'
    WHERE br.route_id = ANY($1::int[])
  `, [ids, tripIds])
  return rows.map(r => {
    const routeStops = stops.get(r.id) ?? []
    const order = new Map(routeStops.map((s, i) => [s.id, i]))
    return {
      id: r.id, name: r.name, vehicleNo: r.vehicle_no, stops: routeStops,
      trip: trips.has(r.id) ? tripOut(trips.get(r.id)!) : null,
      riders: riders.filter(x => x.route_id === r.id)
        .map(x => ({ studentId: x.student_id, name: x.name, grade: x.grade, section: x.section, stopId: x.stop_id, boarded: x.boarded, dropped: x.dropped }))
        .sort((a, b) => (order.get(a.stopId ?? -1) ?? 999) - (order.get(b.stopId ?? -1) ?? 999) || a.name.localeCompare(b.name)),
    }
  })
}

async function ownRoute(db: Db, schoolId: number, teacherId: number, routeId: number): Promise<{ id: number; name: string } | null> {
  const { rows: [r] } = await db.query<{ id: number; name: string }>(
    `SELECT id, name FROM bus_routes WHERE id = $1 AND school_id = $2 AND attendant_teacher_id = $3`, [routeId, schoolId, teacherId])
  return r ?? null
}

type OwnTrip = { id: number; route_id: number; route_name: string; direction: Direction }
async function ownRunningTrip(db: Db, schoolId: number, teacherId: number, tripId: number, now: Date): Promise<OwnTrip | null> {
  const { rows: [t] } = await db.query<OwnTrip>(`
    SELECT t.id, t.route_id, r.name AS route_name, t.direction FROM bus_trips t JOIN bus_routes r ON r.id = t.route_id
    WHERE t.id = $1 AND t.school_id = $2 AND r.attendant_teacher_id = $3 AND t.${running(4)}
  `, [tripId, schoolId, teacherId, now])
  return t ?? null
}

export async function startTrip(db: Db, schoolId: number, teacherId: number, routeId: number, direction: Direction, now: Date): Promise<number | 'not_yours' | 'running'> {
  if (!await ownRoute(db, schoolId, teacherId, routeId)) return 'not_yours'
  // A trip nobody ended counts as over after MAX_TRIP_HOURS; close it so the route can start again.
  await db.query(`UPDATE bus_trips SET ended_at = started_at + INTERVAL '${MAX_TRIP_HOURS} hours' WHERE route_id = $1 AND ended_at IS NULL AND NOT (${running(2)})`, [routeId, now])
  await db.query(`DELETE FROM bus_positions p USING bus_trips t WHERE p.trip_id = t.id AND t.school_id = $1 AND p.recorded_at < $2::timestamptz - INTERVAL '${KEEP_POSITIONS_DAYS} days'`, [schoolId, now])
  const { rows } = await db.query<{ id: number }>(`
    INSERT INTO bus_trips (route_id, school_id, direction, started_by, started_at) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (route_id) WHERE ended_at IS NULL DO NOTHING RETURNING id
  `, [routeId, schoolId, direction, teacherId, now])
  return rows[0]?.id ?? 'running'
}

export async function recordPosition(db: Db, schoolId: number, teacherId: number, tripId: number, p: LatLng & { accuracy: number | null }, now: Date): Promise<'ok' | 'not_running'> {
  const trip = await ownRunningTrip(db, schoolId, teacherId, tripId, now)
  if (!trip) return 'not_running'
  await db.query(`UPDATE bus_trips SET last_lat = $2, last_lng = $3, last_accuracy = $4, last_at = $5 WHERE id = $1`, [tripId, p.lat, p.lng, p.accuracy, now])
  await db.query(`INSERT INTO bus_positions (trip_id, lat, lng, accuracy, recorded_at) VALUES ($1, $2, $3, $4, $5)`, [tripId, p.lat, p.lng, p.accuracy, now])

  // "Near your stop": once per child per trip, for children whose stop has a position.
  const { rows: stops } = await db.query<Stop>(`SELECT id, name, lat, lng FROM bus_stops WHERE route_id = $1`, [trip.route_id])
  const { rows: done } = await db.query<{ stop_id: number }>(`
    SELECT DISTINCT br.stop_id FROM bus_trip_events e JOIN bus_riders br ON br.student_id = e.student_id
    WHERE e.trip_id = $1 AND e.kind = 'near' AND br.stop_id IS NOT NULL
  `, [tripId])
  const near = stopsNowNear(stops, p, new Set(done.map(d => d.stop_id)))
  if (near.length) {
    const { rows: riders } = await db.query<{ student_id: number; stop_id: number }>(
      `SELECT student_id, stop_id FROM bus_riders WHERE route_id = $1 AND stop_id = ANY($2::int[])`, [trip.route_id, near.map(s => s.id)])
    const { rows: fresh } = await db.query<{ student_id: number }>(`
      INSERT INTO bus_trip_events (trip_id, student_id, kind, at) SELECT $1, x, 'near', $3 FROM UNNEST($2::int[]) AS x
      ON CONFLICT DO NOTHING RETURNING student_id
    `, [tripId, riders.map(r => r.student_id), now])
    const stopOf = new Map(riders.map(r => [r.student_id, r.stop_id]))
    const stopName = new Map(stops.map(s => [s.id, s.name]))
    await notifyParents(db, schoolId, fresh.map(f => ({
      studentId: f.student_id, type: 'bus_near', title: '🚌 The bus is near',
      message: `The ${trip.route_name} bus is near ${stopName.get(stopOf.get(f.student_id) ?? -1) ?? 'your stop'}.`, routeId: trip.route_id,
    })))
  }
  return 'ok'
}

/** A child got on, or (on the way home) got off. Each is told to their parents once per trip. */
export async function markRider(db: Db, schoolId: number, teacherId: number, tripId: number, studentId: number, kind: 'boarded' | 'dropped', now: Date): Promise<'ok' | 'not_running' | 'not_rider' | 'not_on_this_trip'> {
  const trip = await ownRunningTrip(db, schoolId, teacherId, tripId, now)
  if (!trip) return 'not_running'
  if (kind === 'dropped' && trip.direction !== 'to_home') return 'not_on_this_trip'
  const { rowCount: rider } = await db.query(
    `SELECT 1 FROM bus_riders br JOIN students s ON s.id = br.student_id AND s.status = 'active' WHERE br.student_id = $1 AND br.route_id = $2`, [studentId, trip.route_id])
  if (!rider) return 'not_rider'
  const { rowCount } = await db.query(
    `INSERT INTO bus_trip_events (trip_id, student_id, kind, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [tripId, studentId, kind, now])
  if (rowCount) {
    await notifyParents(db, schoolId, [kind === 'boarded'
      ? { studentId, type: 'bus_boarded', title: '🚌 {name} is on the bus', message: `{name} got on the ${trip.route_name} bus at ${istTime(now)}.`, routeId: trip.route_id }
      : { studentId, type: 'bus_dropped', title: '🏠 {name} got off the bus', message: `{name} got off the ${trip.route_name} bus at ${istTime(now)}.`, routeId: trip.route_id }])
  }
  return 'ok'
}

/** The staff member saves where they are standing as a stop's position. */
export async function setStopPosition(db: Db, schoolId: number, teacherId: number, stopId: number, p: LatLng): Promise<boolean> {
  const { rowCount } = await db.query(`
    UPDATE bus_stops st SET lat = $4, lng = $5 FROM bus_routes r
    WHERE st.id = $1 AND st.route_id = r.id AND r.school_id = $2 AND r.attendant_teacher_id = $3
  `, [stopId, schoolId, teacherId, p.lat, p.lng])
  return (rowCount ?? 0) > 0
}

export async function endTrip(db: Db, schoolId: number, teacherId: number, tripId: number, now: Date): Promise<'ok' | 'not_running'> {
  const trip = await ownRunningTrip(db, schoolId, teacherId, tripId, now)
  if (!trip) return 'not_running'
  await db.query(`UPDATE bus_trips SET ended_at = $2 WHERE id = $1`, [tripId, now])
  if (trip.direction === 'to_school') {
    const { rows } = await db.query<{ student_id: number }>(`SELECT student_id FROM bus_trip_events WHERE trip_id = $1 AND kind = 'boarded'`, [tripId])
    await notifyParents(db, schoolId, rows.map(r => ({
      studentId: r.student_id, type: 'bus_reached_school', title: '🏫 {name} reached school',
      message: `The ${trip.route_name} bus reached school at ${istTime(now)}.`, routeId: trip.route_id,
    })))
  }
  return 'ok'
}

// ── Parent ───────────────────────────────────────────────────────────────────

export type ParentBus = {
  route: { name: string; vehicleNo: string | null } | null
  /** Who is on the bus (#671). The phone is shown only for a bus driver, not for a teacher who rides along. */
  driver: { name: string; phone: string | null } | null
  stop: { name: string; hasPosition: boolean } | null
  trip: (RunningTrip & { stale: boolean; meters: number | null; minutes: number | null }) | null
  today: { kind: 'near' | 'boarded' | 'dropped'; at: string }[]
}

/** One child's bus for their parent. The caller has already checked that the parent owns the child. */
export async function parentView(db: Db, child: { studentId: number; schoolId: number }, now: Date): Promise<ParentBus> {
  const { rows: [r] } = await db.query<{ route_id: number; name: string; vehicle_no: string | null; stop_name: string | null; lat: number | null; lng: number | null
    driver_name: string | null; driver_phone: string | null; driver_type: string | null }>(`
    SELECT r.id AS route_id, r.name, r.vehicle_no, st.name AS stop_name, st.lat, st.lng,
           t.name AS driver_name, t.phone AS driver_phone, COALESCE(t.staff_type, 'teaching') AS driver_type
    FROM bus_riders br JOIN students s ON s.id = br.student_id AND s.school_id = $2 AND s.status = 'active'
    JOIN bus_routes r ON r.id = br.route_id AND r.school_id = $2
    LEFT JOIN bus_stops st ON st.id = br.stop_id
    LEFT JOIN teachers t ON t.id = r.attendant_teacher_id AND t.school_id = $2 AND t.removed_at IS NULL AND COALESCE(t.status, 'active') = 'active'
    WHERE br.student_id = $1
  `, [child.studentId, child.schoolId])
  if (!r) return { route: null, driver: null, stop: null, trip: null, today: [] }
  const trips = await runningTrips(db, [r.route_id], now)
  const t = trips.get(r.route_id)
  const stopPos = r.lat !== null && r.lng !== null ? { lat: r.lat, lng: r.lng } : null
  const busPos = t && t.last_lat !== null && t.last_lng !== null ? { lat: t.last_lat, lng: t.last_lng } : null
  const meters = stopPos && busPos ? Math.round(distanceMeters(busPos, stopPos)) : null
  const { rows: events } = await db.query<{ kind: 'near' | 'boarded' | 'dropped'; at: Date }>(`
    SELECT e.kind, e.at FROM bus_trip_events e JOIN bus_trips t ON t.id = e.trip_id
    WHERE e.student_id = $1 AND t.route_id = $2 AND t.started_at > $3::timestamptz - INTERVAL '14 hours' ORDER BY e.at
  `, [child.studentId, r.route_id, now])
  return {
    route: { name: r.name, vehicleNo: r.vehicle_no },
    driver: r.driver_name ? { name: r.driver_name, phone: r.driver_type === 'bus_driver' ? (r.driver_phone || null) : null } : null,
    stop: r.stop_name ? { name: r.stop_name, hasPosition: !!stopPos } : null,
    trip: t ? { ...tripOut(t), stale: isStale(t.last_at, now), meters, minutes: meters === null ? null : etaMinutes(meters) } : null,
    today: events.map(e => ({ kind: e.kind, at: e.at.toISOString() })),
  }
}

/** The school's classes, for assigning riders class by class. */
export async function classList(db: Db, schoolId: number): Promise<{ id: number; grade: string; section: string }[]> {
  const { rows } = await db.query<{ id: number; grade: string; section: string }>(`
    SELECT id, grade, section FROM classes WHERE school_id = $1 AND deleted_at IS NULL
    ORDER BY NULLIF(regexp_replace(grade, '\\D', '', 'g'), '')::int NULLS FIRST, grade, section
  `, [schoolId])
  return rows
}
