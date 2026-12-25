// Schema for Screen Time and eye protection (#647). Called from the bottom of runIncrementalMigrations() in lib/db.ts.
// Every statement is idempotent.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>

export async function ensureScreenTimeSchema(db: Db): Promise<void> {
  await db.query(`
    -- What a parent chose for one child. No row means no limit and eye protection in the evenings.
    CREATE TABLE IF NOT EXISTS student_screen_time_settings (
      student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      daily_limit_minutes SMALLINT CHECK (daily_limit_minutes IS NULL OR daily_limit_minutes BETWEEN 15 AND 600),
      eye_mode VARCHAR(10) NOT NULL DEFAULT 'evening' CHECK (eye_mode IN ('evening', 'always', 'off')),
      updated_by_parent_id INTEGER REFERENCES parents(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Active seconds per child per day (India time). Only the total is kept, never what was opened.
    CREATE TABLE IF NOT EXISTS student_screen_time_days (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      seconds INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),
      last_tick_at TIMESTAMPTZ,
      PRIMARY KEY (student_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_screen_time_days_day ON student_screen_time_days (day);

    -- OFF at every tier until a platform admin switches it on.
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('screen-time', 'basic', false), ('screen-time', 'standard', false), ('screen-time', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
}
