// Needs a throwaway LOCAL Postgres:
//   TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55538/wlyl_bus npx tsx --test lib/bus/*.test.ts
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { ensureBusSchema } from './schema'
import {
  classRiders, deleteRoute, endTrip, listRoutes, markRider, parentView, recordPosition, saveRoute, sendRouteMessage,
  setRider, setStopPosition, staffList, staffView, startTrip,
} from './service'

const url = process.env.TEST_DATABASE_URL
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must be a local database')
const opts = { skip: url ? false : 'set TEST_DATABASE_URL to a throwaway local Postgres' }

let pool: Pool
const insert = async (sql: string, args: unknown[] = []) => (await pool.query<{ id: number }>(`${sql} RETURNING id`, args)).rows[0].id
const at = (hhmm: string) => new Date(`2026-12-28T${hhmm}:00+05:30`)
const school = () => insert(`INSERT INTO schools (name) VALUES ('Test school')`)
const staff = (schoolId: number, name = 'Ramesh') => insert(`INSERT INTO teachers (school_id, name) VALUES ($1, $2)`, [schoolId, name])
const kid = (schoolId: number, name: string, status = 'active') =>
  insert(`INSERT INTO students (school_id, name, grade, section, status) VALUES ($1, $2, '5', 'A', $3)`, [schoolId, name, status])
async function parentOf(schoolId: number, studentId: number) {
  const id = await insert(`INSERT INTO parents (school_id, name) VALUES ($1, 'Parent')`, [schoolId])
  await pool.query(`INSERT INTO student_parents (student_id, parent_id) VALUES ($1, $2)`, [studentId, id])
  return id
}
const inbox = async (parentId: number) =>
  (await pool.query<{ type: string; title: string; message: string }>(`SELECT type, title, message FROM notifications WHERE recipient_parent_id = $1 ORDER BY id`, [parentId])).rows

// A route with three stops 0, ~1.1 km and ~2.2 km north of the school, run by one staff member.
async function setup() {
  const schoolId = await school()
  const attendant = await staff(schoolId)
  const routeId = await saveRoute(pool, schoolId, {
    name: 'Route 1', vehicleNo: 'AP 09 AB 1234', attendantId: attendant,
    stops: [{ name: 'Gandhi Nagar', lat: 17.42, lng: 78.4 }, { name: 'Market', lat: 17.41, lng: 78.4 }, { name: 'Temple', lat: null, lng: null }],
  })
  assert.equal(typeof routeId, 'number')
  const [route] = await listRoutes(pool, schoolId, at('07:00'))
  return { schoolId, attendant, routeId: routeId as number, stops: route.stops }
}

before(async () => {
  if (!url) return
  pool = new Pool({ connectionString: url, max: 5 })
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (id SERIAL PRIMARY KEY, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS teachers (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255),
      status VARCHAR(20) DEFAULT 'active', removed_at TIMESTAMPTZ, phone VARCHAR(50), staff_type VARCHAR(20) DEFAULT 'teaching');
    CREATE TABLE IF NOT EXISTS classes (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, grade VARCHAR(20), section VARCHAR(10),
      deleted_at TIMESTAMPTZ);
    CREATE TABLE IF NOT EXISTS students (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255),
      grade VARCHAR(20), section VARCHAR(10), roll_number VARCHAR(50), school_roll_number INTEGER, status VARCHAR(20) NOT NULL DEFAULT 'active');
    CREATE TABLE IF NOT EXISTS parents (id SERIAL PRIMARY KEY, school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE, name VARCHAR(255));
    CREATE TABLE IF NOT EXISTS student_parents (id SERIAL PRIMARY KEY, student_id INTEGER, parent_id INTEGER);
    CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, school_id INTEGER, recipient_parent_id INTEGER, type VARCHAR(50),
      title VARCHAR(200), message TEXT, data JSONB, created_at TIMESTAMP DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS plan_features (feature_key VARCHAR(50), tier VARCHAR(20), enabled BOOLEAN, UNIQUE(feature_key, tier));
  `)
  await ensureBusSchema(pool)
  await ensureBusSchema(pool) // safe to run twice
})
after(async () => { await pool?.end() })

test('the feature is seeded off for every plan', opts, async () => {
  const { rows } = await pool.query(`SELECT enabled FROM plan_features WHERE feature_key = 'bus-tracking'`)
  assert.deepEqual(rows.map(r => r.enabled), [false, false, false])
})

test('routes: stops keep their order, edits keep stop ids, and another school can do nothing', opts, async () => {
  const { schoolId, attendant, routeId, stops } = await setup()
  assert.deepEqual(stops.map(s => s.name), ['Gandhi Nagar', 'Market', 'Temple'])
  const saved = await saveRoute(pool, schoolId, { id: routeId, name: 'Route 1A', vehicleNo: null, attendantId: attendant,
    stops: [{ id: stops[1].id, name: 'Market', lat: 17.41, lng: 78.4 }, { name: 'New colony', lat: null, lng: null }] })
  assert.equal(saved, routeId)
  const [route] = await listRoutes(pool, schoolId, at('07:00'))
  assert.equal(route.name, 'Route 1A')
  assert.deepEqual(route.stops.map(s => s.name), ['Market', 'New colony'])
  assert.equal(route.stops[0].id, stops[1].id)

  const other = await school()
  assert.equal(await saveRoute(pool, other, { id: routeId, name: 'X', vehicleNo: null, attendantId: null, stops: [] }), 'not_found')
  assert.equal(await saveRoute(pool, other, { name: 'X', vehicleNo: null, attendantId: attendant, stops: [] }), 'bad_staff')
  assert.equal(await saveRoute(pool, other, { name: 'X', vehicleNo: null, attendantId: null, stops: [{ id: stops[1].id, name: 'Market', lat: null, lng: null }] }), 'bad_stop')
  assert.equal(await deleteRoute(pool, other, routeId), false)
  assert.equal(await deleteRoute(pool, schoolId, routeId), true)
})

test('riders: assigned class by class, only to this school’s routes and the route’s own stops', opts, async () => {
  const { schoolId, routeId, stops } = await setup()
  const classId = await insert(`INSERT INTO classes (school_id, grade, section) VALUES ($1, '5', 'A')`, [schoolId])
  const asha = await kid(schoolId, 'Asha Rao')
  await kid(schoolId, 'Left Already', 'inactive')
  assert.equal(await setRider(pool, schoolId, asha, routeId, stops[0].id), true)
  const other = await setup()
  assert.equal(await setRider(pool, schoolId, asha, routeId, other.stops[0].id), false, 'a stop on another route')
  assert.equal(await setRider(pool, other.schoolId, asha, other.routeId, null), false, 'another school’s student')
  const list = await classRiders(pool, schoolId, classId)
  assert.deepEqual(list?.map(r => [r.name, r.routeId, r.stopId]), [['Asha Rao', routeId, stops[0].id]])
  assert.equal(await classRiders(pool, other.schoolId, classId), null)
  assert.equal(await setRider(pool, schoolId, asha, null, null), true)
  assert.deepEqual((await classRiders(pool, schoolId, classId))?.map(r => r.routeId), [null])
})

test('a trip to school: near, boarded and reached school go to the parents once each', opts, async () => {
  const { schoolId, attendant, routeId, stops } = await setup()
  const asha = await kid(schoolId, 'Asha Rao'); const ravi = await kid(schoolId, 'Ravi Kumar')
  await setRider(pool, schoolId, asha, routeId, stops[0].id); await setRider(pool, schoolId, ravi, routeId, stops[2].id)
  const ashaParent = await parentOf(schoolId, asha); const raviParent = await parentOf(schoolId, ravi)

  assert.equal(await startTrip(pool, schoolId, await staff(schoolId, 'Someone else'), routeId, 'to_school', at('07:00')), 'not_yours')
  const tripId = await startTrip(pool, schoolId, attendant, routeId, 'to_school', at('07:00'))
  assert.equal(typeof tripId, 'number')
  assert.equal(await startTrip(pool, schoolId, attendant, routeId, 'to_home', at('07:01')), 'running')
  const trip = tripId as number

  // 2 km away from Gandhi Nagar: nothing yet. Then 200 m away, twice.
  assert.equal(await recordPosition(pool, schoolId, attendant, trip, { lat: 17.40, lng: 78.4, accuracy: 10 }, at('07:05')), 'ok')
  assert.deepEqual(await inbox(ashaParent), [])
  await recordPosition(pool, schoolId, attendant, trip, { lat: 17.418, lng: 78.4, accuracy: 10 }, at('07:10'))
  await recordPosition(pool, schoolId, attendant, trip, { lat: 17.4195, lng: 78.4, accuracy: 10 }, at('07:11'))
  assert.deepEqual((await inbox(ashaParent)).map(n => n.message), ['The Route 1 bus is near Gandhi Nagar.'])

  // The parent sees the bus while it runs, about 50 m away.
  const view = await parentView(pool, { studentId: asha, schoolId }, at('07:11'))
  assert.equal(view.route?.name, 'Route 1')
  assert.equal(view.stop?.name, 'Gandhi Nagar')
  assert.ok(view.trip && view.trip.meters !== null && view.trip.meters < 100 && view.trip.minutes === 1 && !view.trip.stale)

  assert.equal(await markRider(pool, schoolId, attendant, trip, asha, 'boarded', at('07:12')), 'ok')
  assert.equal(await markRider(pool, schoolId, attendant, trip, asha, 'boarded', at('07:13')), 'ok')
  assert.equal(await markRider(pool, schoolId, attendant, trip, asha, 'dropped', at('07:13')), 'not_on_this_trip')
  const stranger = await kid(schoolId, 'Not A Rider')
  assert.equal(await markRider(pool, schoolId, attendant, trip, stranger, 'boarded', at('07:13')), 'not_rider')

  const staffRoutes = await staffView(pool, schoolId, attendant, at('07:14'))
  assert.deepEqual(staffRoutes[0].riders.map(r => [r.name, r.boarded]), [['Asha Rao', true], ['Ravi Kumar', false]])

  assert.equal(await endTrip(pool, schoolId, attendant, trip, at('07:40')), 'ok')
  assert.equal(await endTrip(pool, schoolId, attendant, trip, at('07:41')), 'not_running')
  assert.deepEqual((await inbox(ashaParent)).map(n => n.type), ['bus_near', 'bus_boarded', 'bus_reached_school'])
  assert.equal((await inbox(ashaParent))[1].title, '🚌 Asha is on the bus')
  assert.deepEqual(await inbox(raviParent), [], 'Ravi did not board and his stop has no position')
  assert.equal((await parentView(pool, { studentId: asha, schoolId }, at('07:42'))).trip, null)
  assert.deepEqual((await parentView(pool, { studentId: asha, schoolId }, at('07:42'))).today.map(e => e.kind), ['near', 'boarded'])
  assert.equal(await recordPosition(pool, schoolId, attendant, trip, { lat: 17.4, lng: 78.4, accuracy: 5 }, at('07:45')), 'not_running')
})

test('a trip home: dropped goes to the parents; a forgotten trip stops running after 4 hours', opts, async () => {
  const { schoolId, attendant, routeId, stops } = await setup()
  const asha = await kid(schoolId, 'Asha Rao')
  await setRider(pool, schoolId, asha, routeId, stops[1].id)
  const parent = await parentOf(schoolId, asha)
  const trip = await startTrip(pool, schoolId, attendant, routeId, 'to_home', at('15:30')) as number
  await markRider(pool, schoolId, attendant, trip, asha, 'boarded', at('15:31'))
  await markRider(pool, schoolId, attendant, trip, asha, 'dropped', at('15:50'))
  assert.deepEqual((await inbox(parent)).map(n => n.type), ['bus_boarded', 'bus_dropped'])

  // Never ended: still running at 19:29, not at 19:31, and a new trip can start.
  assert.notEqual((await parentView(pool, { studentId: asha, schoolId }, at('19:29'))).trip, null)
  assert.equal((await parentView(pool, { studentId: asha, schoolId }, at('19:31'))).trip, null)
  assert.equal(typeof await startTrip(pool, schoolId, attendant, routeId, 'to_school', new Date('2026-12-29T07:00:00+05:30')), 'number')
})

test('the attendant can save a stop’s position; the school can message a route’s parents', opts, async () => {
  const { schoolId, attendant, routeId, stops } = await setup()
  assert.equal(await setStopPosition(pool, schoolId, attendant, stops[2].id, { lat: 17.43, lng: 78.41 }), true)
  assert.equal(await setStopPosition(pool, schoolId, await staff(schoolId, 'Other'), stops[2].id, { lat: 1, lng: 1 }), false)
  const [route] = await listRoutes(pool, schoolId, at('07:00'))
  assert.deepEqual([route.stops[2].lat, route.stops[2].lng], [17.43, 78.41])

  const asha = await kid(schoolId, 'Asha Rao')
  await setRider(pool, schoolId, asha, routeId, stops[0].id)
  const parent = await parentOf(schoolId, asha)
  assert.equal(await sendRouteMessage(pool, schoolId, routeId, 'The bus is 20 minutes late today.'), 1)
  assert.deepEqual(await inbox(parent), [{ type: 'bus_message', title: '🚌 Route 1 bus', message: 'The bus is 20 minutes late today.' }])
  assert.equal(await sendRouteMessage(pool, await school(), routeId, 'x'), null)
})

test('old positions are deleted when a new trip starts', opts, async () => {
  const { schoolId, attendant, routeId } = await setup()
  const old = await startTrip(pool, schoolId, attendant, routeId, 'to_school', new Date('2026-12-10T07:00:00+05:30')) as number
  await recordPosition(pool, schoolId, attendant, old, { lat: 17.4, lng: 78.4, accuracy: 5 }, new Date('2026-12-10T07:05:00+05:30'))
  await endTrip(pool, schoolId, attendant, old, new Date('2026-12-10T07:30:00+05:30'))
  await startTrip(pool, schoolId, attendant, routeId, 'to_school', at('07:00'))
  const { rowCount } = await pool.query(`SELECT 1 FROM bus_positions WHERE trip_id = $1`, [old])
  assert.equal(rowCount, 0)
})

test('#671: drivers are listed first; parents see the driver\'s name and phone, but only the name of a teacher who rides along', opts, async () => {
  const { schoolId, routeId, stops } = await setup()
  const driver = await insert(`INSERT INTO teachers (school_id, name, phone, staff_type) VALUES ($1, 'Venkat', '98480 22334', 'bus_driver')`, [schoolId])
  await pool.query(`UPDATE teachers SET phone = '90000 11111' WHERE school_id = $1 AND name = 'Ramesh'`, [schoolId])
  const list = await staffList(pool, schoolId)
  assert.deepEqual(list.map(x => [x.name, x.driver]), [['Venkat', true], ['Ramesh', false]])
  const child = await kid(schoolId, 'Asha')
  assert.equal(await setRider(pool, schoolId, child, routeId, stops[0].id), true)
  // A teacher rides along: name only.
  assert.deepEqual((await parentView(pool, { studentId: child, schoolId }, at('07:00'))).driver, { name: 'Ramesh', phone: null })
  // The bus driver runs the route: name and phone.
  const [r] = await listRoutes(pool, schoolId, at('07:00'))
  await saveRoute(pool, schoolId, { id: routeId, name: r.name, vehicleNo: r.vehicleNo, attendantId: driver, stops: r.stops })
  assert.deepEqual((await parentView(pool, { studentId: child, schoolId }, at('07:00'))).driver, { name: 'Venkat', phone: '98480 22334' })
  // A removed driver is not shown.
  await pool.query(`UPDATE teachers SET removed_at = NOW() WHERE id = $1`, [driver])
  assert.equal((await parentView(pool, { studentId: child, schoolId }, at('07:00'))).driver, null)
})
