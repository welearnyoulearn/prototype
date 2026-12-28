// Schema for bus tracking (#663). Called from the bottom of runIncrementalMigrations() in lib/db.ts.
// Every statement is idempotent.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>

export async function ensureBusSchema(db: Db): Promise<void> {
  await db.query(`
    -- A school bus route and the staff member (any staff login, teaching or not) who runs its trips.
    CREATE TABLE IF NOT EXISTS bus_routes (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(80) NOT NULL,
      vehicle_no VARCHAR(30),
      attendant_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_bus_routes_school ON bus_routes (school_id);
    CREATE INDEX IF NOT EXISTS idx_bus_routes_attendant ON bus_routes (attendant_teacher_id);

    -- Stops in order. A stop's position is optional: without one there is no "near" alert or time estimate for it.
    CREATE TABLE IF NOT EXISTS bus_stops (
      id SERIAL PRIMARY KEY,
      route_id INTEGER NOT NULL REFERENCES bus_routes(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(80) NOT NULL,
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      position INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_bus_stops_route ON bus_stops (route_id, position);

    -- Which route and stop a student uses. One route per student.
    CREATE TABLE IF NOT EXISTS bus_riders (
      student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      route_id INTEGER NOT NULL REFERENCES bus_routes(id) ON DELETE CASCADE,
      stop_id INTEGER REFERENCES bus_stops(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bus_riders_route ON bus_riders (route_id);

    -- One trip at a time per route. The latest position sits on the trip so parents' screens read one row.
    CREATE TABLE IF NOT EXISTS bus_trips (
      id SERIAL PRIMARY KEY,
      route_id INTEGER NOT NULL REFERENCES bus_routes(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      direction VARCHAR(10) NOT NULL CHECK (direction IN ('to_school', 'to_home')),
      started_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ,
      last_lat DOUBLE PRECISION,
      last_lng DOUBLE PRECISION,
      last_accuracy REAL,
      last_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_bus_trips_running ON bus_trips (route_id) WHERE ended_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_bus_trips_school ON bus_trips (school_id, started_at DESC);

    -- Positions during a trip, deleted after a few days.
    CREATE TABLE IF NOT EXISTS bus_positions (
      trip_id INTEGER NOT NULL REFERENCES bus_trips(id) ON DELETE CASCADE,
      lat DOUBLE PRECISION NOT NULL,
      lng DOUBLE PRECISION NOT NULL,
      accuracy REAL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_bus_positions_trip ON bus_positions (trip_id, recorded_at);

    -- What happened to each child on a trip, so each alert goes out once. stop_id is set for 'near'.
    CREATE TABLE IF NOT EXISTS bus_trip_events (
      trip_id INTEGER NOT NULL REFERENCES bus_trips(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      kind VARCHAR(10) NOT NULL CHECK (kind IN ('near', 'boarded', 'dropped')),
      at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (trip_id, student_id, kind)
    );

    -- OFF at every tier until a platform admin switches it on.
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('bus-tracking', 'basic', false), ('bus-tracking', 'standard', false), ('bus-tracking', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
}
