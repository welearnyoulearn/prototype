// Schema for career guidance (#661). Called from the bottom of runIncrementalMigrations() in lib/db.ts.
// Every statement is idempotent.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>

export async function ensureCareersSchema(db: Db): Promise<void> {
  await db.query(`
    -- A student's answers to the interests activity, and the areas they point to. One row per student.
    CREATE TABLE IF NOT EXISTS student_career_interests (
      student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      answers JSONB NOT NULL DEFAULT '{}'::jsonb,
      top_areas TEXT[] NOT NULL DEFAULT '{}',
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_career_interests_school ON student_career_interests (school_id);

    -- Careers a student marked to look at later; their parent sees the same list.
    CREATE TABLE IF NOT EXISTS student_career_saved (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      career_key VARCHAR(40) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (student_id, career_key)
    );

    -- OFF at every tier until a platform admin switches it on.
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('careers', 'basic', false), ('careers', 'standard', false), ('careers', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
}
