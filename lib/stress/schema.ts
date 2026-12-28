// Schema for the stress helper (#665). Called from the bottom of runIncrementalMigrations() in lib/db.ts.
// Every statement is idempotent.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>

export async function ensureStressSchema(db: Db): Promise<void> {
  await db.query(`
    -- One stress check per child per India-time day; a later check that day replaces it. Kept 90 days.
    -- Parents see only the level per day. The answers and causes stay with the child.
    CREATE TABLE IF NOT EXISTS student_stress_checks (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      answers SMALLINT[] NOT NULL,
      score SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 20),
      level VARCHAR(10) NOT NULL CHECK (level IN ('low', 'medium', 'high')),
      causes VARCHAR(12)[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (student_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_stress_checks_day ON student_stress_checks (day);

    -- Which calming tool a child opened, per day: counts only, to see what helps.
    CREATE TABLE IF NOT EXISTS student_stress_tool_uses (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      tool VARCHAR(20) NOT NULL CHECK (tool IN ('breathing', 'grounding', 'exam_tips', 'sleep_tips')),
      uses INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (student_id, day, tool)
    );

    -- The parent alert for a run of very stressed days, at most once a week per child.
    CREATE TABLE IF NOT EXISTS student_stress_alerts (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      high_days SMALLINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_stress_alerts_student ON student_stress_alerts (student_id, day DESC);

    -- OFF at every tier until a platform admin switches it on.
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('stress-helper', 'basic', false), ('stress-helper', 'standard', false), ('stress-helper', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
}
