// Schema for the daily mood check-in (#656). Called from the bottom of runIncrementalMigrations() in lib/db.ts.
// Every statement is idempotent.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>

export async function ensureMoodSchema(db: Db): Promise<void> {
  await db.query(`
    -- One answer per child per India-time day. Kept 60 days. Parents see only weekly counts, never this row.
    CREATE TABLE IF NOT EXISTS student_mood_checkins (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      mood VARCHAR(10) NOT NULL CHECK (mood IN ('great', 'okay', 'tired', 'worried', 'very_low')),
      reason VARCHAR(10) CHECK (reason IS NULL OR reason IN ('sleep', 'studies', 'friends', 'home')),
      wants_talk BOOLEAN,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (student_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_mood_checkins_day ON student_mood_checkins (day);

    -- A same-day alert to the parent and the school. At most one of each kind per child per day. Kept a year.
    CREATE TABLE IF NOT EXISTS student_mood_alerts (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      kind VARCHAR(20) NOT NULL CHECK (kind IN ('very_low', 'worried_streak')),
      wants_talk BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      handled_at TIMESTAMPTZ,
      handled_by_user_id INTEGER,
      handled_note VARCHAR(300),
      UNIQUE (student_id, day, kind)
    );
    CREATE INDEX IF NOT EXISTS idx_mood_alerts_school ON student_mood_alerts (school_id, handled_at, created_at DESC);

    -- Who at the school answers an alert. The check-in stays hidden from students until this is set.
    CREATE TABLE IF NOT EXISTS school_mood_settings (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      responder_name VARCHAR(120) NOT NULL,
      responder_email VARCHAR(255),
      responder_phone VARCHAR(20),
      updated_by_user_id INTEGER,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- OFF at every tier until a platform admin switches it on.
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('mood-checkin', 'basic', false), ('mood-checkin', 'standard', false), ('mood-checkin', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
}
