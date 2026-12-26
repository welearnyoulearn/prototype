// Schema for the Weekly Test. Called from the bottom of runIncrementalMigrations() in lib/db.ts; every statement is
// idempotent. The old `weekly_tests` table belongs to the removed feature (#168) and is not used here.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>

export async function ensureWeeklyTestSchema(db: Db): Promise<void> {
  await db.query(`
    -- One test per class per week. week_start is the Sunday the test opens on.
    -- Saved together with its questions, so a row always means a test students can take.
    CREATE TABLE IF NOT EXISTS class_weekly_tests (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      week_start DATE NOT NULL,
      opens_at TIMESTAMPTZ NOT NULL,
      closes_at TIMESTAMPTZ NOT NULL,
      results_at TIMESTAMPTZ NOT NULL,
      last_notice_at TIMESTAMPTZ, -- the latest "open" or reminder notice
      results_notified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (class_id, week_start),
      CHECK (opens_at < closes_at AND closes_at <= results_at)
    );
    -- When parents were told "completed" or "missed" after the deadline.
    ALTER TABLE class_weekly_tests ADD COLUMN IF NOT EXISTS parents_notified_at TIMESTAMPTZ;
    -- results_at is when the class ranking comes out: Wednesday 7 AM. It was Thursday; tests made before the change move too.
    UPDATE class_weekly_tests SET results_at = opens_at + INTERVAL '3 days'
      WHERE results_at = opens_at + INTERVAL '4 days' AND results_notified_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_class_weekly_tests_school ON class_weekly_tests (school_id, week_start);

    -- The questions as they were asked: a copy, so a later edit in the question bank never changes an old result.
    -- source: daily = asked in that week's daily quizzes; bank = from the question bank, new to the class;
    -- earlier = fills a gap (the previous week's daily quizzes first).
    CREATE TABLE IF NOT EXISTS class_weekly_test_questions (
      id SERIAL PRIMARY KEY,
      test_id INTEGER NOT NULL REFERENCES class_weekly_tests(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      source VARCHAR(10) NOT NULL CHECK (source IN ('daily', 'bank', 'earlier')),
      question_id INTEGER REFERENCES quiz_questions(id) ON DELETE SET NULL,
      subject_name VARCHAR(255) NOT NULL,
      topic_name TEXT,
      language VARCHAR(10) NOT NULL DEFAULT 'english',
      stem TEXT NOT NULL,
      options JSONB NOT NULL,
      correct_index SMALLINT NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
      explanation TEXT,
      fingerprint VARCHAR(64) NOT NULL,
      UNIQUE (test_id, fingerprint)
    );
    CREATE INDEX IF NOT EXISTS idx_class_weekly_test_questions_bank ON class_weekly_test_questions (question_id) WHERE question_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS class_weekly_test_attempts (
      id SERIAL PRIMARY KEY,
      test_id INTEGER NOT NULL REFERENCES class_weekly_tests(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      status VARCHAR(12) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
      correct_count INTEGER,
      total_count INTEGER,
      -- TRUE when the deadline finished it, not the student.
      auto_submitted BOOLEAN NOT NULL DEFAULT FALSE,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMPTZ,
      UNIQUE (test_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS idx_class_weekly_test_attempts_student ON class_weekly_test_attempts (student_id);

    CREATE TABLE IF NOT EXISTS class_weekly_test_answers (
      attempt_id INTEGER NOT NULL REFERENCES class_weekly_test_attempts(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES class_weekly_test_questions(id) ON DELETE CASCADE,
      chosen_index SMALLINT NOT NULL CHECK (chosen_index BETWEEN 0 AND 3),
      answered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (attempt_id, question_id)
    );

    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('weekly-test', 'basic', false), ('weekly-test', 'standard', false), ('weekly-test', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
}
