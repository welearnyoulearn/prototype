import { Pool, types } from 'pg'
import { matchTeacher } from './matchTeacher'
import { buildFeedbackCategoryBackfillAllQuery } from './feedback-defaults'
import { ensureNewspaperSchema } from './newspaperSchema'
import { ensureWeeklyTestSchema } from './weeklyTest/schema'
import { ensureCustomQuizSchema } from './customQuiz/schema'
import { ensureScreenTimeSchema } from './screenTime/schema'
import { ensureStudentSearchSchema } from './studentSearch/schema'
import { ensureTeacherChatSchema } from './teacherChat/schema'
import { ensureHelpSchema } from './help/schema'
import { ensureSupportSchema } from './support/schema'
import { ensureStaffSchema } from './staff/schema'
import { ensureSchoolSchema } from './school/schema'
import { ensureSalesSchema } from './sales/schema'
import { ensureStressSchema } from './stress/schema'
import { ensureExpertsSchema } from './experts/schema'
import { ensureMarketplaceSchema } from './marketplace/schema'
import { ensureMoodSchema } from './mood/schema'
import { ensureCareersSchema } from './careers/schema'
import { ensureBusSchema } from './bus/schema'
import { ensureBillPayLinkSchema } from './billPayLinksSchema'
import { ensureFeePayLinkSchema } from './feePayLinksSchema'
import { ensureQuotePayLinkSchema } from './quotePayLinksSchema'
import { ensureWhatsappCreditSchema } from './whatsappCredits/schema'
import { ensureAiAddonSchema } from './aiAddon/schema'

// Return DATE columns as plain "YYYY-MM-DD" strings instead of JS Date objects.
// Without this, pg serialises dates as UTC midnight which JSON-stringifies to
// e.g. "2026-03-30T18:30:00.000Z" in IST — .slice(0,10) then gives "2026-03-30"
// instead of "2026-03-31", causing a persistent one-day-behind display bug.
types.setTypeParser(types.builtins.DATE, (val: string) => val)

// Skip SSL only for an actual local Postgres — a local dev server almost
// always points DATABASE_URL at remote Supabase, so "local DB" and "local
// dev machine" are different things and must not share one flag.
const dbUrl = process.env.DATABASE_URL ?? ''
const isLocalDb = dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1')
// Vercel serverless: each function instance is isolated — 1 connection is enough,
// keeps us well under Supabase PgBouncer's session-mode pool_size limit. A local
// dev machine is a single long-lived process serving one developer, so it can
// hold a real pool instead of contending for 1 connection across every request.
const isVercel = process.env.VERCEL === '1'

// TLS to the database (#612). With PG_CA_CERT set (the PEM from Supabase → Database settings →
// SSL certificate; `\n` escapes allowed) the server's certificate is verified, so a machine in the
// middle can't pose as the database. Unset = encrypted but unverified, as before.
const pgCa = process.env.PG_CA_CERT?.replace(/\\n/g, '\n').trim()
const remoteSsl = pgCa ? { ca: pgCa, rejectUnauthorized: true } : { rejectUnauthorized: false }

// If individual params are set (avoids special-char URL encoding issues on Vercel),
// use them directly. Otherwise fall back to the connection string URL.
const poolConfig = (process.env.PGHOST)
  ? {
      host:     process.env.PGHOST,
      port:     parseInt(process.env.PGPORT ?? '5432'),
      database: process.env.PGDATABASE ?? 'postgres',
      user:     process.env.PGUSER,
      password: process.env.PGPASSWORD,
      ssl: remoteSsl,
      options: '-c timezone=Asia/Kolkata',
      max: isVercel ? 1 : 10,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    }
  : {
      connectionString: dbUrl,
      max: isVercel ? 1 : 10,
      idleTimeoutMillis: isVercel ? 10000 : 30000,
      connectionTimeoutMillis: isVercel ? 10000 : 5000,
      ssl: isLocalDb ? false : remoteSsl,
      options: '-c timezone=Asia/Kolkata',
    }

const pool = new Pool(poolConfig)

// Every session-timezone-dependent SQL function (CURRENT_DATE, NOW(), the
// overdue-status flips in fees/ledger/stats routes, "days until year end",
// etc.) otherwise resolves in Postgres's server default — UTC on Supabase —
// while this app's schools operate in IST (UTC+5:30). Between 00:00-05:29 IST
// that's still "yesterday" in UTC, so a bill due today could show as not-yet-
// overdue, or a year-end date comparison could be a full day off, for that
// ~5.5-hour window every single day. This project has already been bitten by
// the DATE-column half of this exact IST/UTC mismatch once (see the
// setTypeParser comment above) — this closes the other half, at the
// connection level, so every existing and future CURRENT_DATE/NOW() query is
// correct without having to patch each one individually. Supplying it in the
// startup options also avoids racing a connect-event query with the first
// application query on that client.

export default pool

// Lazy singleton — ensures bootstrap runs at most once per server process.
let _initPromise: Promise<void> | null = null
export function ensureDB(): Promise<void> {
  if (!_initPromise) {
    _initPromise = initDB().catch(err => {
      _initPromise = null // reset so it can retry next request
      throw err
    })
  }
  return _initPromise
}

// Sentinel: the last column added in the most recent migration.
// One fast round-trip replaces 100+ ALTER TABLE round-trips on every cold start.
const SCHEMA_SENTINEL_TABLE  = 'classes'
const SCHEMA_SENTINEL_COLUMN = 'deleted_at'
const BOOTSTRAP_MARKER_KEY   = 'initial_schema_bootstrap'

// ⚠️ BUMP THIS every time you add, change or remove a statement in
// SYLLABUS_SCHEMA or runIncrementalMigrations(). ⚠️
//
// Once a database records this number, initDB() stops running the ~115 idempotent
// migration statements altogether — so a new migration added WITHOUT bumping this
// silently never runs anywhere, and you will chase a "column does not exist" 500
// that reproduces on production but never locally against a fresh DB.
// Adding a migration statement and bumping this number is ONE change, not two.
const SCHEMA_VERSION = 110  // 109: WhatsApp credits: wallets, ledger, recharges and their Cashfree links, templates, campaigns (#696); 108: sales_quote_pay_links + sales_quote_pay_orders, Cashfree pay on accepted quotes (#657); 107: payment_transactions columns + fee_pay_orders, Cashfree pay links on school fees (#652); 106: saas_bill_pay_links + saas_bill_pay_orders, Cashfree pay links on bills (#650); 105: feedback round (#671): career counsellors, expert checks, 1-on-1 tuition plans, bus drivers, mood alerts parents only; 104: experts, psychologist bookings, tuitions, expert payments (#666); 103: stress helper tables (#665); 102: bus tracking tables (#663); 101: career guidance tables (#661); 100: mood check-ins, alerts and school responders (#656); 99: custom_quizzes, custom_quiz_answers; 98: class-timetable plan switch, off (#175); 97: weekly test ranking on Wednesday; 95: reward_items, reward_runs, reward_orders (#486); 94: screen time tables (#647); 93: weekly test tables; 92: sales_settings, sales_quotes, sales_kit_items (#597); 91: student_subject_levels + daily_quiz_answers.level (#633); 90: school_audit_log (#624); 89: two-step sign-in columns on users (#620)

// Records the schema level this build finished applying, on the same row as the
// bootstrap marker (no extra row, no extra round-trip to read it back).
// ON CONFLICT DO UPDATE + GREATEST keeps concurrent cold starts safe: several
// serverless instances may finish migrating at once, and during a rolling deploy an
// instance still running older code must not lower the recorded number — its
// statements are a subset of the newer build's, so the higher value stays truthful.
// GREATEST ignores NULL, so the first write over a pre-versioning row also works.
async function recordSchemaVersion(): Promise<void> {
  await pool.query(`
    INSERT INTO app_bootstrap_state (key, schema_version) VALUES ($1, $2)
    ON CONFLICT (key) DO UPDATE
      SET schema_version = GREATEST(app_bootstrap_state.schema_version, EXCLUDED.schema_version),
          completed_at   = NOW()
  `, [BOOTSTRAP_MARKER_KEY, SCHEMA_VERSION])
}

// ── Lock Supabase's public API roles out of every table ─────────────────────
// WLYL talks to Postgres only through this pool (server side). Nothing uses
// Supabase's Data API, yet Supabase grants its public `anon` and `authenticated`
// roles full rights on every table in `public` by default, so anyone holding the
// project's publishable key could read and change every row over /rest/v1.
// This revokes those grants on every table and sequence this connection owns, and
// stops future tables getting them. It runs once per database (marker row below),
// is idempotent, and does nothing on a plain Postgres where those roles don't exist.
// It never touches the app's own role, `service_role` or Supabase-owned objects.
// A failure is logged, not thrown, so it can never block the app from starting.
const SECURITY_LOCKDOWN_KEY = 'security_lockdown_v1'

async function ensureSecurityLockdown(alreadyDone: boolean): Promise<void> {
  if (alreadyDone) return
  try {
    await pool.query(`
      DO $lockdown$
      DECLARE r record;
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
           OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          RETURN;
        END IF;
        FOR r IN
          SELECT c.relname, c.relkind
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
            AND pg_get_userbyid(c.relowner) = current_user
        LOOP
          IF r.relkind = 'S' THEN
            EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, authenticated', r.relname);
          ELSE
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', r.relname);
          END IF;
        END LOOP;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
      END
      $lockdown$;
    `)
    await pool.query(
      `INSERT INTO app_bootstrap_state (key) VALUES ($1) ON CONFLICT (key) DO NOTHING`,
      [SECURITY_LOCKDOWN_KEY],
    )
  } catch (err) {
    console.warn('[db] security lockdown skipped:', err instanceof Error ? err.message : err)
  }
}

type BootstrapState = {
  tables_exist: boolean
  bootstrapped: boolean
  schema_version: number | null
  lockdown_done: boolean
}

export async function initDB() {
  // Two statements, one simple query = one round-trip. The ALTER back-fills the
  // version column onto databases that were bootstrapped before versioning existed.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_bootstrap_state (
      key TEXT PRIMARY KEY,
      completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE app_bootstrap_state ADD COLUMN IF NOT EXISTS schema_version INTEGER;
  `)

  // Every fact the branch below needs, in a single round-trip:
  //  - do the core tables exist at all (a fresh DB must CREATE before any ALTER)?
  //  - has the one-time bootstrap completed?
  //  - what schema level did the last successful migration run record?
  const state = (await pool.query<BootstrapState>(`
    SELECT
      EXISTS (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'schools') AS tables_exist,
      EXISTS (SELECT 1 FROM app_bootstrap_state WHERE key = $1)         AS bootstrapped,
      (SELECT schema_version FROM app_bootstrap_state WHERE key = $1)   AS schema_version,
      EXISTS (SELECT 1 FROM app_bootstrap_state WHERE key = $2)         AS lockdown_done
  `, [BOOTSTRAP_MARKER_KEY, SECURITY_LOCKDOWN_KEY])).rows[0]

  const isFreshDB = !state.tables_exist

  if (!isFreshDB && state.bootstrapped) {
    // Steady state. Every migration statement below is idempotent, so on an
    // up-to-date database they are ~115 no-ops — but on Vercel (max: 1 connection)
    // they serialise ahead of the request's real query on EVERY cold start, which
    // is the "loading late while login" the first request pays for. Skipping them
    // takes a cold start from ~115 round-trips to the 2 already spent above.
    // schema_version IS NULL = an existing production DB that predates versioning:
    // it must migrate once, then record the version and take the fast path after.
    if ((state.schema_version ?? 0) >= SCHEMA_VERSION) {
      await ensureSecurityLockdown(state.lockdown_done)
      return
    }
    await runIncrementalMigrations()
    await recordSchemaVersion()
    await ensureSecurityLockdown(state.lockdown_done)
    return
  }

  if (!isFreshDB) {
    // Tables exist but no bootstrap marker — check sentinel
    const { rows } = await pool.query(`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name   = $1
        AND column_name  = $2
      LIMIT 1
    `, [SCHEMA_SENTINEL_TABLE, SCHEMA_SENTINEL_COLUMN])
    if (rows.length > 0) {
      await runIncrementalMigrations()
      await recordSchemaVersion()
      await ensureSecurityLockdown(state.lockdown_done)
      return
    }
  }

  // Fresh DB or incomplete bootstrap — create all tables
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      type VARCHAR(100),
      city VARCHAR(100),
      country VARCHAR(100),
      status VARCHAR(20) DEFAULT 'active',
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS school_subscriptions (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      tier VARCHAR(20) DEFAULT 'none',
      updated_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS teachers (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      subject VARCHAR(100),
      phone VARCHAR(50),
      employee_id VARCHAR(50),
      department VARCHAR(100),
      qualification VARCHAR(200),
      date_of_joining DATE,
      status VARCHAR(20) DEFAULT 'active',
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS students (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      grade VARCHAR(20),
      section VARCHAR(10),
      roll_number VARCHAR(50),
      parent_name VARCHAR(255),
      parent_phone VARCHAR(50),
      phone VARCHAR(50),
      status VARCHAR(20) DEFAULT 'active',
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS classes (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      grade VARCHAR(20) NOT NULL,
      section VARCHAR(10) NOT NULL,
      class_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(school_id, grade, section)
    );

    CREATE TABLE IF NOT EXISTS class_subjects (
      id SERIAL PRIMARY KEY,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      subject_name VARCHAR(100) NOT NULL,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id SERIAL PRIMARY KEY,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE CASCADE,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      leave_type VARCHAR(50) NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      reason TEXT,
      status VARCHAR(20) DEFAULT 'pending',
      reviewed_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS parents (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(255),
      email VARCHAR(255),
      phone VARCHAR(50),
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS student_parents (
      id SERIAL PRIMARY KEY,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES parents(id) ON DELETE CASCADE,
      UNIQUE(student_id, parent_id)
    );

    CREATE TABLE IF NOT EXISTS timetable (
      id SERIAL PRIMARY KEY,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE CASCADE,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      day_of_week VARCHAR(10) NOT NULL,
      period_number INTEGER,
      time_from VARCHAR(10),
      time_to VARCHAR(10),
      subject VARCHAR(100),
      grade VARCHAR(20),
      section VARCHAR(10),
      room VARCHAR(50),
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS class_timetable (
      id SERIAL PRIMARY KEY,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      day_of_week VARCHAR(10) NOT NULL,
      period_number INTEGER NOT NULL,
      time_from VARCHAR(10),
      time_to VARCHAR(10),
      subject_name VARCHAR(100),
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      room VARCHAR(50),
      is_break BOOLEAN DEFAULT FALSE,
      break_label VARCHAR(50),
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      recipient_teacher_id INTEGER REFERENCES teachers(id) ON DELETE CASCADE,
      sender_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      type VARCHAR(50) NOT NULL,
      title VARCHAR(200),
      message TEXT,
      data JSONB,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS curriculum_assignments (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      grade VARCHAR(20) NOT NULL,
      curriculum_type VARCHAR(20) NOT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(school_id, grade)
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255),
      school_code VARCHAR(100) UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'school_admin',
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      first_login BOOLEAN DEFAULT TRUE,
      profile_completed BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE UNIQUE,
      full_name VARCHAR(255),
      phone VARCHAR(50),
      designation VARCHAR(100),
      bio TEXT,
      updated_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      token VARCHAR(255) UNIQUE NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      used BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `)

  // Run each migration individually so one failure doesn't block others
  const migrations = [
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS employee_id VARCHAR(50)`,
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS department VARCHAR(100)`,
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS qualification VARCHAR(200)`,
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS date_of_joining DATE`,
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS staff_type VARCHAR(20) DEFAULT 'teaching'`,
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS teaches_grades TEXT`,
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS roll_number VARCHAR(20)`,
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS parent_name VARCHAR(255)`,
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS parent_phone VARCHAR(50)`,
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS parent_email VARCHAR(255)`,
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE`,
    // Fix period_number column type if it was previously altered to NUMERIC(4,1)
    `ALTER TABLE class_timetable ALTER COLUMN period_number TYPE INTEGER USING ROUND(period_number)::INTEGER`,
    // Periods-per-week per subject (data-driven timetable generation)
    `ALTER TABLE class_subjects ADD COLUMN IF NOT EXISTS periods_per_week INTEGER DEFAULT 4`,
    // Teacher unavailability slots (hard constraint for timetable generator)
    `CREATE TABLE IF NOT EXISTS teacher_unavailability (
      id SERIAL PRIMARY KEY,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE CASCADE,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      day_of_week VARCHAR(10) NOT NULL,
      period_number INTEGER NOT NULL,
      reason TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(teacher_id, day_of_week, period_number)
    )`,
    // Ensure auth columns exist on users table (safe for existing DBs)
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS first_login BOOLEAN DEFAULT TRUE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_completed BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS school_code VARCHAR(100)`,
    // School contact details + unique school code for login
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS email VARCHAR(255)`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS address TEXT`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS school_code VARCHAR(100) UNIQUE`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS plan_start_date DATE`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS plan_end_date DATE`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS plan_amount NUMERIC(10,2)`,
    // Allow duplicate emails across users (platform admins use email, school admins use school_code)
    `CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL`,
    // Student attendance — 2 sessions per day: morning + afternoon
    `CREATE TABLE IF NOT EXISTS attendance (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      session VARCHAR(20) DEFAULT 'morning',
      status VARCHAR(20) DEFAULT 'present',
      marked_by_teacher_id INTEGER REFERENCES teachers(id),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(student_id, date, class_id, session)  -- per-session uniqueness
    )`,
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS parent_email VARCHAR(255)`,
    // If table already existed with old constraint, add session column + new unique index
    `ALTER TABLE attendance ADD COLUMN IF NOT EXISTS session VARCHAR(20) DEFAULT 'morning'`,
    `CREATE UNIQUE INDEX IF NOT EXISTS attendance_session_unique ON attendance(student_id, date, class_id, session)`,
    // Track when attendance was last marked/updated for "already marked by" feature
    `ALTER TABLE attendance ADD COLUMN IF NOT EXISTS marked_at TIMESTAMPTZ DEFAULT NOW()`,
    // Widen roll_number column to fit generated IDs like wlyl-stu-{slug}-{num}
    `ALTER TABLE students ALTER COLUMN roll_number TYPE VARCHAR(50)`,
    // Drop old attendance unique constraint that lacked session column (blocks afternoon attendance)
    `ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_student_id_date_class_id_key`,
    // Substitute teacher assignments — when a teacher is on leave, admin assigns substitutes per period
    `CREATE TABLE IF NOT EXISTS substitute_assignments (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      leave_request_id INTEGER REFERENCES leave_requests(id) ON DELETE CASCADE,
      original_teacher_id INTEGER REFERENCES teachers(id) ON DELETE CASCADE,
      substitute_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      day_of_week VARCHAR(10) NOT NULL,
      period_number INTEGER NOT NULL,
      subject_name VARCHAR(100),
      time_from VARCHAR(10),
      time_to VARCHAR(10),
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(class_id, date, period_number)
    )`,

    // ── Tasks system ───────────────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS tasks (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      title VARCHAR(255) NOT NULL,
      subject VARCHAR(100) NOT NULL,
      task_type VARCHAR(20) NOT NULL DEFAULT 'homework',
      max_marks INTEGER NOT NULL DEFAULT 10,
      instructions TEXT,
      assigned_to VARCHAR(20) DEFAULT 'all',
      status VARCHAR(20) DEFAULT 'draft',
      due_date DATE,
      due_time TIME DEFAULT '23:59:00',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_tasks_class ON tasks(class_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tasks_teacher ON tasks(teacher_id)`,
    `CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, due_date)`,

    `CREATE TABLE IF NOT EXISTS task_submissions (
      id SERIAL PRIMARY KEY,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      submitted_at TIMESTAMPTZ,
      submission_text TEXT,
      file_url VARCHAR(1000),
      file_name VARCHAR(255),
      file_public_id VARCHAR(255),
      file_size_kb INTEGER,
      score NUMERIC(5,2),
      feedback TEXT,
      status VARCHAR(20) DEFAULT 'pending',
      resubmission_requested BOOLEAN DEFAULT FALSE,
      reviewed_at TIMESTAMPTZ,
      reviewed_by INTEGER REFERENCES teachers(id),
      UNIQUE(task_id, student_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_task_subs_task ON task_submissions(task_id)`,
    `CREATE INDEX IF NOT EXISTS idx_task_subs_student ON task_submissions(student_id)`,

    `CREATE TABLE IF NOT EXISTS task_reminders (
      id SERIAL PRIMARY KEY,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      sent_by INTEGER NOT NULL REFERENCES teachers(id),
      sent_at TIMESTAMPTZ DEFAULT NOW(),
      target_type VARCHAR(20) DEFAULT 'all',
      student_count INTEGER DEFAULT 0,
      student_ids JSONB DEFAULT '[]'
    )`,
    `CREATE INDEX IF NOT EXISTS idx_task_reminders_task ON task_reminders(task_id)`,

    // ── Teacher authentication ──────────────────────────────────────────────
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255)`,
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS password_changed BOOLEAN DEFAULT FALSE`,
    `CREATE INDEX IF NOT EXISTS idx_teachers_employee_id ON teachers(employee_id, school_id)`,

    // ── Student authentication ──────────────────────────────────────────────
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255)`,
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS password_changed BOOLEAN DEFAULT FALSE`,

    // ── Doubts (student asks, teacher/AI answers) ───────────────────────────
    `CREATE TABLE IF NOT EXISTS doubts (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject VARCHAR(100) NOT NULL,
      question TEXT NOT NULL,
      task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
      ai_answer TEXT,
      teacher_answer TEXT,
      answered_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      answered_at TIMESTAMPTZ,
      status VARCHAR(20) DEFAULT 'open',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_doubts_class ON doubts(class_id, school_id)`,
    `CREATE INDEX IF NOT EXISTS idx_doubts_student ON doubts(student_id)`,
    `CREATE INDEX IF NOT EXISTS idx_doubts_status ON doubts(status, school_id)`,

    // ── Weekly AI-generated tests ────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS weekly_tests (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      week_start DATE NOT NULL,
      questions JSONB NOT NULL DEFAULT '[]',
      student_answers JSONB DEFAULT NULL,
      score INTEGER,
      max_score INTEGER,
      status VARCHAR(20) DEFAULT 'available',
      generated_at TIMESTAMPTZ DEFAULT NOW(),
      submitted_at TIMESTAMPTZ,
      UNIQUE(student_id, week_start)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_weekly_tests_student ON weekly_tests(student_id, week_start)`,
    `CREATE INDEX IF NOT EXISTS idx_weekly_tests_class ON weekly_tests(class_id, week_start)`,

    // ── Notifications: add student recipient support ──────────────────────────
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_student_id INTEGER REFERENCES students(id) ON DELETE CASCADE`,

    // ── Doubt live chat messages ─────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS doubt_messages (
      id SERIAL PRIMARY KEY,
      doubt_id INTEGER NOT NULL REFERENCES doubts(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      sender_type VARCHAR(10) NOT NULL CHECK (sender_type IN ('student', 'teacher')),
      sender_id INTEGER NOT NULL,
      sender_name VARCHAR(100) NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_doubt_messages_doubt ON doubt_messages(doubt_id, created_at)`,
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ`,
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ`,
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS resolved_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL`,
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS message_count INTEGER DEFAULT 0`,

    // ── Doubt resolution: final answer + teacher-close flow ──────────────────
    `ALTER TABLE doubt_messages ADD COLUMN IF NOT EXISTS is_final_answer BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS closed_by_teacher BOOLEAN DEFAULT FALSE`,

    // ── Doubt: class FAQ & pattern tracking ──────────────────────────────────
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS is_class_faq BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS faq_set_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL`,

    // ── Peer doubt anonymization: upvotes ────────────────────────────────────
    `ALTER TABLE doubts ADD COLUMN IF NOT EXISTS upvote_count INTEGER DEFAULT 0`,
    `CREATE TABLE IF NOT EXISTS doubt_upvotes (
      id SERIAL PRIMARY KEY,
      doubt_id INTEGER NOT NULL REFERENCES doubts(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(doubt_id, student_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_doubt_upvotes_doubt ON doubt_upvotes(doubt_id)`,

    // ── Daily Newspaper (pre-written topic bank, rotated by date) ────────────
    `CREATE TABLE IF NOT EXISTS daily_newspapers (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      title VARCHAR(255) NOT NULL,
      subtitle VARCHAR(255),
      content TEXT NOT NULL,
      fun_fact TEXT,
      quiz_question TEXT,
      quiz_answer TEXT,
      topic VARCHAR(100),
      category VARCHAR(50),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, date)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_newspapers_date ON daily_newspapers(school_id, date)`,

    `CREATE TABLE IF NOT EXISTS student_newspaper_reads (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      newspaper_id INTEGER NOT NULL REFERENCES daily_newspapers(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      completed_at TIMESTAMPTZ DEFAULT NOW(),
      points_awarded INTEGER DEFAULT 0,
      UNIQUE(student_id, newspaper_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_newspaper_reads_student ON student_newspaper_reads(student_id)`,

    // ── Student Rewards: points, badges, streaks ─────────────────────────────
    `CREATE TABLE IF NOT EXISTS student_points (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      action_type VARCHAR(50) NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      reference_id INTEGER,
      reference_type VARCHAR(50),
      earned_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_student_points_student ON student_points(student_id, school_id)`,

    `CREATE TABLE IF NOT EXISTS student_badges (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      badge_type VARCHAR(50) NOT NULL,
      earned_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(student_id, badge_type)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_student_badges_student ON student_badges(student_id)`,

    `CREATE TABLE IF NOT EXISTS student_streaks (
      student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      current_streak INTEGER DEFAULT 0,
      longest_streak INTEGER DEFAULT 0,
      last_activity_date DATE
    )`,


    // ── Exam Marks System ────────────────────────────────────────────────────
    // Status lifecycle (v2, see EXAM-MARKS-FEATURE-README.md):
    //   scheduled -> collecting -> teacher_reviewed -> released
    // 'scheduled': exam created, marks entry not yet open (before exam_date).
    // 'collecting': exam_date has passed (or admin force-opened it), subject
    //   teachers can enter/submit marks.
    // 'teacher_reviewed': every subject submitted and the class teacher has
    //   reviewed and forwarded to school admin — marks are frozen from here on,
    //   NOT yet visible to students/parents.
    // 'released': school admin's final release — this is what actually makes
    //   results visible to students and parents. Terminal; no un-release.
    // created_by is nullable because exams are now admin-created; created_by
    // is who technically owns the row for legacy/audit purposes only — the
    // real "who can act on this" check is role-based (see lib/examsAuth.ts),
    // not an identity match against this column.
    `CREATE TABLE IF NOT EXISTS exam_records (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      created_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      created_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      exam_group_id UUID,
      exam_name VARCHAR(200) NOT NULL,
      exam_type VARCHAR(50) NOT NULL DEFAULT 'unit_test',
      exam_date DATE,
      passing_pct INTEGER NOT NULL DEFAULT 35,
      status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
      entry_opened_at TIMESTAMPTZ,
      teacher_reviewed_at TIMESTAMPTZ,
      teacher_reviewed_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      released_at TIMESTAMPTZ,
      released_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      published_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    // class_subject_id links a subject slot back to the real class_subjects
    // catalog entry, closing the old "subject_name is a free string with no
    // FK" gap — an exam can now only be assigned a subject a class actually
    // teaches. subject_name stays as a denormalized display copy (so the row
    // still reads correctly even if the subject is later renamed/removed from
    // class_subjects) but is no longer the join key for new code.
    `CREATE TABLE IF NOT EXISTS exam_subjects (
      id SERIAL PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      class_subject_id INTEGER REFERENCES class_subjects(id) ON DELETE SET NULL,
      subject_name VARCHAR(100) NOT NULL,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      teacher_name VARCHAR(100),
      max_marks INTEGER NOT NULL DEFAULT 100,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      submitted_at TIMESTAMPTZ,
      submitted_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      reopened_at TIMESTAMPTZ,
      reopened_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      UNIQUE(exam_id, subject_name)
    )`,
    `CREATE TABLE IF NOT EXISTS exam_marks (
      id SERIAL PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject_name VARCHAR(100) NOT NULL,
      marks_obtained NUMERIC(5,2),
      is_absent BOOLEAN NOT NULL DEFAULT FALSE,
      entered_by INTEGER REFERENCES teachers(id),
      entered_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(exam_id, student_id, subject_name)
    )`,
    // parent_id links an acknowledgement to a real, authenticated parent
    // account (student_parents) rather than a typed name — closes the gap
    // where a student could sign off on behalf of a parent who never saw it.
    // parent_name/parent_phone are kept as a display snapshot (a parent's
    // name at ack time), not the identity check.
    `CREATE TABLE IF NOT EXISTS parent_mark_acks (
      id SERIAL PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES parents(id) ON DELETE SET NULL,
      school_id INTEGER NOT NULL,
      parent_name VARCHAR(100),
      parent_phone VARCHAR(20),
      acknowledged_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(exam_id, student_id)
    )`,
    // Nudge log for "remind unacknowledged parent" — lets the class teacher's
    // UI show "nudged 2 days ago" instead of firing a fresh notification on
    // every click with no memory of the last one.
    `CREATE TABLE IF NOT EXISTS parent_mark_ack_nudges (
      id SERIAL PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      nudged_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      nudged_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_exam_records_class ON exam_records(class_id, school_id)`,
    `CREATE INDEX IF NOT EXISTS idx_exam_records_group ON exam_records(exam_group_id)`,
    `CREATE INDEX IF NOT EXISTS idx_exam_marks_student ON exam_marks(student_id, exam_id)`,
    `CREATE INDEX IF NOT EXISTS idx_parent_mark_ack_nudges_exam_student ON parent_mark_ack_nudges(exam_id, student_id)`,

    // ── Timetable generation tracking ────────────────────────────────────────
    // Tracks when each class's timetable was generated (enables one-time lock in UI)
    `ALTER TABLE classes ADD COLUMN IF NOT EXISTS timetable_generated_at TIMESTAMPTZ`,
    `ALTER TABLE classes ADD COLUMN IF NOT EXISTS timetable_generated_by VARCHAR(50)`,

    // ── Teacher unavailability: ensure school_id index for fast lookup ────────
    `CREATE INDEX IF NOT EXISTS idx_teacher_unavail_school ON teacher_unavailability(school_id, teacher_id)`,

    // ── class_timetable: unique constraint on (class_id, day_of_week, period_number) ─
    // Prevents duplicate slots from being inserted during generation retries
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_class_timetable_slot
       ON class_timetable(class_id, day_of_week, period_number)`,

    // ── timetable (teacher view): unique constraint to prevent duplicates ─────
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_timetable_teacher_slot
       ON timetable(teacher_id, school_id, day_of_week, period_number)`,

    // ── School schedule settings (dynamic periods + break configuration) ──────
    `CREATE TABLE IF NOT EXISTS school_schedule_settings (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      periods_per_day INTEGER NOT NULL DEFAULT 8,
      start_time VARCHAR(5) NOT NULL DEFAULT '08:30',
      end_time VARCHAR(5) NOT NULL DEFAULT '17:00',
      morning_break_after_period INTEGER NOT NULL DEFAULT 3,
      morning_break_duration INTEGER NOT NULL DEFAULT 15,
      lunch_after_period INTEGER NOT NULL DEFAULT 5,
      lunch_duration INTEGER NOT NULL DEFAULT 45,
      afternoon_break_after_period INTEGER NOT NULL DEFAULT 7,
      afternoon_break_duration INTEGER NOT NULL DEFAULT 10,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `ALTER TABLE class_timetable ADD COLUMN IF NOT EXISTS is_manual BOOLEAN DEFAULT FALSE`,
    // class_subjects: unique constraint required for ON CONFLICT (class_id, subject_name)
    `CREATE UNIQUE INDEX IF NOT EXISTS class_subjects_class_subject_key ON class_subjects(class_id, subject_name)`,
    // source column: richer flag replacing is_manual boolean
    // Values: 'auto' (generator), 'manual' (admin edited), 'cloned' (copied from another class), 'master' (reserved for future)
    `ALTER TABLE class_timetable ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'auto'`,
    // Backfill: existing manual slots → source='manual', rest → source='auto'
    `UPDATE class_timetable SET source = CASE WHEN is_manual = TRUE THEN 'manual' ELSE 'auto' END WHERE source IS NULL OR source = 'auto'`,
    // Index for fast conflict detection queries
    `CREATE INDEX IF NOT EXISTS idx_class_timetable_teacher_slot ON class_timetable(school_id, teacher_id, day_of_week, period_number) WHERE teacher_id IS NOT NULL AND is_break = FALSE`,

    // ── Timetable version system ─────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS timetable_versions (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(200) NOT NULL DEFAULT 'Draft',
      status VARCHAR(20) NOT NULL DEFAULT 'draft',
      is_active BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      circulated_at TIMESTAMPTZ
    )`,
    `CREATE INDEX IF NOT EXISTS idx_timetable_versions_school ON timetable_versions(school_id)`,

    // ── Class timetable mode tracking (master/slave/independent) ─────────────
    `CREATE TABLE IF NOT EXISTS class_timetable_modes (
      id SERIAL PRIMARY KEY,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      mode VARCHAR(20) NOT NULL DEFAULT 'slave',
      master_source_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(class_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_class_timetable_modes_school ON class_timetable_modes(school_id)`,

    // ── Extend class_timetable with lock support ─────────────────────────────
    `ALTER TABLE class_timetable ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT FALSE`,

    // ── Named schedule templates (multiple saved schedules per school) ─────────
    // Admins can save multiple templates (e.g. "Full Day", "Half Day") and select
    // one when generating a class timetable instead of always using the school default.
    `CREATE TABLE IF NOT EXISTS schedule_templates (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL,
      settings JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, name)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_schedule_templates_school ON schedule_templates(school_id)`,

    // ── Circulation tracking — records when each class timetable was last published ─
    `ALTER TABLE classes ADD COLUMN IF NOT EXISTS timetable_circulated_at TIMESTAMPTZ`,

    // ── Announcements / circulars board ──────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS announcements (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title VARCHAR(200) NOT NULL,
      content TEXT NOT NULL,
      announcement_type VARCHAR(30) NOT NULL DEFAULT 'general',
      target_audience VARCHAR(20) NOT NULL DEFAULT 'all',
      priority VARCHAR(20) NOT NULL DEFAULT 'normal',
      created_by_name VARCHAR(100),
      expires_at DATE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_announcements_school ON announcements(school_id, created_at DESC)`,

    // ── Academic calendar (holidays, events, meetings) ───────────────────────
    `CREATE TABLE IF NOT EXISTS school_calendar (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title VARCHAR(200) NOT NULL,
      event_date DATE NOT NULL,
      end_date DATE,
      event_type VARCHAR(30) NOT NULL DEFAULT 'event',
      color VARCHAR(20) DEFAULT 'blue',
      description TEXT,
      all_day BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_calendar_school ON school_calendar(school_id, event_date)`,

    // ── Schools: branding + grading scheme ───────────────────────────────────
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS logo_url VARCHAR(500)`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS grading_scheme JSONB DEFAULT '[]'`,

    // ── Academic years ────────────────────────────────────────────────────────
    // Tracks each academic year for a school. is_current=true marks the active year.
    `CREATE TABLE IF NOT EXISTS academic_years (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      label VARCHAR(20) NOT NULL,        -- e.g. "2024-25"
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      is_current BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, label)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_academic_years_school ON academic_years(school_id)`,

    // ── Student class history ─────────────────────────────────────────────────
    // Immutable snapshot: which grade+section a student was in for each academic year.
    // Written once per year during rollover. Never updated — permanent audit trail.
    `CREATE TABLE IF NOT EXISTS student_class_history (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      grade VARCHAR(20) NOT NULL,
      section VARCHAR(10) NOT NULL,
      promoted_to_grade VARCHAR(20),     -- NULL if graduated, grade+1 if promoted
      promoted_at TIMESTAMPTZ,
      UNIQUE(student_id, academic_year_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_student_class_history_student ON student_class_history(student_id)`,
    `CREATE INDEX IF NOT EXISTS idx_student_class_history_year ON student_class_history(academic_year_id, school_id)`,

    // ── Platform audit log ────────────────────────────────────────────────────
    // Permanent record of every create/update/delete action taken by platform admins.
    `CREATE TABLE IF NOT EXISTS platform_audit_log (
      id SERIAL PRIMARY KEY,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_email VARCHAR(200),
      action VARCHAR(50) NOT NULL,          -- e.g. 'create_school', 'update_subscription', 'delete_school', 'reset_password'
      entity_type VARCHAR(50) NOT NULL,     -- 'school', 'subscription', 'user'
      entity_id INTEGER,
      entity_name VARCHAR(200),
      details JSONB DEFAULT '{}',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON platform_audit_log(actor_id)`,
    `CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON platform_audit_log(entity_type, entity_id)`,
    `CREATE INDEX IF NOT EXISTS idx_audit_log_created ON platform_audit_log(created_at DESC)`,

    // ── Plan feature assignments ───────────────────────────────────────────────
    // Stores which features are enabled for each plan tier.
    // Platform admin configures this; school admin sidebar reflects it.
    `CREATE TABLE IF NOT EXISTS plan_features (
      id SERIAL PRIMARY KEY,
      feature_key VARCHAR(50) NOT NULL,
      tier VARCHAR(20) NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(feature_key, tier)
    )`,

    // ── Fee Management ────────────────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS fee_categories (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL,
      description TEXT,
      frequency VARCHAR(20) NOT NULL DEFAULT 'annual',  -- monthly|quarterly|annual|one_time
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, name)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_fee_categories_school ON fee_categories(school_id)`,

    `CREATE TABLE IF NOT EXISTS fee_structures (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      fee_category_id INTEGER NOT NULL REFERENCES fee_categories(id) ON DELETE CASCADE,
      grade VARCHAR(20) NOT NULL,
      amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      due_day INTEGER DEFAULT 10,           -- day of month due (for monthly fees)
      academic_year VARCHAR(10) NOT NULL,   -- e.g. "2025-26"
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, fee_category_id, grade, academic_year)
    )`,

    `CREATE TABLE IF NOT EXISTS student_fee_ledger (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      fee_category_id INTEGER NOT NULL REFERENCES fee_categories(id),
      fee_structure_id INTEGER REFERENCES fee_structures(id),
      academic_year VARCHAR(10) NOT NULL,
      period_label VARCHAR(50),             -- e.g. "April 2026", "Q1 2026", "2025-26"
      amount_due NUMERIC(10,2) NOT NULL DEFAULT 0,
      amount_paid NUMERIC(10,2) NOT NULL DEFAULT 0,
      due_date DATE,
      status VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending|paid|partial|overdue|waived
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_fee_ledger_student ON student_fee_ledger(student_id)`,
    `CREATE INDEX IF NOT EXISTS idx_fee_ledger_school ON student_fee_ledger(school_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_fee_ledger_year ON student_fee_ledger(school_id, academic_year)`,
    `ALTER TABLE student_fee_ledger ADD COLUMN IF NOT EXISTS waiver_amount NUMERIC(10,2) NOT NULL DEFAULT 0`,

    `CREATE TABLE IF NOT EXISTS fee_payments (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      ledger_id INTEGER NOT NULL REFERENCES student_fee_ledger(id) ON DELETE CASCADE,
      amount NUMERIC(10,2) NOT NULL,
      payment_mode VARCHAR(20) NOT NULL DEFAULT 'cash',  -- cash|cheque|dd|online|upi
      payment_status VARCHAR(20) NOT NULL DEFAULT 'completed', -- completed|pending_verification
      receipt_number VARCHAR(50) UNIQUE,
      transaction_ref VARCHAR(200),         -- cheque no / UTR / UPI ref
      paid_date DATE NOT NULL DEFAULT CURRENT_DATE,
      collected_by_name VARCHAR(100),
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_fee_payments_student ON fee_payments(student_id)`,
    `CREATE INDEX IF NOT EXISTS idx_fee_payments_school ON fee_payments(school_id, paid_date DESC)`,

    `CREATE TABLE IF NOT EXISTS fee_waivers (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      ledger_id INTEGER REFERENCES student_fee_ledger(id) ON DELETE CASCADE,
      waiver_type VARCHAR(30) NOT NULL DEFAULT 'percentage', -- percentage|fixed_amount|full
      waiver_value NUMERIC(10,2) DEFAULT 0,
      waiver_amount NUMERIC(10,2) DEFAULT 0,
      reason TEXT NOT NULL,
      granted_by_name VARCHAR(100),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `ALTER TABLE fee_waivers ADD COLUMN IF NOT EXISTS waiver_amount NUMERIC(10,2) DEFAULT 0`,
    `ALTER TABLE fee_waivers ADD COLUMN IF NOT EXISTS granted_by_name VARCHAR(100)`,
    `ALTER TABLE fee_waivers ADD COLUMN IF NOT EXISTS is_revoked    BOOLEAN     NOT NULL DEFAULT FALSE`,
    `ALTER TABLE fee_waivers ADD COLUMN IF NOT EXISTS revoked_by    TEXT`,
    `ALTER TABLE fee_waivers ADD COLUMN IF NOT EXISTS revoked_at    TIMESTAMPTZ`,
    `ALTER TABLE fee_waivers ADD COLUMN IF NOT EXISTS revoke_reason TEXT`,

    // ── Receipt number sequence ───────────────────────────────────────────────
    `CREATE SEQUENCE IF NOT EXISTS receipt_number_seq START 1000`,

    // ── Report Cards ──────────────────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS report_card_config (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      show_attendance BOOLEAN DEFAULT TRUE,
      show_rank BOOLEAN DEFAULT TRUE,
      show_remarks BOOLEAN DEFAULT TRUE,
      show_grade_points BOOLEAN DEFAULT TRUE,
      grading_scheme JSONB DEFAULT '[
        {"min":90,"max":100,"grade":"A+","points":10,"label":"Outstanding"},
        {"min":75,"max":89,"grade":"A","points":9,"label":"Excellent"},
        {"min":60,"max":74,"grade":"B","points":8,"label":"Very Good"},
        {"min":50,"max":59,"grade":"C","points":7,"label":"Good"},
        {"min":40,"max":49,"grade":"D","points":6,"label":"Satisfactory"},
        {"min":0,"max":39,"grade":"F","points":0,"label":"Needs Improvement"}
      ]',
      header_text TEXT DEFAULT 'Progress Report',
      footer_text TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,

    `CREATE TABLE IF NOT EXISTS report_card_remarks (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      class_teacher_remark TEXT,
      conduct VARCHAR(30) DEFAULT 'Good',    -- Excellent|Good|Satisfactory|Needs Improvement
      attendance_remark TEXT,
      next_term_advice TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(student_id, exam_id)
    )`,

    // ── Student portal activity tracking ──────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS student_portal_sessions (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      started_at TIMESTAMPTZ DEFAULT NOW(),
      ended_at TIMESTAMPTZ,
      duration_minutes INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_portal_sessions_student ON student_portal_sessions(student_id, started_at DESC)`,

    `CREATE TABLE IF NOT EXISTS student_portal_activity (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      session_id INTEGER REFERENCES student_portal_sessions(id) ON DELETE CASCADE,
      action_type VARCHAR(50) NOT NULL,   -- page_view|task_view|task_submit|test_start|test_submit|doubt_ask|marks_view|fee_view
      action_detail VARCHAR(200),         -- e.g. "Math Assignment", "Weekly Science Test"
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_portal_activity_student ON student_portal_activity(student_id, created_at DESC)`,

    // ── TV/Kiosk Display Tokens ───────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS display_tokens (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      token VARCHAR(64) NOT NULL UNIQUE,
      label VARCHAR(100),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      last_used_at TIMESTAMPTZ
    )`,
    `CREATE INDEX IF NOT EXISTS idx_display_tokens_school ON display_tokens(school_id)`,
    `CREATE INDEX IF NOT EXISTS idx_display_tokens_token ON display_tokens(token)`,

    // ── Soft-delete for schools ───────────────────────────────────────────────
    // Instead of hard deleting, we mark deleted_at so platform admin retains all history.
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS idx_schools_deleted ON schools(deleted_at) WHERE deleted_at IS NOT NULL`,

    // ── Soft-delete for teachers ─────────────────────────────────────────────
    `ALTER TABLE teachers ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ`,

    // ── School default subject sets ───────────────────────────────────────────
    // Admins define subject templates per grade range; auto-applied when creating classes
    `CREATE TABLE IF NOT EXISTS school_subject_templates (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL,
      from_grade INTEGER NOT NULL DEFAULT 1,
      to_grade INTEGER NOT NULL DEFAULT 10,
      subjects JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_subject_templates_school ON school_subject_templates(school_id)`,

    // ── Per-template timetables ───────────────────────────────────────────────
    `ALTER TABLE class_timetable ADD COLUMN IF NOT EXISTS template_id INTEGER`,
    `DO $$ BEGIN
       IF NOT EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conname = 'class_timetable_template_id_fkey'
           AND conrelid = 'class_timetable'::regclass
       ) THEN
         ALTER TABLE class_timetable
           ADD CONSTRAINT class_timetable_template_id_fkey
           FOREIGN KEY (template_id) REFERENCES schedule_templates(id) ON DELETE SET NULL;
       END IF;
     END $$`,
    `DROP INDEX IF EXISTS idx_class_timetable_slot`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_class_timetable_slot ON class_timetable(class_id, day_of_week, period_number, COALESCE(template_id, 0))`,

    // ── AI Chat Sessions (student floating chat — visible to parents) ───────────
    `CREATE TABLE IF NOT EXISTS ai_chat_sessions (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject VARCHAR(100),
      messages JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_student ON ai_chat_sessions(student_id, created_at DESC)`,

    // ── Teacher AI chat sessions (professional assistant, not parent-visible) ────
    `CREATE TABLE IF NOT EXISTS teacher_ai_sessions (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      context VARCHAR(100),
      messages JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_teacher_ai_sessions_teacher ON teacher_ai_sessions(teacher_id, created_at DESC)`,

    // HOD (Head of Department) management was removed — class_subjects
    // (class + subject + teacher) is now the single source of truth for
    // teacher syllabus visibility. department_hods was never wired to a live
    // API route or UI beyond the orphaned HODSyllabus.tsx component.
    `DROP TABLE IF EXISTS department_hods`,

    // ── Soft-delete for classes ───────────────────────────────────────────────
    `ALTER TABLE classes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS idx_classes_deleted ON classes(deleted_at) WHERE deleted_at IS NOT NULL`,

    // ── Textbook Library: store extracted PDF text for AI context ─────────────
    // One row per uploaded PDF, keyed by school + grade + subject.
    `CREATE TABLE IF NOT EXISTS textbook_library (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      grade VARCHAR(10) NOT NULL,
      subject VARCHAR(100) NOT NULL,
      book_title VARCHAR(255),
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(500),
      total_chunks INTEGER DEFAULT 0,
      total_chars INTEGER DEFAULT 0,
      uploaded_by_name VARCHAR(100),
      uploaded_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, grade, subject, file_name)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_textbook_library_school ON textbook_library(school_id, grade, subject)`,

    // Chunks: extracted text split into ~1500-char pieces; full-text search via GIN
    `CREATE TABLE IF NOT EXISTS textbook_chunks (
      id SERIAL PRIMARY KEY,
      textbook_id INTEGER NOT NULL REFERENCES textbook_library(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      grade VARCHAR(10) NOT NULL,
      subject VARCHAR(100) NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      page_hint INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_textbook_chunks_book ON textbook_chunks(textbook_id, chunk_index)`,
    `CREATE INDEX IF NOT EXISTS idx_textbook_chunks_school ON textbook_chunks(school_id, grade, subject)`,
    `CREATE INDEX IF NOT EXISTS idx_textbook_chunks_fts ON textbook_chunks USING GIN (to_tsvector('english', content))`,

    // ── Plan Pricing ──────────────────────────────────────────────────────────────
    // Extends the existing tier system (school_subscriptions.tier) with pricing,
    // quotas and capability flags. Does NOT replace school_subscriptions.
    `CREATE TABLE IF NOT EXISTS plan_pricing (
      id SERIAL PRIMARY KEY,
      tier VARCHAR(20) NOT NULL UNIQUE,
      display_name VARCHAR(50) NOT NULL,
      monthly_price NUMERIC(10,2) NOT NULL DEFAULT 0,
      included_whatsapp_messages INTEGER NOT NULL DEFAULT 0,
      whatsapp_overage_rate NUMERIC(10,4) NOT NULL DEFAULT 0,
      online_payments_included BOOLEAN NOT NULL DEFAULT FALSE,
      whatsapp_included BOOLEAN NOT NULL DEFAULT FALSE,
      usage_billing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `INSERT INTO plan_pricing (tier, display_name, monthly_price, included_whatsapp_messages, whatsapp_overage_rate, online_payments_included, whatsapp_included, usage_billing_enabled)
     VALUES
       ('none',     'No Plan',  0,    0,    0,    false, false, false),
       ('basic',    'Basic',    499,  0,    0,    false, false, false),
       ('standard', 'Standard', 999,  1000, 0.20, true,  true,  true),
       ('premium',  'Premium',  1999, 5000, 0.20, true,  true,  true)
     ON CONFLICT (tier) DO NOTHING`,

    // ── Per-school feature overrides ──────────────────────────────────────────────
    // Overrides tier-level plan_features on a per-school basis.
    // Only used for: online-payments, whatsapp, saas-billing.
    // All other features continue to be governed by plan_features unchanged.
    `CREATE TABLE IF NOT EXISTS school_feature_overrides (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      feature_key VARCHAR(50) NOT NULL,
      enabled BOOLEAN NOT NULL,
      updated_by TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, feature_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_feature_overrides_school ON school_feature_overrides(school_id)`,

    // ── Cashfree configuration (per school) ───────────────────────────────────────
    // Schools connect their own Cashfree account — money flows school → bank directly.
    // Secret is AES-256-GCM encrypted; never stored or returned in plaintext.
    `CREATE TABLE IF NOT EXISTS school_payment_config (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      cashfree_app_id TEXT,
      cashfree_secret_encrypted TEXT,
      cashfree_env VARCHAR(10) NOT NULL DEFAULT 'sandbox',
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,

    // ── Payment transactions (school fee collection via Cashfree) ─────────────────
    // Tracks online payment links created for parents. On PAID: creates fee_payments row.
    `CREATE TABLE IF NOT EXISTS payment_transactions (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      ledger_ids INTEGER[] NOT NULL,
      cashfree_order_id VARCHAR(100) NOT NULL UNIQUE,
      cashfree_payment_id VARCHAR(100),
      amount NUMERIC(10,2) NOT NULL,
      currency VARCHAR(3) NOT NULL DEFAULT 'INR',
      status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
      idempotency_key VARCHAR(100) NOT NULL UNIQUE,
      payment_link TEXT,
      payment_link_expiry TIMESTAMPTZ,
      parent_name VARCHAR(255),
      parent_phone VARCHAR(50),
      parent_email VARCHAR(255),
      failure_reason TEXT,
      webhook_received_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_payment_txn_school ON payment_transactions(school_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_payment_txn_student ON payment_transactions(student_id)`,
    `CREATE INDEX IF NOT EXISTS idx_payment_txn_order ON payment_transactions(cashfree_order_id)`,

    // ── Webhook log (Cashfree) ────────────────────────────────────────────────────
    // All incoming webhooks logged before processing for idempotency and audit.
    `CREATE TABLE IF NOT EXISTS payment_webhook_log (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      cashfree_order_id VARCHAR(100),
      event_type VARCHAR(50),
      raw_payload JSONB NOT NULL DEFAULT '{}',
      signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
      processed BOOLEAN NOT NULL DEFAULT FALSE,
      processing_error TEXT,
      received_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_webhook_log_order ON payment_webhook_log(cashfree_order_id)`,
    `CREATE INDEX IF NOT EXISTS idx_webhook_log_received ON payment_webhook_log(received_at DESC)`,

    // ── WhatsApp configuration (per school) ───────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS school_whatsapp_config (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      provider VARCHAR(20) NOT NULL DEFAULT 'meta',
      access_token_encrypted TEXT,
      phone_number_id VARCHAR(50),
      waba_id VARCHAR(50),
      fee_reminder_template VARCHAR(100),
      payment_receipt_template VARCHAR(100),
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `ALTER TABLE school_whatsapp_config ADD COLUMN IF NOT EXISTS access_token_encrypted TEXT`,
    `ALTER TABLE school_whatsapp_config ADD COLUMN IF NOT EXISTS phone_number_id VARCHAR(50)`,
    `ALTER TABLE school_whatsapp_config ADD COLUMN IF NOT EXISTS waba_id VARCHAR(50)`,
    `ALTER TABLE school_whatsapp_config ADD COLUMN IF NOT EXISTS fee_reminder_template VARCHAR(100)`,
    `ALTER TABLE school_whatsapp_config ADD COLUMN IF NOT EXISTS payment_receipt_template VARCHAR(100)`,

    // ── WhatsApp messages (audit trail + delivery tracking) ───────────────────────
    `CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      sent_by_user_id INTEGER,
      sent_by_name TEXT,
      recipient_phone VARCHAR(20) NOT NULL,
      recipient_name TEXT,
      message_type VARCHAR(50) NOT NULL,
      template_name VARCHAR(100),
      template_params JSONB DEFAULT '{}',
      provider VARCHAR(20) NOT NULL,
      provider_message_id TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'queued',
      failure_reason TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      sent_at TIMESTAMPTZ,
      delivered_at TIMESTAMPTZ,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_school ON whatsapp_messages(school_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_type ON whatsapp_messages(school_id, message_type)`,
    `CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_status ON whatsapp_messages(school_id, status)`,

    // ── WhatsApp usage summary (monthly rollup for billing) ───────────────────────
    `CREATE TABLE IF NOT EXISTS whatsapp_usage_summary (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      year_month VARCHAR(7) NOT NULL,
      message_type VARCHAR(50) NOT NULL,
      sent_count INTEGER NOT NULL DEFAULT 0,
      delivered_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      UNIQUE(school_id, year_month, message_type)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_whatsapp_usage_school ON whatsapp_usage_summary(school_id, year_month)`,

    // ── Billing cycles (SaaS — school pays platform) ──────────────────────────────
    // Created when a school is assigned a usage-billing-enabled plan.
    // Platform Admin manually closes and invoices each cycle.
    `CREATE TABLE IF NOT EXISTS billing_cycles (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      cycle_start DATE NOT NULL,
      cycle_end DATE NOT NULL,
      tier VARCHAR(20) NOT NULL,
      plan_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
      included_whatsapp INTEGER NOT NULL DEFAULT 0,
      overage_rate NUMERIC(10,4) NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      closed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_billing_cycles_school ON billing_cycles(school_id, status)`,

    // ── Usage ledger (per-event billable record) ──────────────────────────────────
    `CREATE TABLE IF NOT EXISTS usage_ledger (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      billing_cycle_id INTEGER NOT NULL REFERENCES billing_cycles(id) ON DELETE CASCADE,
      event_type VARCHAR(50) NOT NULL,
      quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
      reference_id INTEGER,
      reference_type VARCHAR(30),
      is_billable BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_usage_ledger_cycle ON usage_ledger(billing_cycle_id)`,
    `CREATE INDEX IF NOT EXISTS idx_usage_ledger_school ON usage_ledger(school_id, created_at DESC)`,

    // ── SaaS invoices ─────────────────────────────────────────────────────────────
    // Generated manually by Platform Admin after reviewing the billing cycle.
    `CREATE TABLE IF NOT EXISTS saas_invoices (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      billing_cycle_id INTEGER NOT NULL REFERENCES billing_cycles(id),
      invoice_number VARCHAR(50) NOT NULL UNIQUE,
      invoice_date DATE NOT NULL,
      due_date DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
      plan_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
      whatsapp_included INTEGER NOT NULL DEFAULT 0,
      whatsapp_used INTEGER NOT NULL DEFAULT 0,
      whatsapp_overage INTEGER NOT NULL DEFAULT 0,
      overage_charge NUMERIC(10,2) NOT NULL DEFAULT 0,
      total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      notes TEXT,
      generated_by TEXT,
      generated_at TIMESTAMPTZ,
      sent_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_saas_invoices_school ON saas_invoices(school_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_saas_invoices_status ON saas_invoices(status, due_date)`,

    // ── SaaS invoice line items ───────────────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS saas_invoice_items (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES saas_invoices(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      item_type VARCHAR(50) NOT NULL,
      description TEXT NOT NULL,
      quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
      unit_rate NUMERIC(10,4) NOT NULL DEFAULT 0,
      amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,

    // ── SaaS payments (school pays platform — manually recorded in v1) ────────────
    `CREATE TABLE IF NOT EXISTS saas_payments (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES saas_invoices(id),
      amount NUMERIC(10,2) NOT NULL,
      payment_mode VARCHAR(30) NOT NULL,
      transaction_ref TEXT,
      payment_date DATE NOT NULL,
      recorded_by TEXT NOT NULL,
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_saas_payments_school ON saas_payments(school_id)`,
    `CREATE INDEX IF NOT EXISTS idx_saas_payments_invoice ON saas_payments(invoice_id)`,

    // ── School roll number (class roll number assigned by school) ─────────────
    `ALTER TABLE students ADD COLUMN IF NOT EXISTS school_roll_number INTEGER`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_students_school_roll_unique
       ON students(school_id, grade, section, school_roll_number)
       WHERE school_roll_number IS NOT NULL`,

    // ── Fee receipt branding (logo reuses existing logo_url; header is a list of styled blocks) ──
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS receipt_header_blocks JSONB DEFAULT '[]'`,
    `ALTER TABLE schools ADD COLUMN IF NOT EXISTS logo_align VARCHAR(10) DEFAULT 'center'`,

    // ── Grade ladder now tops out at 10, not 12 (lib/grades.ts GRADE_SEQUENCE) — only
    // changes the default for NEW subject-template rows; existing rows keep whatever
    // to_grade an admin already set.
    `ALTER TABLE school_subject_templates ALTER COLUMN to_grade SET DEFAULT 10`,

    // ── Reports of AI-written content from the student app (#552). Google Play requires apps with
    // generative AI to let users flag offensive output in the app; these rows are what they flag.
    `CREATE TABLE IF NOT EXISTS ai_content_reports (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      source VARCHAR(20) NOT NULL CHECK (source IN ('tutor', 'doubt_ai')),
      chat_session_id INTEGER,
      content TEXT NOT NULL,
      reason VARCHAR(30) NOT NULL CHECK (reason IN ('harmful', 'inappropriate', 'wrong', 'other')),
      note TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ai_content_reports_open ON ai_content_reports(status, created_at DESC)`,
  ]

  for (const sql of migrations) {
    await pool.query(sql).catch(() => { /* column already exists */ })
  }

  // Run incremental migrations after bootstrap
  await runIncrementalMigrations()

  // Writes the bootstrap marker AND the schema level in one statement, so a
  // freshly created database takes the fast path from its very next cold start.
  await recordSchemaVersion()
  await ensureSecurityLockdown(state.lockdown_done)
}

// ── Syllabus system: master curriculum library + per-school overlay ──────────
// Declared here and run from runIncrementalMigrations() so BOTH a fresh bootstrap
// and an already-provisioned database (which early-returns before the bootstrap)
// end up with these tables. All statements are idempotent.
const SYLLABUS_SCHEMA: string[] = [

    // ── Global Master Curriculum tables ────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS master_subjects (
      id SERIAL PRIMARY KEY,
      board VARCHAR(50) NOT NULL,
      grade VARCHAR(20) NOT NULL,
      subject_name VARCHAR(100) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(board, grade, subject_name)
    )`,
    // Extra Subjects (Dance, Music, Art, ...) use the identical chapter/topic
    // structure as academic subjects — 'category' just files them separately
    // in the catalog. Extra subjects are stored under board='EXTRA' so the
    // existing UNIQUE(board, grade, subject_name) and all board-scoped
    // queries keep working unchanged.
    `ALTER TABLE master_subjects ADD COLUMN IF NOT EXISTS category VARCHAR(20) NOT NULL DEFAULT 'academic'`,

    `CREATE TABLE IF NOT EXISTS master_chapters (
      id SERIAL PRIMARY KEY,
      subject_id INTEGER NOT NULL REFERENCES master_subjects(id) ON DELETE CASCADE,
      chapter_name VARCHAR(200) NOT NULL,
      chapter_order INTEGER NOT NULL DEFAULT 0,
      description TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_master_chapters_subject ON master_chapters(subject_id)`,

    `CREATE TABLE IF NOT EXISTS master_topics (
      id SERIAL PRIMARY KEY,
      chapter_id INTEGER NOT NULL REFERENCES master_chapters(id) ON DELETE CASCADE,
      topic_name VARCHAR(200) NOT NULL,
      topic_order INTEGER NOT NULL DEFAULT 0,
      content_text TEXT,
      content_pdf_url VARCHAR(512),
      questions JSONB DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_master_topics_chapter ON master_topics(chapter_id)`,

    `CREATE TABLE IF NOT EXISTS master_resources (
      id SERIAL PRIMARY KEY,
      topic_id INTEGER NOT NULL REFERENCES master_topics(id) ON DELETE CASCADE,
      resource_type VARCHAR(50) NOT NULL,
      title VARCHAR(200) NOT NULL,
      url VARCHAR(512) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_master_resources_topic ON master_resources(topic_id)`,

    `CREATE TABLE IF NOT EXISTS master_tasks (
      id SERIAL PRIMARY KEY,
      chapter_id INTEGER NOT NULL REFERENCES master_chapters(id) ON DELETE CASCADE,
      topic_id INTEGER REFERENCES master_topics(id) ON DELETE SET NULL,
      title VARCHAR(200) NOT NULL,
      instructions TEXT,
      task_type VARCHAR(50) DEFAULT 'homework',
      max_marks INTEGER DEFAULT 10,
      is_mandatory BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_master_tasks_chapter ON master_tasks(chapter_id)`,
    `CREATE INDEX IF NOT EXISTS idx_master_tasks_topic ON master_tasks(topic_id)`,

    // ── School Local Customized tables ──────────────────────────────────────────
    `CREATE TABLE IF NOT EXISTS school_subjects (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      master_subject_id INTEGER REFERENCES master_subjects(id) ON DELETE SET NULL,
      subject_name VARCHAR(100) NOT NULL,
      board VARCHAR(50),
      grade VARCHAR(20) NOT NULL,
      academic_year VARCHAR(20) DEFAULT '2025-26',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, grade, subject_name, academic_year)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_subjects_school ON school_subjects(school_id)`,
    // Copied from master_subjects.category at subscribe time — kept as its
    // own column (not a live join) since master_subjects rows can change or
    // be deleted after a school has already subscribed.
    `ALTER TABLE school_subjects ADD COLUMN IF NOT EXISTS category VARCHAR(20) NOT NULL DEFAULT 'academic'`,

    `CREATE TABLE IF NOT EXISTS school_chapters (
      id SERIAL PRIMARY KEY,
      school_subject_id INTEGER NOT NULL REFERENCES school_subjects(id) ON DELETE CASCADE,
      master_chapter_id INTEGER REFERENCES master_chapters(id) ON DELETE SET NULL,
      chapter_name VARCHAR(200) NOT NULL,
      chapter_order INTEGER NOT NULL DEFAULT 0,
      is_custom BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_chapters_subject ON school_chapters(school_subject_id)`,

    `CREATE TABLE IF NOT EXISTS school_topics (
      id SERIAL PRIMARY KEY,
      school_chapter_id INTEGER NOT NULL REFERENCES school_chapters(id) ON DELETE CASCADE,
      master_topic_id INTEGER REFERENCES master_topics(id) ON DELETE SET NULL,
      topic_name VARCHAR(200) NOT NULL,
      topic_order INTEGER NOT NULL DEFAULT 0,
      content_text TEXT,
      content_pdf_url VARCHAR(512),
      questions JSONB DEFAULT '[]'::jsonb,
      is_custom BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_topics_chapter ON school_topics(school_chapter_id)`,

    `CREATE TABLE IF NOT EXISTS school_resources (
      id SERIAL PRIMARY KEY,
      school_topic_id INTEGER NOT NULL REFERENCES school_topics(id) ON DELETE CASCADE,
      master_resource_id INTEGER REFERENCES master_resources(id) ON DELETE SET NULL,
      resource_type VARCHAR(50) NOT NULL,
      title VARCHAR(200) NOT NULL,
      url VARCHAR(512) NOT NULL,
      is_custom BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_resources_topic ON school_resources(school_topic_id)`,

    `CREATE TABLE IF NOT EXISTS school_tasks (
      id SERIAL PRIMARY KEY,
      school_chapter_id INTEGER NOT NULL REFERENCES school_chapters(id) ON DELETE CASCADE,
      school_topic_id INTEGER REFERENCES school_topics(id) ON DELETE SET NULL,
      master_task_id INTEGER REFERENCES master_tasks(id) ON DELETE SET NULL,
      title VARCHAR(200) NOT NULL,
      instructions TEXT,
      task_type VARCHAR(50) DEFAULT 'homework',
      max_marks INTEGER DEFAULT 10,
      is_mandatory BOOLEAN DEFAULT FALSE,
      is_active BOOLEAN DEFAULT TRUE,
      is_custom BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      CONSTRAINT chk_mandatory_active CHECK (is_mandatory = FALSE OR is_active = TRUE)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_tasks_chapter ON school_tasks(school_chapter_id)`,
    `CREATE INDEX IF NOT EXISTS idx_school_tasks_topic ON school_tasks(school_topic_id)`,

    `CREATE TABLE IF NOT EXISTS school_topic_progress (
      id SERIAL PRIMARY KEY,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      school_topic_id INTEGER NOT NULL REFERENCES school_topics(id) ON DELETE CASCADE,
      status VARCHAR(20) DEFAULT 'pending',
      covered_date DATE,
      covered_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(class_id, school_topic_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_topic_progress_class ON school_topic_progress(class_id)`,

    // Progress-tracking fields the syllabus GET/PATCH routes select — must
    // exist alongside the table itself (the CREATE above predates them).
    `ALTER TABLE school_topic_progress ADD COLUMN IF NOT EXISTS target_date DATE`,
    `ALTER TABLE school_topic_progress ADD COLUMN IF NOT EXISTS delay_reason TEXT`,
    // HOD management was removed — these columns were only ever read/written
    // by the orphaned HODSyllabus.tsx component.
    `ALTER TABLE school_topic_progress DROP COLUMN IF EXISTS hod_remark`,
    `ALTER TABLE school_topic_progress DROP COLUMN IF EXISTS hod_remark_by`,
    `ALTER TABLE school_topic_progress DROP COLUMN IF EXISTS hod_remark_at`,
    `ALTER TABLE school_subjects ADD COLUMN IF NOT EXISTS academic_year VARCHAR(20) DEFAULT '2025-26'`,
    `ALTER TABLE school_subjects DROP CONSTRAINT IF EXISTS school_subjects_school_id_grade_subject_name_key`,

    // Subject-level textbook/handbook files, uploaded once per master subject
    // (not per-chapter) and inherited by every school subscribed to it via
    // school_subjects.master_subject_id. Students only ever see 'textbook'
    // rows — 'handbook' is staff-only (school admins + the subject's teachers).
    `CREATE TABLE IF NOT EXISTS master_subject_materials (
      id SERIAL PRIMARY KEY,
      subject_id INTEGER NOT NULL REFERENCES master_subjects(id) ON DELETE CASCADE,
      material_type VARCHAR(20) NOT NULL CHECK (material_type IN ('textbook', 'handbook')),
      title VARCHAR(200) NOT NULL,
      file_url VARCHAR(512) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_master_subject_materials_subject ON master_subject_materials(subject_id)`,

    // Optional Sem 1 / Sem 2 grouping for chapters — nullable because only some
    // subjects use semesters. Bulk-import auto-detects whichever shape is
    // pasted (flat chapter array vs. semester-grouped) and tags chapters
    // accordingly; everything downstream just groups by this when present and
    // falls back to a flat list when it's null, so nothing breaks for subjects
    // that don't use semesters.
    `ALTER TABLE master_chapters ADD COLUMN IF NOT EXISTS semester VARCHAR(50)`,
    `ALTER TABLE school_chapters ADD COLUMN IF NOT EXISTS semester VARCHAR(50)`,

    // Subtopics are a plain text list nested under a topic (no separate
    // identity/table — matches how curators paste them: topic -> subtopics).
    `ALTER TABLE master_topics ADD COLUMN IF NOT EXISTS subtopics JSONB DEFAULT '[]'::jsonb`,
    `ALTER TABLE school_topics ADD COLUMN IF NOT EXISTS subtopics JSONB DEFAULT '[]'::jsonb`,

    // Which book a chapter came from (Text Book / Hand Book / Work Book),
    // independent of semester — a subject can have several books, each with
    // its own chapter list. Defaults to 'textbook' so pre-existing chapters
    // (imported before this column existed) keep rendering exactly as before.
    `ALTER TABLE master_chapters ADD COLUMN IF NOT EXISTS book_type VARCHAR(20) NOT NULL DEFAULT 'textbook' CHECK (book_type IN ('textbook','handbook','workbook'))`,
    `ALTER TABLE school_chapters ADD COLUMN IF NOT EXISTS book_type VARCHAR(20) NOT NULL DEFAULT 'textbook' CHECK (book_type IN ('textbook','handbook','workbook'))`,

    // Who a book is meant for — independent of book_type (a Hand Book is
    // usually a teacher's edition, but that's a convenience default, not a
    // fixed rule; any book can be marked teacher/student/both). Purely a
    // label everywhere it's shown — it doesn't gate visibility, every portal
    // still sees every book. Defaults to 'student' so pre-existing chapters
    // keep behaving exactly as before.
    `ALTER TABLE master_chapters ADD COLUMN IF NOT EXISTS audience VARCHAR(20) NOT NULL DEFAULT 'student' CHECK (audience IN ('teacher','student','both'))`,
    `ALTER TABLE school_chapters ADD COLUMN IF NOT EXISTS audience VARCHAR(20) NOT NULL DEFAULT 'student' CHECK (audience IN ('teacher','student','both'))`,

    // A subject can have more than one book of the same book_type (e.g. two
    // different Text Books) — book_type alone can't tell them apart, so this
    // captures the book's own name/title when known. Nullable, no default:
    // unlike book_type/audience there's no sensible value to invent, and a
    // NULL book_name renders identically to today (generic "Text Book" tab)
    // until a second same-type book actually shows up for that subject.
    `ALTER TABLE master_chapters ADD COLUMN IF NOT EXISTS book_name VARCHAR(200)`,
    `ALTER TABLE school_chapters ADD COLUMN IF NOT EXISTS book_name VARCHAR(200)`,

    // Year Rollover keeps the class roll number a student had in the year that just ended, so
    // the class history is complete even though promotion frees / reassigns the live roll number.
    `ALTER TABLE student_class_history ADD COLUMN IF NOT EXISTS school_roll_number INTEGER`,

    // What happened to the student at rollover: promoted / repeated / moved (promoted into another
    // section) / graduated. NULL on rows written before this column existed.
    `ALTER TABLE student_class_history ADD COLUMN IF NOT EXISTS outcome VARCHAR(12)`,
    `ALTER TABLE student_class_history ADD COLUMN IF NOT EXISTS promoted_to_section VARCHAR(10)`,

    // ── Announcement workflow (#205) ─────────────────────────────────────────
    // Drafts + scheduling, pinning, class targeting, greeting cards, translations, acknowledgement,
    // soft delete (archive + audit trail) and per-reader "seen" tracking.
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'published'`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS requires_ack BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS template_key VARCHAR(40)`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS card_data JSONB`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS target_classes JSONB`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS translations JSONB`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS updated_by_name VARCHAR(100)`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS deleted_by_name VARCHAR(100)`,
    `CREATE TABLE IF NOT EXISTS announcement_reads (
      id SERIAL PRIMARY KEY,
      announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
      reader_type VARCHAR(10) NOT NULL CHECK (reader_type IN ('teacher','student','parent')),
      reader_id INTEGER NOT NULL,
      seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      acked_at TIMESTAMPTZ,
      UNIQUE (announcement_id, reader_type, reader_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_announcement_reads_reader ON announcement_reads(reader_type, reader_id)`,
    `CREATE TABLE IF NOT EXISTS announcement_audit (
      id SERIAL PRIMARY KEY,
      announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      action VARCHAR(20) NOT NULL,
      by_name VARCHAR(100),
      details JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_announcement_audit_ann ON announcement_audit(announcement_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_announcements_live ON announcements(school_id, status, deleted_at)`,

    // ── Export Data (#206): who downloaded what. Exports hold personal data, so each one is recorded. ──
    `CREATE TABLE IF NOT EXISTS data_export_log (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      export_key VARCHAR(60) NOT NULL,
      format VARCHAR(8) NOT NULL,
      filters JSONB,
      row_count INTEGER NOT NULL DEFAULT 0,
      by_user_id INTEGER,
      by_name VARCHAR(100),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_data_export_log_school ON data_export_log(school_id, created_at DESC)`,

    // ── Fee year-end process (#343) ──
    // Who runs year-end and who signs off write-offs. Both are existing staff logins; a school with
    // one active login (or no approver chosen) has no sign-off step.
    `CREATE TABLE IF NOT EXISTS fee_year_end_settings (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approver_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      writeoff_limit NUMERIC(12,2) NOT NULL DEFAULT 0,
      leave_open_days INTEGER NOT NULL DEFAULT 30,
      updated_by VARCHAR(100),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    // A write-off above the limit is requested by one person and approved by another before it is applied.
    `CREATE TABLE IF NOT EXISTS fee_writeoff_requests (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year VARCHAR(20) NOT NULL,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      amount NUMERIC(12,2) NOT NULL,
      reason TEXT,
      status VARCHAR(12) NOT NULL DEFAULT 'pending',
      requested_by VARCHAR(100),
      requested_by_user_id INTEGER,
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      decided_by VARCHAR(100),
      decided_at TIMESTAMPTZ,
      decision_note TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_fee_writeoff_requests_year ON fee_writeoff_requests(school_id, academic_year, status)`,
    // Students left on "Leave Open" when a year closes: who follows up, what was promised, by when.
    `CREATE TABLE IF NOT EXISTS fee_open_dues (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year VARCHAR(20) NOT NULL,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      amount_at_close NUMERIC(12,2) NOT NULL DEFAULT 0,
      owner_user_id INTEGER,
      owner_name VARCHAR(100),
      promised_date DATE,
      deadline DATE,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by VARCHAR(100),
      updated_at TIMESTAMPTZ,
      UNIQUE (school_id, academic_year, student_id)
    )`,
    // One row per reminder already raised, so the daily job never repeats itself.
    `CREATE TABLE IF NOT EXISTS fee_year_end_notices (
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year VARCHAR(20) NOT NULL,
      kind VARCHAR(30) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (school_id, academic_year, kind)
    )`,
]

async function runIncrementalMigrations() {
  // Syllabus system (master_* + school_*) — idempotent, safe on fresh and existing DBs
  for (const stmt of SYLLABUS_SCHEMA) await pool.query(stmt)

  await pool.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS board VARCHAR(20)`)

  await pool.query(`ALTER TABLE parents ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255)`)
  await pool.query(`ALTER TABLE parents ADD COLUMN IF NOT EXISTS password_changed BOOLEAN DEFAULT FALSE`)
  await pool.query(`ALTER TABLE parents ADD COLUMN IF NOT EXISTS school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE`)
  await pool.query(`
    DELETE FROM parents
    WHERE id NOT IN (
      SELECT MIN(id) FROM parents WHERE email IS NOT NULL GROUP BY email
    ) AND email IS NOT NULL
  `)
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS parents_email_unique ON parents(email) WHERE email IS NOT NULL`)

  await pool.query(`ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'admin'`)
  await pool.query(`ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS reference_id INTEGER`)

  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(255)`)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active'`)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`)

  await pool.query(`ALTER TABLE student_points ADD COLUMN IF NOT EXISTS points_type VARCHAR(20) DEFAULT 'academic'`)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS marketplace_items (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) UNIQUE NOT NULL,
      description TEXT,
      emoji VARCHAR(10) DEFAULT '🎁',
      cost_points INTEGER NOT NULL,
      active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS marketplace_orders (
      id SERIAL PRIMARY KEY,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      item_id INTEGER REFERENCES marketplace_items(id),
      item_name VARCHAR(100),
      item_emoji VARCHAR(10),
      points_spent INTEGER NOT NULL,
      status VARCHAR(20) DEFAULT 'pending',
      student_name VARCHAR(255),
      grade VARCHAR(20),
      section VARCHAR(10),
      ordered_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await pool.query(`
    INSERT INTO marketplace_items (name, description, emoji, cost_points) VALUES
      ('Eraser',       'Good quality rubber eraser',            '🔲', 100),
      ('Pen',          'Ball point pen',                        '🖊️', 200),
      ('Notebook',     'A4 ruled notebook (100 pages)',         '📔', 500),
      ('Pencil Box',   'Coloured pencils set with box',         '🎨', 750),
      ('Geometry Box', 'Complete geometry instruments set',     '📐', 1000)
    ON CONFLICT (name) DO NOTHING
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS hub_daily_content (
      id SERIAL PRIMARY KEY,
      content_date DATE UNIQUE NOT NULL,
      gk_questions JSONB,
      word_of_day JSONB,
      riddle JSONB,
      fact_myth_questions JSONB,
      debate_statement JSONB,
      challenge_problem JSONB,
      generated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await pool.query(`ALTER TABLE hub_daily_content ADD COLUMN IF NOT EXISTS riddle JSONB`)
  await pool.query(`ALTER TABLE hub_daily_content ADD COLUMN IF NOT EXISTS fact_myth_questions JSONB`)
  await pool.query(`ALTER TABLE hub_daily_content ADD COLUMN IF NOT EXISTS debate_statement JSONB`)
  await pool.query(`ALTER TABLE hub_daily_content ADD COLUMN IF NOT EXISTS challenge_problem JSONB`)
  await pool.query(`ALTER TABLE hub_daily_content ADD COLUMN IF NOT EXISTS reading_passage JSONB`)
  await pool.query(`ALTER TABLE hub_daily_content ADD COLUMN IF NOT EXISTS writing_prompt JSONB`)
  await pool.query(`ALTER TABLE hub_daily_content ADD COLUMN IF NOT EXISTS speaking_sentences JSONB`)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_structure_locks (
      id            SERIAL PRIMARY KEY,
      school_id     INTEGER NOT NULL,
      academic_year TEXT    NOT NULL,
      locked_by     TEXT    NOT NULL,
      locked_at     TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, academic_year)
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_structure_amendments (
      id               SERIAL PRIMARY KEY,
      school_id        INTEGER NOT NULL,
      fee_structure_id INTEGER REFERENCES fee_structures(id) ON DELETE SET NULL,
      fee_category_id  INTEGER REFERENCES fee_categories(id) ON DELETE CASCADE,
      grade            TEXT    NOT NULL,
      academic_year    TEXT    NOT NULL,
      old_amount       NUMERIC(10,2) NOT NULL,
      new_amount       NUMERIC(10,2) NOT NULL,
      effective_from   DATE    NOT NULL DEFAULT CURRENT_DATE,
      reason           TEXT    NOT NULL,
      changed_by       TEXT    NOT NULL,
      created_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_fee_ledger_edits (
      id            SERIAL PRIMARY KEY,
      ledger_id     INTEGER NOT NULL REFERENCES student_fee_ledger(id) ON DELETE CASCADE,
      school_id     INTEGER NOT NULL,
      student_id    INTEGER NOT NULL,
      old_amount    NUMERIC(10,2) NOT NULL,
      new_amount    NUMERIC(10,2) NOT NULL,
      reason        TEXT    NOT NULL,
      changed_by    TEXT    NOT NULL,
      changed_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await pool.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS verified_by      TEXT`)
  await pool.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS verified_at      TIMESTAMPTZ`)
  await pool.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS rejection_reason TEXT`)
  await pool.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS cancelled_by     TEXT`)
  await pool.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS cancelled_at     TIMESTAMPTZ`)
  await pool.query(`ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS cancel_reason    TEXT`)
  await pool.query(`ALTER TABLE fee_waivers  ADD COLUMN IF NOT EXISTS is_revoked    BOOLEAN NOT NULL DEFAULT FALSE`)
  await pool.query(`ALTER TABLE fee_waivers  ADD COLUMN IF NOT EXISTS revoked_by    TEXT`)
  await pool.query(`ALTER TABLE fee_waivers  ADD COLUMN IF NOT EXISTS revoked_at    TIMESTAMPTZ`)
  // Previously only self-healed inline in categories/route.ts's GET handler, and
  // duplicated again in year-end/route.ts, year-rollover/route.ts, generate/route.ts —
  // meaning whichever of those ran first "got lucky"; any other route hit first on a
  // cold instance would 500 with "column category_type does not exist".
  await pool.query(`ALTER TABLE fee_categories ADD COLUMN IF NOT EXISTS category_type TEXT NOT NULL DEFAULT 'fixed'`)
  // System-generated categories ("Previous Year Dues", "Passout Dues") are billed
  // directly to each student's ledger by year-rollover/year-end — they must never be
  // gated behind the per-grade fee_structures setup that real fixed fee heads require.
  await pool.query(`ALTER TABLE fee_categories ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE`)
  // Backfill: "Previous Year Dues"/"Passout Dues" categories created BEFORE the
  // is_system column existed defaulted to FALSE, so they kept showing up as a
  // manageable fee-head card in the Fee Plan setup grid (which already filters
  // out is_system categories everywhere) until that school's next Year Rollover
  // or Year-End close happened to self-heal the flag. Year-rollover/year-end
  // already correct this going forward (UPDATE ... SET is_system = TRUE on
  // every run) — this just applies that same correction immediately instead
  // of waiting for the next rollover event.
  await pool.query(`UPDATE fee_categories SET is_system = TRUE WHERE name IN ('Previous Year Dues', 'Passout Dues') AND is_system = FALSE`)
  // Previously only ever created inline in year-end/route.ts (ENSURE_CLOSE) — other
  // routes that check whether a year is closed (payments/cancel, ledger/[id]) wrapped
  // the query in .catch(() => ({rows:[]})), so a missing table silently failed the
  // "is this year closed" guard open instead of erroring.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_year_close (
      id             SERIAL PRIMARY KEY,
      school_id      INTEGER NOT NULL,
      academic_year  TEXT    NOT NULL,
      closed_by      TEXT    NOT NULL,
      closed_at      TIMESTAMPTZ DEFAULT NOW(),
      carried_count  INTEGER NOT NULL DEFAULT 0,
      carried_total  NUMERIC(12,2) NOT NULL DEFAULT 0,
      writeoff_count INTEGER NOT NULL DEFAULT 0,
      writeoff_total NUMERIC(12,2) NOT NULL DEFAULT 0,
      open_count     INTEGER NOT NULL DEFAULT 0,
      open_total     NUMERIC(12,2) NOT NULL DEFAULT 0,
      is_reopened    BOOLEAN NOT NULL DEFAULT FALSE,
      reopened_by    TEXT,
      reopened_at    TIMESTAMPTZ,
      reopen_reason  TEXT,
      UNIQUE(school_id, academic_year)
    )
  `)
  // Why a year was closed with students still on Leave Open. Runs after the CREATE above: in
  // SYLLABUS_SCHEMA (which runs first) it broke setting up a brand-new database (#459).
  await pool.query(`ALTER TABLE fee_year_close ADD COLUMN IF NOT EXISTS close_reason TEXT`)
  // Only ever created inline in category-assignments/route.ts, but categories/route.ts's
  // DELETE unconditionally deletes from it — so deleting a fee category on any database
  // where category-assignments had never been hit 500s with "relation does not exist".
  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_fee_category_assignments (
      id               SERIAL PRIMARY KEY,
      school_id        INTEGER NOT NULL,
      fee_category_id  INTEGER NOT NULL REFERENCES fee_categories(id) ON DELETE CASCADE,
      student_id       INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year    TEXT    NOT NULL DEFAULT '2025-26',
      amount           NUMERIC(10,2) NOT NULL DEFAULT 0,
      created_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_fee_assignment_history (
      id               SERIAL PRIMARY KEY,
      school_id        INTEGER NOT NULL,
      student_id       INTEGER NOT NULL,
      fee_category_id  INTEGER NOT NULL,
      academic_year    TEXT    NOT NULL,
      old_amount       NUMERIC(10,2),
      new_amount       NUMERIC(10,2),
      change_type      TEXT    NOT NULL DEFAULT 'update',
      changed_by       TEXT    NOT NULL DEFAULT 'Admin',
      changed_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  // Previously self-healed independently in upi-id/route.ts (x2) and upi-qr/route.ts.
  await pool.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS upi_id TEXT`)
  // Already added by the fresh-DB-only migrations[] array above (and thus already
  // exists on the live DB), but that array never runs against an already-bootstrapped
  // database — add it here too so a future re-bootstrap scenario can't regress this.
  await pool.query(`ALTER TABLE student_fee_ledger ADD COLUMN IF NOT EXISTS waiver_amount NUMERIC(10,2) NOT NULL DEFAULT 0`)
  // Previously only self-healed inline in year-end/route.ts, immediately before its
  // own use in the same request — safe there in isolation, but still outside the
  // sanctioned migration path.
  await pool.query(`ALTER TABLE student_fee_ledger ADD COLUMN IF NOT EXISTS notes TEXT`)
  await pool.query(`ALTER TABLE fee_waivers  ADD COLUMN IF NOT EXISTS revoke_reason TEXT`)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_student_fee_ledger_entry
    ON student_fee_ledger (student_id, fee_category_id, academic_year, period_label)
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_hub_completions (
      id SERIAL PRIMARY KEY,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL,
      activity_type VARCHAR(50) NOT NULL,
      completed_date DATE NOT NULL DEFAULT CURRENT_DATE,
      score INTEGER DEFAULT 0,
      points_earned INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(student_id, activity_type, completed_date)
    )
  `)

  // ── School roll number (class roll number assigned by school) ─────────────────
  await pool.query(`ALTER TABLE students ADD COLUMN IF NOT EXISTS school_roll_number INTEGER`)
  // This is what actually makes the roll-number duplicate check in
  // POST /api/students race-proof: two concurrent inserts of the same roll number
  // both pass the app-level SELECT, and only this index stops both from committing.
  // It CAN fail on a database that already holds duplicates — and an uncaught
  // failure here aborts initDB, which (with the SCHEMA_VERSION fast path) would
  // leave every cold start retrying the full migration run forever, i.e. the whole
  // app down over one dirty table. Log and continue instead: the app-level check
  // still holds the line, and the failure is visible in the function logs.
  // Deliberately NOT auto-de-duplicated the way parents are above — that fix
  // DELETEs rows, which is acceptable for a duplicated parent contact record and
  // absolutely not for a student.
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_students_school_roll_unique
      ON students(school_id, grade, section, school_roll_number)
      WHERE school_roll_number IS NOT NULL
  `).catch((e: unknown) => {
    console.error('[db] idx_students_school_roll_unique not created — duplicate roll numbers exist', e)
  })
  // Drop UNIQUE constraint on fee_payments.receipt_number to allow multi-entry receipts
  await pool.query(`
    DO $$ BEGIN
      ALTER TABLE fee_payments DROP CONSTRAINT IF EXISTS fee_payments_receipt_number_key;
    EXCEPTION WHEN others THEN NULL;
    END $$
  `)

  // ── DB-level safety constraints on fee ledger amounts ────────────────────────
  // NOT VALID skips scanning existing rows — only new/updated rows are checked.
  // This prevents ensureDB from failing if legacy data has edge-case values.
  //
  // `>= 0` alone does NOT exclude the numeric special value NaN — PostgreSQL's
  // `numeric` type defines NaN as sorting ABOVE every finite value (so
  // application code can still ORDER BY it predictably), which means
  // `'NaN'::numeric >= 0` evaluates to TRUE. A NaN that reaches the database
  // (e.g. from `Number("NaN")` in application code, which every `<= 0` /
  // `< x` JS comparison silently treats as "not less than anything") would
  // pass this constraint unless explicitly excluded — hence the added
  // `!= 'NaN'` clause on each. (Application-level Number.isFinite() checks
  // are the primary defense — see the ledger PATCH route — this is
  // defense-in-depth for any other write path that isn't as careful.)
  //
  // DROP + re-ADD (same name), not ADD-with-duplicate_object-caught: these
  // constraint names already exist on any database that ran an earlier
  // version of this migration (`>= 0` only, no NaN exclusion) — silently
  // swallowing "already exists" would leave that weaker check in place
  // forever instead of upgrading it. Both are NOT VALID and DROP/ADD on a
  // NOT VALID check is a metadata-only change, no table scan either way.
  for (const [name, col] of [
    ['chk_amount_due_positive', 'amount_due'],
    ['chk_amount_paid_positive', 'amount_paid'],
    ['chk_waiver_amount_positive', 'waiver_amount'],
  ]) {
    await pool.query(`ALTER TABLE student_fee_ledger DROP CONSTRAINT IF EXISTS ${name}`).catch(() => {})
    await pool.query(
      `ALTER TABLE student_fee_ledger ADD CONSTRAINT ${name} CHECK (${col} >= 0 AND ${col} != 'NaN') NOT VALID`
    ).catch(() => {})
  }

  // ── Plan pricing table (may not exist on older DBs that skipped migrations array) ──
  await pool.query(`
    CREATE TABLE IF NOT EXISTS plan_pricing (
      id SERIAL PRIMARY KEY,
      tier VARCHAR(20) NOT NULL UNIQUE,
      display_name VARCHAR(50) NOT NULL,
      monthly_price NUMERIC(10,2) NOT NULL DEFAULT 0,
      included_whatsapp_messages INTEGER NOT NULL DEFAULT 0,
      whatsapp_overage_rate NUMERIC(10,4) NOT NULL DEFAULT 0,
      online_payments_included BOOLEAN NOT NULL DEFAULT FALSE,
      whatsapp_included BOOLEAN NOT NULL DEFAULT FALSE,
      usage_billing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`
    INSERT INTO plan_pricing (tier, display_name, monthly_price, included_whatsapp_messages, whatsapp_overage_rate, online_payments_included, whatsapp_included, usage_billing_enabled)
    VALUES
      ('none',     'No Plan',  0,    0,    0,    false, false, false),
      ('basic',    'Basic',    499,  0,    0,    false, false, false),
      ('standard', 'Standard', 999,  1000, 0.20, true,  true,  true),
      ('premium',  'Premium',  1999, 5000, 0.20, true,  true,  true)
    ON CONFLICT (tier) DO NOTHING
  `).catch(() => {})

  // ── Staff limit per plan tier ─────────────────────────────────────────────────
  // The defaults are seeded ONLY when the column is first created. NULL is a real,
  // meaningful value here ("unlimited"), so `WHERE staff_limit IS NULL` cannot be used to
  // find "not configured yet": this block re-runs every time SCHEMA_VERSION is bumped, and
  // it used to put 1/2/5 back on any tier whose limit the platform admin had deliberately
  // cleared — so "unlimited" silently reverted after an unrelated deploy.
  const { rows: staffLimitCol } = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'plan_pricing' AND column_name = 'staff_limit'`
  ).catch(() => ({ rows: [{}] as unknown[] }))
  await pool.query(`ALTER TABLE plan_pricing ADD COLUMN IF NOT EXISTS staff_limit INTEGER DEFAULT NULL`).catch(() => {})
  if (staffLimitCol.length === 0) {
    await pool.query(`
      UPDATE plan_pricing SET staff_limit = CASE
        WHEN tier = 'none'     THEN 1
        WHEN tier = 'basic'    THEN 2
        WHEN tier = 'standard' THEN 5
        WHEN tier = 'premium'  THEN NULL
      END
    `).catch(() => {})
  }

  // ── Staff account history ─────────────────────────────────────────────────────
  // Who created / deactivated / reactivated which staff login, and when. Written in the
  // same transaction as the change (lib/staffAccounts.ts). No FK on user ids so the
  // history outlives the accounts it describes.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS staff_account_events (
      id            SERIAL PRIMARY KEY,
      school_id     INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      user_id       INTEGER NOT NULL,
      action        VARCHAR(20) NOT NULL,
      actor_user_id INTEGER,
      detail        JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_staff_account_events_school ON staff_account_events (school_id, created_at DESC)`)

  // ── Plan-expiry reminders sent ────────────────────────────────────────────────
  // One row per (school, end date, reminder kind), so the daily cron never emails the same
  // reminder twice, and a renewal (new end date) starts a fresh set. (app/api/cron/plan-expiry)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS plan_expiry_notices (
      school_id     INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      plan_end_date DATE NOT NULL,
      kind          VARCHAR(20) NOT NULL,
      sent_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (school_id, plan_end_date, kind)
    )
  `)

  // ── Plan renewal requests ─────────────────────────────────────────────────────
  // A school administrator asks WLYL to renew / change the plan; the platform admin works the
  // queue (Platform Admin → Renewals): contacts the school, then sets the next plan and end date.
  // status: open -> contacted -> renewed | dismissed. At most one open/contacted request per school
  // (partial unique index), so repeat clicks never pile up. next_* record what was agreed.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS plan_renewal_requests (
      id                 SERIAL PRIMARY KEY,
      school_id          INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      requested_by       INTEGER,
      requested_by_name  VARCHAR(255),
      requested_by_email VARCHAR(255),
      plan_tier          VARCHAR(20),
      plan_end_date      DATE,
      status             VARCHAR(20) NOT NULL DEFAULT 'open',
      note               TEXT,
      next_tier          VARCHAR(20),
      next_end_date      DATE,
      handled_by_email   VARCHAR(255),
      handled_at         TIMESTAMPTZ,
      created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_renewal_active ON plan_renewal_requests (school_id) WHERE status IN ('open', 'contacted')`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_plan_renewal_status ON plan_renewal_requests (status, created_at DESC)`)

  // ── Login performance indexes (functional, case-insensitive) ─────────────────
  // teachers.email: every teacher login was a full table scan — no index existed
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_teachers_email_lower
      ON teachers(LOWER(email))
      WHERE email IS NOT NULL
  `).catch(() => {})
  // students.roll_number: every student login was a full table scan — no index existed
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_students_roll_number_lower
      ON students(LOWER(roll_number))
      WHERE roll_number IS NOT NULL
  `).catch(() => {})
  // users.email: existing index was on raw column; LOWER() queries couldn't use it
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_users_email_lower
      ON users(LOWER(email))
      WHERE email IS NOT NULL
  `).catch(() => {})
  // users.school_code: admin login ORs on school_code — no index existed at all
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_users_school_code_lower
      ON users(LOWER(school_code))
      WHERE school_code IS NOT NULL
  `).catch(() => {})
  // parents.email: existing index was on raw column; LOWER() queries couldn't use it
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_parents_email_lower
      ON parents(LOWER(email))
      WHERE email IS NOT NULL
  `).catch(() => {})

  // ── Hot-path indexes on the core tables ──────────────────────────────────────
  // Every index below is justified by a real query; nothing speculative, because
  // each one is paid for on every INSERT/UPDATE to these very write-heavy tables.
  //
  // students had NO index on school_id at all — GET /api/students builds
  // `WHERE school_id = $1 [AND grade = $2 [AND section = $3]]` (the params are
  // appended in exactly that order), so every roster fetch sequentially scanned
  // every student on the platform. One index in that column order serves all
  // three shapes, plus the grades_only variant which filters school_id alone.
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_students_school_grade_section
      ON students(school_id, grade, section)
  `).catch(() => {})
  // teachers only had (employee_id, school_id) — wrong leading column for the
  // `WHERE school_id = $1` lookups that dominate this table (GET /api/teachers
  // staff directory, admin overview counts, doubts auto-routing, schools list
  // teacher_count subqueries). None of those know an employee_id.
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_teachers_school ON teachers(school_id)
  `).catch(() => {})
  // attendance's only index leads with student_id, so the two predicates the
  // attendance screens actually use both fell back to a sequential scan of a table
  // that grows by (students × days × sessions):
  //   class_id + date  — GET /api/attendance single-day, summary, previous
  //                      (previous/monthly use the class_id prefix alone)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_attendance_class_date ON attendance(class_id, date)
  `).catch(() => {})
  //   school_id + date — the all-classes dashboard (`a.school_id = $1 AND a.date = $2`)
  //                      and the analytics trends, which scan school_id + a date range
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_attendance_school_date ON attendance(school_id, date)
  `).catch(() => {})

  // ── Scaling hardening: hot-path indexes on under-indexed tables ─────────────
  // fee_structures had no dedicated index — only the incidental one from
  // UNIQUE(school_id, fee_category_id, grade, academic_year). Setup/reports
  // queries filter by school_id + academic_year before narrowing further.
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_fee_structures_school_year
      ON fee_structures(school_id, academic_year)
  `).catch(() => {})
  // fee_waivers had zero indexes — passbook/ledger recompute (student_id) and
  // reports (school_id) both fell back to sequential scans.
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_fee_waivers_student ON fee_waivers(student_id)
  `).catch(() => {})
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_fee_waivers_school ON fee_waivers(school_id)
  `).catch(() => {})
  // notifications had zero indexes despite three recipient columns — every
  // unread-count / list query for a teacher, student, or school was a full scan.
  // CONCURRENTLY: this table is actively written, so build without locking it.
  await pool.query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_recipient_teacher
      ON notifications(recipient_teacher_id, is_read)
  `).catch(() => {})
  await pool.query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_recipient_student
      ON notifications(recipient_student_id, is_read)
  `).catch(() => {})
  await pool.query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_recipient_school
      ON notifications(recipient_school_id, is_read)
  `).catch(() => {})
  // tasks: existing indexes (class, teacher, status+due_date) never lead with
  // school_id — a bare school-wide task query has no supporting index.
  await pool.query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_tasks_school ON tasks(school_id, status)
  `).catch(() => {})
  // exam_subjects: "my pending subject entries" queries filter teacher_id + status.
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_exam_subjects_teacher
      ON exam_subjects(teacher_id, status)
  `).catch(() => {})
  // parent_mark_acks: school-wide acknowledgement-rate reports filter by school_id;
  // only exam_id/student_id were covered via the UNIQUE(exam_id, student_id).
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_parent_mark_acks_school ON parent_mark_acks(school_id)
  `).catch(() => {})

  // ── Per-school feature overrides (self-heal) ───────────────────────────────────
  // This table's CREATE TABLE only lived in the one-time fresh-DB bootstrap block
  // above, which never re-runs once a database is already bootstrapped — so on any
  // existing database (dev/qa/prod) the table was never actually created. Repeating
  // it here (idempotent, IF NOT EXISTS) ensures it exists everywhere.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS school_feature_overrides (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      feature_key VARCHAR(50) NOT NULL,
      enabled BOOLEAN NOT NULL,
      updated_by TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, feature_key)
    )
  `).catch(() => {})
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_school_feature_overrides_school ON school_feature_overrides(school_id)
  `).catch(() => {})

  // ── Student/parent portal feature keys ────────────────────────────────────────
  // Tier default: Basic = off, Standard/Premium = on. These two keys are no
  // longer editable from the platform-admin global features matrix — the
  // per-school "Portal Access" toggle (school_feature_overrides) is the only
  // way to turn either on for a Basic-tier school, or off for a
  // Standard/Premium one. ON CONFLICT DO NOTHING only seeds a genuinely fresh
  // database; it never overwrites an existing plan_features row.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES
      ('student-portal', 'basic', false), ('student-portal', 'standard', true), ('student-portal', 'premium', true),
      ('parent-portal',  'basic', false), ('parent-portal',  'standard', true), ('parent-portal',  'premium', true)
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})

  // WLYL Digital Library nav item for school-admin — same self-heal/seed
  // pattern as student-portal/parent-portal above, enabled by default so
  // existing schools see it without a platform-admin needing to flip it on.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES
      ('library', 'basic', true), ('library', 'standard', true), ('library', 'premium', true)
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})

  // Expense Tracking nav item for school-admin — same self-heal/seed pattern
  // as library above. Without this, 'expenses' exists in ALL_FEATURES but
  // is absent from plan_features, and /api/platform/features treats any
  // unconfigured feature as disabled — so the Expenses tab would silently
  // never appear in the sidebar for any school until a platform admin
  // manually flipped it on.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES
      ('expenses', 'basic', true), ('expenses', 'standard', true), ('expenses', 'premium', true)
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})

  // Student/parent portal nav item newly added to ALL_FEATURES' plan-gating
  // (results) — same self-heal/seed pattern as library above, enabled at
  // every tier by default so existing schools keep seeing Results exactly
  // as before this change. Unlike attendance/exam-schedule/timetable/
  // fee-management (which reuse the school-admin feature's EXISTING
  // plan_features rows, and therefore intentionally restrict basic-tier
  // student/parent portals to match what school-admin already restricts),
  // this one had no prior concept at all — so there's no existing row to
  // reuse and no basis to restrict it.
  // Homework/doubts seed rows removed — Homework/Tasks (#136) and Ask a
  // Doubt (#137) were pulled out of dev, preserved on feature/136-remove-
  // homework-tasks and feature/137-remove-ask-a-doubt for future rework.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES
      ('results',  'basic', true), ('results',  'standard', true), ('results',  'premium', true)
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})

  // Online Fee Payments (UPI) — 'online-payments' is in OVERRIDABLE_FEATURE_KEYS
  // (same per-school-override model as student-portal/parent-portal), so it
  // needs its own tier-default seed the same way those do, or every school
  // reads as disabled until a platform admin explicitly overrides it on.
  // Defaults OFF at every tier: this gates a real money-collection flow
  // (parent-submitted UPI transaction IDs, admin verification), so it should
  // never silently switch on for an existing school — a platform admin opts
  // a school in explicitly via the per-school feature-override toggle.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES
      ('online-payments', 'basic', false), ('online-payments', 'standard', false), ('online-payments', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})

  // Daily Quiz + Student Doubts (#430/#431) — new Learning features. OFF at every tier
  // until they launch: a platform admin switches them on in the features matrix. Without
  // a row here /api/platform/features would show them unconfigured, and an explicit OFF
  // row keeps a later default change from silently enabling an unfinished feature.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES
      ('daily-quiz',     'basic', false), ('daily-quiz',     'standard', false), ('daily-quiz',     'premium', false),
      ('student-doubts', 'basic', false), ('student-doubts', 'standard', false), ('student-doubts', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})

  // ── Academic year date-order safety ────────────────────────────────────────────
  // Nothing previously stopped start_date >= end_date on academic_years.
  await pool.query(`
    ALTER TABLE academic_years ADD CONSTRAINT chk_academic_years_date_order CHECK (start_date < end_date)
  `).catch(() => {})

  // ── Academic year edit snapshots ────────────────────────────────────────────────
  // Read-only audit trail captured whenever an academic year's dates are edited
  // AFTER fee bills already exist for it. Stores the pre-edit ledger state (as
  // JSON, row-level) so it can be inspected or exported later, without keeping a
  // second "live" copy of the year around — only one version of a year is ever
  // active/transactable at a time; this table is purely historical record-keeping.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS academic_year_snapshots (
      id SERIAL PRIMARY KEY,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      label VARCHAR(20) NOT NULL,
      old_start_date DATE NOT NULL,
      old_end_date DATE NOT NULL,
      new_start_date DATE NOT NULL,
      new_end_date DATE NOT NULL,
      ledger_snapshot JSONB NOT NULL DEFAULT '[]',
      status_summary JSONB NOT NULL DEFAULT '{}',
      changed_by TEXT NOT NULL,
      changed_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_academic_year_snapshots_year ON academic_year_snapshots(academic_year_id)
  `).catch(() => {})

  // ── source_academic_year on student_fee_ledger ────────────────────────────────
  // Tracks which year a bill was originally generated in. NULL = current-year bill.
  // Set to the source year when a carry-forward bill is created in a new year so
  // ledger/reports can badge or separate "Previous Year Dues" from current-year fees.
  await pool.query(`
    ALTER TABLE student_fee_ledger ADD COLUMN IF NOT EXISTS source_academic_year VARCHAR(10)
  `).catch(() => {})

  // ── source_ledger_id on student_fee_ledger ────────────────────────────────────
  // For passout-ledger bills (academic_year = 'passout'): links back to the original
  // bill(s) in the closed year. Enables the passout ledger to show which year's debt
  // each entry originated from without duplicating the source year's ledger data.
  await pool.query(`
    ALTER TABLE student_fee_ledger ADD COLUMN IF NOT EXISTS source_ledger_id INTEGER REFERENCES student_fee_ledger(id)
  `).catch(() => {})

  // ── passout_students table ────────────────────────────────────────────────────
  // Tracks which students were moved to passout status and when. Lets the overview
  // panel filter/count passout students separately from active students.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS passout_students (
      id            SERIAL PRIMARY KEY,
      school_id     INTEGER NOT NULL REFERENCES schools(id),
      student_id    INTEGER NOT NULL REFERENCES students(id),
      passout_year  TEXT    NOT NULL,
      moved_by      TEXT    NOT NULL,
      moved_at      TIMESTAMPTZ DEFAULT NOW(),
      notes         TEXT,
      UNIQUE(school_id, student_id)
    )
  `).catch(() => {})
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_passout_students_school ON passout_students(school_id)
  `).catch(() => {})

  // ── Watchline: request_logs ───────────────────────────────────────────────
  // One row per HTTP request for schools with api-monitoring enabled.
  // school_id is nullable — platform-level errors have no school context.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS request_logs (
      id            BIGSERIAL PRIMARY KEY,
      school_id     INTEGER     REFERENCES schools(id) ON DELETE CASCADE,
      route         TEXT        NOT NULL,
      method        VARCHAR(10) NOT NULL,
      status_code   SMALLINT    NOT NULL,
      duration_ms   INTEGER     NOT NULL,
      actor_role    VARCHAR(30),
      actor_email   VARCHAR(200),
      error_code    VARCHAR(50),
      error_message TEXT,
      created_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS rl_school_time ON request_logs (school_id, created_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS rl_status      ON request_logs (status_code)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS rl_route       ON request_logs (route, created_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS rl_created     ON request_logs (created_at DESC)`).catch(() => {})

  // ── Watchline: error_events ───────────────────────────────────────────────
  // Written on every non-2xx or caught exception regardless of monitoring toggle —
  // errors are always captured so platform admin can see failures even for schools
  // that have monitoring off.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS error_events (
      id             BIGSERIAL PRIMARY KEY,
      school_id      INTEGER     REFERENCES schools(id) ON DELETE CASCADE,
      severity       VARCHAR(10) NOT NULL CHECK (severity IN ('info','warn','error','critical')),
      source         VARCHAR(50) NOT NULL,
      route          TEXT,
      error_name     TEXT,
      error_message  TEXT        NOT NULL,
      stack_trace    TEXT,
      context        JSONB       DEFAULT '{}',
      actor_email    VARCHAR(200),
      request_log_id BIGINT      REFERENCES request_logs(id) ON DELETE SET NULL,
      created_at     TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS ee_school_time ON error_events (school_id, created_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS ee_severity    ON error_events (severity, created_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS ee_created     ON error_events (created_at DESC)`).catch(() => {})

  // ── Fee receipt branding (logo reuses existing logo_url; header is a list of styled blocks) ──
  await pool.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS receipt_header_blocks JSONB DEFAULT '[]'`).catch(() => {})
  await pool.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS logo_align VARCHAR(10) DEFAULT 'center'`).catch(() => {})

  // ── School Expenses — tracks money the school spends (salaries, utilities,
  // maintenance, supplies, ...), the mirror of Fee Management which tracks
  // money collected from students. Fully separate tables/routes/UI; nothing
  // here is read or written by any Fee Management code path.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS expense_categories (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL,
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(school_id, name)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_expense_categories_school ON expense_categories(school_id)`).catch(() => {})

  await pool.query(`CREATE SEQUENCE IF NOT EXISTS voucher_number_seq START 1000`).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS expenses (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
      title VARCHAR(200) NOT NULL,
      payee_name VARCHAR(150),
      amount NUMERIC(10,2) NOT NULL,
      expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
      payment_mode VARCHAR(20) NOT NULL DEFAULT 'cash',
      transaction_ref VARCHAR(200),
      notes TEXT,
      voucher_number VARCHAR(50) UNIQUE,
      recorded_by_name VARCHAR(100),
      recorded_by_id INTEGER,
      is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_expenses_school_date ON expenses(school_id, expense_date DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category_id)`).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS expense_attachments (
      id SERIAL PRIMARY KEY,
      expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
      file_url TEXT NOT NULL,
      file_name VARCHAR(255),
      uploaded_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_expense_attachments_expense ON expense_attachments(expense_id)`).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS expense_audit_log (
      id SERIAL PRIMARY KEY,
      expense_id INTEGER NOT NULL,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      action VARCHAR(20) NOT NULL,
      changed_by_name VARCHAR(100),
      changes JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_expense_audit_expense ON expense_audit_log(expense_id, created_at DESC)`).catch(() => {})

  // ── Platform usage analytics — login/session tracking across all 5 roles ──
  // Deliberately separate from Watchline (request_logs/error_events), which
  // is opt-in per school, API-call-only, and short-retention by design for
  // debugging. Usage analytics needs the opposite: always-on for every
  // school, tracks actual login events + active time (not API traffic), and
  // needs months of history for trend charts, so it gets its own table with
  // its own (longer) retention rather than overloading Watchline's purpose.
  //
  // actor_id/role are a polymorphic pair, not a hard FK — school_admin and
  // platform_admin live in `users`, but teacher/student/parent each have
  // their own separate identity table, so no single FK target exists (same
  // reason platform_audit_log.actor_id has no cross-role FK either).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS usage_sessions (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      actor_id INTEGER NOT NULL,
      actor_role VARCHAR(20) NOT NULL,   -- school_admin|principal|vice_principal|teacher|student|parent|platform_admin
      actor_name VARCHAR(200),
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ,
      duration_seconds INTEGER
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_usage_sessions_school ON usage_sessions(school_id, started_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_usage_sessions_actor ON usage_sessions(actor_role, actor_id, started_at DESC)`).catch(() => {})
  // Heartbeats update last_seen_at frequently — an open index on that alone
  // would churn constantly, so it's intentionally NOT indexed separately;
  // the rollup job scans by started_at/ended_at instead.

  // Pre-aggregated daily rollup so the dashboard never scans raw session rows
  // (each portal's heartbeat can produce a lot of rows over time, and the
  // Supabase pool here is connection-constrained — see CLAUDE.md — so the
  // dashboard's normal-path queries hit this small summary table, not the
  // raw event log).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS usage_daily_rollup (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      actor_role VARCHAR(20) NOT NULL,
      login_count INTEGER NOT NULL DEFAULT 0,
      unique_actors INTEGER NOT NULL DEFAULT 0,
      total_duration_seconds INTEGER NOT NULL DEFAULT 0,
      UNIQUE(school_id, day, actor_role)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_usage_rollup_school_day ON usage_daily_rollup(school_id, day DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_usage_rollup_day ON usage_daily_rollup(day DESC)`).catch(() => {})

  // ── Feature-level usage — which module/tab each portal actually opens ──
  // usage_sessions only proves someone logged in, not what they used. Every
  // portal already funnels tab switches through one navigateTo(key) function
  // (school-admin, teacher, student, parent), so a single tracking call there
  // captures every feature open with no per-button wiring. nav_key reuses
  // each portal's existing key strings as-is (school-admin's already match
  // lib/features.ts's ALL_FEATURES keys 1:1; teacher/student/parent keys are
  // portal-local and scoped by portal + actor_role, not force-fit into that
  // catalog). Raw events kept short-retention-ish via the same
  // pre-aggregated-rollup pattern as usage_sessions, for the same reason:
  // the dashboard should never scan raw per-click rows.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS feature_usage_events (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      actor_id INTEGER NOT NULL,
      actor_role VARCHAR(20) NOT NULL,
      portal VARCHAR(20) NOT NULL,   -- school-admin|teacher|student|parent|platform-admin
      nav_key VARCHAR(60) NOT NULL,  -- e.g. 'fee-management', 'syllabus', 'my-classes'
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feature_events_school ON feature_usage_events(school_id, created_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feature_events_key ON feature_usage_events(nav_key, created_at DESC)`).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS feature_usage_daily_rollup (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      portal VARCHAR(20) NOT NULL,
      nav_key VARCHAR(60) NOT NULL,
      actor_role VARCHAR(20) NOT NULL,
      open_count INTEGER NOT NULL DEFAULT 0,
      unique_actors INTEGER NOT NULL DEFAULT 0,
      UNIQUE(school_id, day, portal, nav_key, actor_role)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feature_rollup_school_day ON feature_usage_daily_rollup(school_id, day DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feature_rollup_key_day ON feature_usage_daily_rollup(nav_key, day DESC)`).catch(() => {})

  // ── Teacher uniqueness — was app-level-only (SELECT-then-INSERT), so two
  // concurrent bulk imports/onboards could both pass the check and both
  // insert, producing real duplicate rows (same login email, or same
  // employee_id shown in the UI). A concurrent-safe partial unique index is
  // the only thing that actually closes that race; the app-level checks stay
  // in place too so a conflict shows as a friendly per-row message instead of
  // a raw 500. Partial (WHERE removed_at IS NULL) so a soft-deleted teacher's
  // old email/phone/employee_id can be reused without a manual cleanup step.
  // CONCURRENTLY skipped (can't run inside this pool's implicit transaction);
  // guarded by a pre-check against existing dirty data so a startup that hits
  // real duplicates logs a warning instead of crashing ensureDB() every boot.
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_email_unique
      ON teachers (LOWER(email))
      WHERE email IS NOT NULL AND removed_at IS NULL
  `).catch(err => {
    console.error('[migration] Skipped idx_teachers_email_unique — likely pre-existing duplicate active teacher emails. Resolve manually (see removed_at IS NULL rows sharing an email) then rerun.', err.message)
  })
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_school_phone_unique
      ON teachers (school_id, phone)
      WHERE phone IS NOT NULL AND removed_at IS NULL
  `).catch(err => {
    console.error('[migration] Skipped idx_teachers_school_phone_unique — likely pre-existing duplicate active teacher phones within a school.', err.message)
  })
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_school_employee_id_unique
      ON teachers (school_id, employee_id)
      WHERE employee_id IS NOT NULL AND removed_at IS NULL
  `).catch(err => {
    console.error('[migration] Skipped idx_teachers_school_employee_id_unique — likely pre-existing duplicate active employee_ids within a school.', err.message)
  })

  // Parent phone uniqueness, scoped per school (not global — the same phone
  // legitimately recurs across different schools' unrelated parents, and
  // pre-existing data confirms zero same-school collisions today). This is
  // what makes "phone" a safe login lookup alongside email in
  // /api/parent/auth/login — without it, a phone-based lookup could match
  // more than one row within a school.
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_parents_school_phone_unique
      ON parents (school_id, phone)
      WHERE phone IS NOT NULL AND phone != ''
  `).catch(err => {
    console.error('[migration] Skipped idx_parents_school_phone_unique — likely pre-existing duplicate active parent phones within a school.', err.message)
  })

  // WhatsApp tables — already present in the fresh-bootstrap migrations[]
  // array above, but that array only ever runs during initDB()'s fresh-DB
  // path, never on an existing already-bootstrapped database (same class of
  // gap as the teacher/parent unique indexes above). Re-declared here,
  // idempotently, so lib/whatsapp.ts's audit-log insert has somewhere to
  // write on every database, not just ones bootstrapped after these tables
  // were added to the schema.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS school_whatsapp_config (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      provider VARCHAR(20) NOT NULL DEFAULT 'meta',
      access_token_encrypted TEXT,
      phone_number_id VARCHAR(50),
      waba_id VARCHAR(50),
      fee_reminder_template VARCHAR(100),
      payment_receipt_template VARCHAR(100),
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      sent_by_user_id INTEGER,
      sent_by_name TEXT,
      recipient_phone VARCHAR(20) NOT NULL,
      recipient_name TEXT,
      message_type VARCHAR(50) NOT NULL,
      template_name VARCHAR(100),
      template_params JSONB DEFAULT '{}',
      provider VARCHAR(20) NOT NULL,
      provider_message_id TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'queued',
      failure_reason TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      sent_at TIMESTAMPTZ,
      delivered_at TIMESTAMPTZ,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_school ON whatsapp_messages(school_id, created_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_type ON whatsapp_messages(school_id, message_type)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_status ON whatsapp_messages(school_id, status)`).catch(() => {})

  // ── Retire the legacy flat syllabus_topics table ────────────────────────────
  // Superseded long ago by the normalized school_subjects -> school_chapters ->
  // school_topics -> school_topic_progress hierarchy. No live route has read or
  // written to syllabus_topics for some time — the only other reference was one
  // covered_by=NULL unlink in the teacher-removal route, now removed alongside
  // this. Rather than a bare DROP, rename it to an _archived table first so any
  // pre-existing rows stay queryable (e.g. via a one-off SELECT) instead of
  // being silently destroyed — this only ever runs once, since the second time
  // through, syllabus_topics no longer exists and the rename is a no-op.
  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'syllabus_topics')
         AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'syllabus_topics_archived') THEN
        ALTER TABLE syllabus_topics RENAME TO syllabus_topics_archived;
      END IF;
    END $$;
  `).catch(() => {})
  // A fresh install never created syllabus_topics at all (removed from the
  // bootstrap block above) — this covers the case where it somehow still
  // exists post-rename-attempt (e.g. the rename above failed/raced) so no
  // environment is ever left with a live, unused syllabus_topics table.
  await pool.query(`DROP TABLE IF EXISTS syllabus_topics`).catch(() => {})

  // ── Class Syllabus Setup — per-class chapter/topic visibility ──────────────
  // A teacher's own curated view of a subject's board-mandated content: the
  // platform-admin JSON import isn't always accurate, and non-custom
  // chapters/topics can never be renamed or deleted (that guardrail stays
  // exactly as-is) — this is the escape hatch, one class at a time, without
  // touching the school's shared copy at all.
  //
  // Absence of a row always means "active" at this table's own level — the
  // DEFAULT TRUE below is not just a convenience, it's load-bearing: any
  // teacher who has never opened Setup for a subject must keep seeing
  // everything, unchanged from today's behavior. Rows are written ONLY by
  // POST /api/syllabus/setup/apply — never pre-populated on subscribe, never
  // written just from opening/viewing the Setup screen.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS class_chapter_visibility (
      id SERIAL PRIMARY KEY,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      school_chapter_id INTEGER NOT NULL REFERENCES school_chapters(id) ON DELETE CASCADE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(class_id, school_chapter_id)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_class_chapter_visibility_class ON class_chapter_visibility(class_id)`).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS class_topic_visibility (
      id SERIAL PRIMARY KEY,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      school_topic_id INTEGER NOT NULL REFERENCES school_topics(id) ON DELETE CASCADE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(class_id, school_topic_id)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_class_topic_visibility_class ON class_topic_visibility(class_id)`).catch(() => {})

  // Tracks whether a teacher has completed setup at least once for a
  // (class, subject) pair — GET /api/syllabus/setup reads this to tell the
  // frontend whether to render the Setup screen unchecked-by-default (first
  // time) or pre-filled with the teacher's actual current selection (re-edit
  // via "Edit Syllabus Setup"). setup_completed_at stays NULL until the
  // first real Apply submission.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS class_subject_setup_status (
      id SERIAL PRIMARY KEY,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      school_subject_id INTEGER NOT NULL REFERENCES school_subjects(id) ON DELETE CASCADE,
      setup_completed_at TIMESTAMPTZ,
      setup_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      UNIQUE(class_id, school_subject_id)
    )
  `).catch(() => {})

  // ── Class Syllabus Setup — semester-wise organization (per class, not shared) ──
  // A teacher can optionally group their class's chapters under Semester 1/2/...
  // headers in the Setup screen — purely a per-class display/organization aid on
  // top of the same select/deselect flow, deliberately NOT written to the
  // shared school_chapters.semester column (which is the school-wide book-tab
  // grouping every class/teacher of that subscribed subject shares). Two
  // classes can split the same subject into different semester counts/groupings
  // without affecting each other.
  await pool.query(`ALTER TABLE class_chapter_visibility ADD COLUMN IF NOT EXISTS semester_label VARCHAR(50)`).catch(() => {})
  await pool.query(`ALTER TABLE class_subject_setup_status ADD COLUMN IF NOT EXISTS semester_mode BOOLEAN NOT NULL DEFAULT FALSE`).catch(() => {})
  await pool.query(`ALTER TABLE class_subject_setup_status ADD COLUMN IF NOT EXISTS semester_count INTEGER`).catch(() => {})

  // ── Backfill school_subjects.master_subject_id ────────────────────────────────
  // Only POST /api/school/subscribe ever set this FK on INSERT. Every other path
  // that creates a school_subjects row as a side effect of adding content —
  // bulk-import, bootstrap-chapters, and the syllabus/chapters find-or-create —
  // leaves it NULL, and copy-from-year then just carries that NULL forward into
  // the next academic year. The Digital Library and the syllabus materials panel
  // both join through this FK to master_subject_materials, so a NULL here makes
  // real uploaded textbooks/handbooks silently invisible even though the school
  // genuinely subscribed to that (board, grade, subject) elsewhere. Backfill by
  // matching master_subjects on (grade, subject_name) — case-insensitively, since
  // find-or-create paths don't normalize casing — preferring the row whose board
  // also matches when school_subjects.board is set. Also backfills a NULL board
  // from the matched master row, purely cosmetic but keeps the two columns
  // consistent for anything else that reads school_subjects.board directly.
  await pool.query(`
    UPDATE school_subjects ss
    SET master_subject_id = m.id,
        board = COALESCE(ss.board, m.board)
    FROM master_subjects m
    WHERE ss.master_subject_id IS NULL
      AND m.grade = ss.grade
      AND lower(m.subject_name) = lower(ss.subject_name)
      AND (ss.board IS NULL OR m.board = ss.board)
      AND NOT EXISTS (
        SELECT 1 FROM master_subjects m2
        WHERE m2.grade = ss.grade AND lower(m2.subject_name) = lower(ss.subject_name)
          AND m2.id <> m.id
          AND (ss.board IS NULL OR m2.board = ss.board)
      )
  `).catch((e: unknown) => {
    console.error('[db] school_subjects.master_subject_id backfill failed', e)
  })

  // ── Syllabus coverage trend (school-admin's Syllabus Tracking screen) ──────
  // One row per (class, school_subject, snapshot_date) captured weekly by
  // /api/cron/syllabus-coverage-snapshot, so the trend chart has a real
  // history to plot instead of only ever showing today's single point.
  // total_chapters/covered_chapters here use the exact same chapter-covered
  // definition as GET /api/syllabus/analytics (a chapter counts as covered
  // only when every one of its (visible) topics is covered) — captured as a
  // point-in-time count, not recomputed retroactively, so past weeks keep
  // reading correctly even if a class's chapter set changes later (a chapter
  // added/removed via Class Syllabus Setup only affects snapshots taken
  // after that change).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS syllabus_coverage_snapshots (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      school_subject_id INTEGER NOT NULL REFERENCES school_subjects(id) ON DELETE CASCADE,
      academic_year VARCHAR(20) NOT NULL,
      snapshot_date DATE NOT NULL,
      total_chapters INTEGER NOT NULL,
      covered_chapters INTEGER NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(class_id, school_subject_id, snapshot_date)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_syllabus_coverage_snapshots_lookup ON syllabus_coverage_snapshots(school_id, class_id, academic_year)`).catch(() => {})

  // ── Exam Marks System v2 — admin-created exams, teacher review, real ──────
  // parent identity, class_subjects FK. See EXAM-MARKS-FEATURE-README.md.
  // created_by was NOT NULL REFERENCES teachers(id) — admin-created exams
  // have no teacher creator, so this must become nullable before any admin
  // exam can be inserted at all.
  await pool.query(`ALTER TABLE exam_records ALTER COLUMN created_by DROP NOT NULL`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS created_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS exam_group_id UUID`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS entry_opened_at TIMESTAMPTZ`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS teacher_reviewed_at TIMESTAMPTZ`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS teacher_reviewed_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS released_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL`).catch(() => {})
  // Existing rows default to 'draft'/'collecting'/'published' under the old
  // 3-state model — map them onto the new 4-state lifecycle once so old data
  // reads correctly under the new status checks (draft has no v2 equivalent
  // short of 'scheduled'; a draft exam had no subjects yet either way).
  await pool.query(`UPDATE exam_records SET status = 'scheduled' WHERE status = 'draft'`).catch(() => {})
  await pool.query(`UPDATE exam_records SET status = 'released', released_at = published_at WHERE status = 'published'`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_exam_records_group ON exam_records(exam_group_id)`).catch(() => {})

  await pool.query(`ALTER TABLE exam_subjects ADD COLUMN IF NOT EXISTS class_subject_id INTEGER REFERENCES class_subjects(id) ON DELETE SET NULL`).catch(() => {})
  await pool.query(`ALTER TABLE exam_subjects ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ`).catch(() => {})
  await pool.query(`ALTER TABLE exam_subjects ADD COLUMN IF NOT EXISTS reopened_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL`).catch(() => {})
  // Best-effort backfill of the new FK for existing rows — matched by
  // (class_id via exam_records, subject_name). Left NULL where ambiguous or
  // no longer present in class_subjects; exam_subjects.subject_name remains
  // the display fallback either way, so this never breaks an existing row.
  await pool.query(`
    UPDATE exam_subjects es
    SET class_subject_id = cs.id
    FROM exam_records er, class_subjects cs
    WHERE es.exam_id = er.id
      AND cs.class_id = er.class_id
      AND lower(cs.subject_name) = lower(es.subject_name)
      AND es.class_subject_id IS NULL
  `).catch(() => {})

  await pool.query(`ALTER TABLE parent_mark_acks ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES parents(id) ON DELETE SET NULL`).catch(() => {})
  // Best-effort backfill: link existing typed-name acks to a real parent
  // account where the student has exactly one linked parent (the common
  // case) — ambiguous multi-parent students are left NULL rather than guessed.
  await pool.query(`
    UPDATE parent_mark_acks pma
    SET parent_id = sp.parent_id
    FROM (
      SELECT student_id, MIN(parent_id) AS parent_id, COUNT(*) AS cnt
      FROM student_parents GROUP BY student_id
    ) sp
    WHERE pma.student_id = sp.student_id AND sp.cnt = 1 AND pma.parent_id IS NULL
  `).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS parent_mark_ack_nudges (
      id SERIAL PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      nudged_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      nudged_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_parent_mark_ack_nudges_exam_student ON parent_mark_ack_nudges(exam_id, student_id)`).catch(() => {})

  // Parent notifications did not exist before this feature — notifications
  // only ever had teacher/student/school recipient columns (confirmed absent
  // by the exams/marks investigation; GET /api/notifications explicitly
  // 401'd every parent session). Adding a real recipient column makes parent
  // notifications (exam scheduled, marks released, ack nudges) a first-class
  // case of the same table, not a special path.
  await pool.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_parent_id INTEGER REFERENCES parents(id) ON DELETE CASCADE`).catch(() => {})
  await pool.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_recipient_parent ON notifications(recipient_parent_id, is_read)`).catch(() => {})

  // ── Combined 'exam-marks' feature flag — replaces exam-schedule + results ──
  // The exam/marks feature used to be gated by two separate flags
  // (exam-schedule for school-admin's screen + parent's exam calendar,
  // results for student/parent's marks views) — a school could end up with
  // admin able to schedule exams while students/parents couldn't see
  // results, or the reverse. Consolidated into one 'exam-marks' flag
  // covering all four portals. Seeded from exam-schedule's existing
  // per-tier values (both flags had identical basic/standard/premium
  // settings in practice) so no existing school's access changes; a
  // brand-new database with neither old key configured falls through to
  // the same basic=off/standard+premium=on default every other
  // student/parent-portal feature uses.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    SELECT 'exam-marks', tier, enabled FROM plan_features WHERE feature_key = 'exam-schedule'
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('exam-marks', 'basic', false), ('exam-marks', 'standard', true), ('exam-marks', 'premium', true)
    ON CONFLICT (feature_key, tier) DO NOTHING
  `).catch(() => {})
  // Carry over any per-school override that existed on either old key —
  // whichever value was set wins if both happened to be overridden
  // differently (shouldn't occur in practice, but ON CONFLICT DO NOTHING
  // keeps the first one written rather than erroring).
  await pool.query(`
    INSERT INTO school_feature_overrides (school_id, feature_key, enabled)
    SELECT school_id, 'exam-marks', enabled FROM school_feature_overrides
    WHERE feature_key IN ('exam-schedule', 'results')
    ON CONFLICT (school_id, feature_key) DO NOTHING
  `).catch(() => {})
  // The old keys are removed from ALL_FEATURES (lib/features.ts) so they no
  // longer appear in the platform-admin matrix or gate anything — their
  // plan_features/school_feature_overrides rows are left in place rather
  // than deleted (harmless dead data, and safer than a destructive DELETE
  // in a migration that runs unattended on every school's database).

  // ── One-time backfill: class_subjects gaps for already-subscribed grades ──
  // Before this session, a subject subscribed via Syllabus Customizer was
  // only auto-assigned to classes that (a) already existed AND were
  // explicitly checked in the Subscribe modal's class-picker, or (b) were
  // created AFTER the subject was subscribed. A class created earlier, or
  // left unchecked at subscribe time, never caught up on its own — stuck
  // showing that subject as a manual "click to add" suggestion in Class
  // Management forever. POST /api/school/subscribe and POST /api/classes
  // both now auto-assign correctly going forward; this fixes the gap for
  // data that already exists.
  //
  // Deliberately a ONE-TIME pass, not a check that re-runs on every page
  // load: class_subjects has no soft-delete, so a subject an admin
  // genuinely removed from one specific class (e.g. that section doesn't
  // take an elective) is indistinguishable from one that was simply never
  // added — a live reconciliation would silently resurrect a deliberate
  // removal. Running once, gated by SCHEMA_VERSION like every other
  // migration here, fixes today's real gaps without ever touching a
  // decision made after this point.
  try {
    const { rows: gaps } = await pool.query(`
      SELECT DISTINCT ss.school_id, ss.grade, ss.subject_name, c.id AS class_id
      FROM school_subjects ss
      JOIN classes c ON c.school_id = ss.school_id AND c.grade = ss.grade AND c.deleted_at IS NULL
      WHERE NOT EXISTS (
        SELECT 1 FROM class_subjects cs WHERE cs.class_id = c.id AND cs.subject_name = ss.subject_name
      )
    `)
    if (gaps.length > 0) {
      // Cache each school's active teaching staff — most schools have many
      // gap rows sharing the same school_id, no need to re-query per row.
      const staffCache = new Map<number, { id: number; subject: string; teaches_grades: string | null }[]>()
      for (const gap of gaps) {
        if (!staffCache.has(gap.school_id)) {
          const { rows: staff } = await pool.query(
            `SELECT id, subject, teaches_grades FROM teachers
             WHERE school_id = $1 AND staff_type = 'teaching' AND status = 'active'
               AND subject IS NOT NULL AND subject != ''`,
            [gap.school_id]
          )
          staffCache.set(gap.school_id, staff)
        }
        const staff = staffCache.get(gap.school_id)!
        const eligible = staff.filter(t => {
          if (!t.teaches_grades) return true
          const allowed = t.teaches_grades.split(',').map((g: string) => g.trim().toUpperCase())
          return allowed.includes(gap.grade.toUpperCase())
        })
        const resolvedTeacherId = matchTeacher(gap.subject_name, eligible.length > 0 ? eligible : staff)
        await pool.query(
          `INSERT INTO class_subjects (class_id, subject_name, teacher_id, periods_per_week)
           VALUES ($1, $2, $3, 4)
           ON CONFLICT (class_id, subject_name) DO NOTHING`,
          [gap.class_id, gap.subject_name, resolvedTeacherId]
        )
      }
      console.log(`[db] class_subjects backfill: filled ${gaps.length} missing (class, subscribed subject) gap(s)`)
    }
  } catch (e: unknown) {
    console.error('[db] class_subjects backfill failed', e)
  }

  // ── Feedback Management ────────────────────────────────────────────────
  // public_code is deliberately separate from schools.school_code (the
  // admin/teacher login identifier) — this one gets printed on a QR poster
  // that anyone can scan/photograph, and must be freely rotatable without
  // ever affecting login.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS feedback_settings (
      school_id    INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      public_code  VARCHAR(20) NOT NULL UNIQUE,
      is_active    BOOLEAN NOT NULL DEFAULT TRUE,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS feedback_categories (
      id          SERIAL PRIMARY KEY,
      school_id   INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      role        VARCHAR(20) NOT NULL,
      key         VARCHAR(50) NOT NULL,
      label       VARCHAR(100) NOT NULL,
      icon        VARCHAR(10),
      department  VARCHAR(100),
      is_active   BOOLEAN NOT NULL DEFAULT TRUE,
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(school_id, role, key)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_categories_school_role ON feedback_categories(school_id, role)`).catch(() => {})

  // Submission identity/context only — ratings live in feedback_submission_ratings
  // (a submission can rate several categories at once; the issue pipeline
  // operates on individual ratings, not whole submissions).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS feedback_submissions (
      id               SERIAL PRIMARY KEY,
      school_id        INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      role             VARCHAR(20) NOT NULL,
      is_anonymous     BOOLEAN NOT NULL DEFAULT FALSE,
      submitter_name   VARCHAR(150),
      submitter_phone  VARCHAR(50),
      quick_pick_tags  TEXT,
      free_text        TEXT,
      voice_object_key VARCHAR(255),
      ip_hash          VARCHAR(64) NOT NULL,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_submissions_school_created ON feedback_submissions(school_id, created_at DESC)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_submissions_rate_limit ON feedback_submissions(school_id, ip_hash, created_at)`).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS feedback_submission_ratings (
      id             SERIAL PRIMARY KEY,
      submission_id  INTEGER NOT NULL REFERENCES feedback_submissions(id) ON DELETE CASCADE,
      school_id      INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      category_id    INTEGER REFERENCES feedback_categories(id) ON DELETE SET NULL,
      category_key   VARCHAR(50) NOT NULL,
      category_label VARCHAR(100) NOT NULL,
      department     VARCHAR(100),
      rating         SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
      priority       VARCHAR(10),
      status         VARCHAR(20) NOT NULL DEFAULT 'open',
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_ratings_submission ON feedback_submission_ratings(submission_id)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_ratings_school_category ON feedback_submission_ratings(school_id, category_key)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_ratings_issues ON feedback_submission_ratings(school_id, priority, status) WHERE priority IS NOT NULL`).catch(() => {})

  // Rate-limit log for the public, unauthenticated voice-upload-url route —
  // separate from feedback_submissions' own ip_hash column because a voice
  // upload attempt doesn't necessarily result in a submission (an attacker
  // could otherwise mint unlimited presigned R2 PUT URLs for free).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS feedback_voice_upload_log (
      id         SERIAL PRIMARY KEY,
      school_id  INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      ip_hash    VARCHAR(64) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_voice_upload_log_rate_limit ON feedback_voice_upload_log(school_id, ip_hash, created_at)`).catch(() => {})

  // Advanced Forms (Meeting/Event/Exam/Academic) — a structured-fields
  // alternative to category emoji-ratings, reached from the "Advanced
  // Forms" role card. advanced_form_data is an opaque JSON blob of
  // whatever fields that form type defines (see ADVANCED_FORM_FIELDS in
  // app/feedback/[code]/types.ts) — no per-field columns, so adding a
  // field to a form type needs no migration.
  await pool.query(`ALTER TABLE feedback_submissions ADD COLUMN IF NOT EXISTS advanced_form_type VARCHAR(20)`).catch(() => {})
  await pool.query(`ALTER TABLE feedback_submissions ADD COLUMN IF NOT EXISTS advanced_form_data JSONB`).catch(() => {})

  // School-editable tagline printed on the QR poster under the school name.
  // NULL = use DEFAULT_POSTER_QUOTE from lib/feedback-defaults.ts, so the
  // default can change without a data migration.
  await pool.query(`ALTER TABLE feedback_settings ADD COLUMN IF NOT EXISTS poster_quote VARCHAR(160)`).catch(() => {})

  // Event/place-specific QR codes ("QR points") — each has its own public
  // code + poster, is scoped to an existing form (category ratings, or one
  // Advanced Form type) and to chosen roles, and optionally stops accepting
  // feedback after closes_on (inclusive, IST — the pool sets the session
  // time zone). The school-wide feedback_settings.public_code keeps working
  // alongside these as the general "any feedback" QR.
  //   form_type     'rating' or an ADVANCED_FORM_TYPES key
  //   roles         allowed FeedbackRole keys (never 'other')
  //   category_ids  rating form only; empty = respondent picks from all
  //                 active categories of their role
  await pool.query(`
    CREATE TABLE IF NOT EXISTS feedback_qr_points (
      id            SERIAL PRIMARY KEY,
      school_id     INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      code          VARCHAR(20) NOT NULL UNIQUE,
      kind          VARCHAR(10) NOT NULL DEFAULT 'event',
      title         VARCHAR(120) NOT NULL,
      venue         VARCHAR(120),
      event_date    DATE,
      details       VARCHAR(300),
      form_type     VARCHAR(20) NOT NULL DEFAULT 'rating',
      roles         TEXT[] NOT NULL,
      category_ids  INTEGER[] NOT NULL DEFAULT '{}',
      poster_quote  VARCHAR(160),
      closes_on     DATE,
      is_active     BOOLEAN NOT NULL DEFAULT TRUE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_qr_points_school ON feedback_qr_points(school_id, created_at DESC)`).catch(() => {})
  // NULL = came in through the school-wide QR.
  await pool.query(`ALTER TABLE feedback_submissions ADD COLUMN IF NOT EXISTS qr_point_id INTEGER REFERENCES feedback_qr_points(id) ON DELETE SET NULL`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_submissions_qr_point ON feedback_submissions(qr_point_id) WHERE qr_point_id IS NOT NULL`).catch(() => {})

  // Archive: "clearing" a feedback folder moves its submissions here instead
  // of deleting them (after a mandatory Excel export). Archived rows are left
  // out of every folder, dashboard and issue-pipeline query via
  // lib/feedback-source.ts; the Archive folder can restore or purge them.
  await pool.query(`ALTER TABLE feedback_submissions ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_submissions_archived ON feedback_submissions(school_id, archived_at) WHERE archived_at IS NOT NULL`).catch(() => {})

  // One-time backfill: seed default categories for schools that existed
  // before this feature shipped, in a single set-based query. New schools
  // get the same defaults synchronously in POST /api/schools — both read
  // DEFAULT_FEEDBACK_CATEGORIES from lib/feedback-defaults.ts so the list is
  // defined exactly once. ON CONFLICT DO NOTHING makes this safe to re-run
  // on every startup.
  try {
    const { sql, params } = buildFeedbackCategoryBackfillAllQuery()
    await pool.query(sql, params)
  } catch (e: unknown) {
    console.error('[db] feedback_categories backfill failed', e)
  }

  // ── AI Access (Platform Admin) ──────────────────────────────────────────
  // Separate concept from school_subscriptions.tier (basic/standard/premium
  // feature plan) and from the AI Hub RAG chatbot's own school_ai_subscriptions
  // schema (built on a different branch, not present here). This table only
  // tracks which AI Access tier a platform admin has assigned to a school —
  // 'ai_pro' is accepted for forward-compatibility but has no working
  // chatbot behind it yet (UI shows "coming soon" until that lands).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS school_ai_access (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      tier VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (tier IN ('none', 'ai_basic', 'ai_pro')),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})

  // ── Exam Management v3 — schedule detail, targeting, cancellation, reminders ──
  // Extends exam_records with the fields the v2 schema never carried (time,
  // room, syllabus, instructions, an invigilator distinct from the marks-entry
  // subject teacher, academic year) and adds a real 'cancelled' terminal
  // status alongside hard DELETE (cancel keeps history + notifies; delete
  // removes the row outright and stays restricted to pre-review exams).
  // student_scope + exam_applicable_students let an exam target specific
  // students instead of always "every active student in the class" — default
  // 'all' preserves every existing exam's behavior unchanged.
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS academic_year VARCHAR(20)`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS start_time TIME`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS end_time TIME`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS duration_minutes INTEGER`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS room VARCHAR(100)`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS syllabus TEXT`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS instructions TEXT`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS assigned_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS student_scope VARCHAR(20) NOT NULL DEFAULT 'all'`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS cancelled_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL`).catch(() => {})
  await pool.query(`ALTER TABLE exam_records ADD COLUMN IF NOT EXISTS cancellation_reason TEXT`).catch(() => {})

  await pool.query(`
    CREATE TABLE IF NOT EXISTS exam_applicable_students (
      id SERIAL PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      UNIQUE(exam_id, student_id)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_exam_applicable_students_exam ON exam_applicable_students(exam_id)`).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_exam_applicable_students_student ON exam_applicable_students(student_id)`).catch(() => {})

  // Dedup log for the 7-day / 1-day / exam-day reminder cron — without this,
  // a cron re-run on the same day (a manual trigger, a retry after a
  // transient failure) would re-send the same reminder to every recipient.
  // One row per (exam_id, reminder_type); the cron INSERTs before it sends
  // and skips any exam already logged for that reminder type.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS exam_reminders_sent (
      id SERIAL PRIMARY KEY,
      exam_id INTEGER NOT NULL REFERENCES exam_records(id) ON DELETE CASCADE,
      reminder_type VARCHAR(20) NOT NULL,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(exam_id, reminder_type)
    )
  `).catch(() => {})

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_exam_records_date_time ON exam_records(school_id, exam_date, start_time, end_time) WHERE status != 'cancelled'`).catch(() => {})

  // Per-school reminder toggles (spec section 11) — one row per school,
  // defaults all-on so existing schools keep getting every reminder they
  // already implicitly got, until an admin turns one off.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS exam_notification_settings (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      remind_7_day BOOLEAN NOT NULL DEFAULT TRUE,
      remind_1_day BOOLEAN NOT NULL DEFAULT TRUE,
      remind_exam_day BOOLEAN NOT NULL DEFAULT TRUE,
      notify_schedule_change BOOLEAN NOT NULL DEFAULT TRUE,
      notify_cancelled BOOLEAN NOT NULL DEFAULT TRUE,
      notify_marks_published BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).catch(() => {})

  // ── Fee tables that were previously only self-healed inline in their own
  // route files (categories/PUT, day-close, payments/cancel, structures/POST),
  // each hit lazily via its own local `CREATE TABLE IF NOT EXISTS` with no
  // shared source of truth. Promoted here so ensureDB() — already the single
  // bootstrap path every other domain relies on — covers them too; the route
  // files now call ensureDB() instead of carrying their own copy of the DDL,
  // which closes off the drift risk of the two copies silently diverging.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_category_changelog (
      id            SERIAL PRIMARY KEY,
      school_id     INTEGER NOT NULL,
      category_id   INTEGER NOT NULL,
      field_changed TEXT    NOT NULL,
      old_value     TEXT,
      new_value     TEXT,
      changed_by    TEXT    NOT NULL DEFAULT 'Admin',
      changed_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_day_close (
      id            SERIAL PRIMARY KEY,
      school_id     INTEGER NOT NULL,
      close_date    DATE    NOT NULL,
      total_cash    NUMERIC(10,2) NOT NULL DEFAULT 0,
      total_cheque  NUMERIC(10,2) NOT NULL DEFAULT 0,
      total_upi     NUMERIC(10,2) NOT NULL DEFAULT 0,
      total_online  NUMERIC(10,2) NOT NULL DEFAULT 0,
      total_dd      NUMERIC(10,2) NOT NULL DEFAULT 0,
      system_cash   NUMERIC(10,2) NOT NULL DEFAULT 0,
      actual_cash   NUMERIC(10,2),
      difference    NUMERIC(10,2),
      receipt_from  TEXT,
      receipt_to    TEXT,
      txn_count     INTEGER NOT NULL DEFAULT 0,
      submitted_by  TEXT NOT NULL,
      submitted_at  TIMESTAMPTZ DEFAULT NOW(),
      notes         TEXT,
      UNIQUE(school_id, close_date)
    )
  `).catch(() => {})
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_payment_corrections (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL,
      payment_id INTEGER NOT NULL,
      ledger_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      action TEXT NOT NULL,                 -- cancel | correct
      old_amount NUMERIC(10,2),
      new_amount NUMERIC(10,2),
      old_mode TEXT, new_mode TEXT,
      reason TEXT NOT NULL,
      done_by TEXT NOT NULL,
      new_receipt_number TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_structure_history (
      id               SERIAL PRIMARY KEY,
      school_id        INTEGER NOT NULL,
      fee_structure_id INTEGER,
      fee_category_id  INTEGER NOT NULL,
      grade            TEXT    NOT NULL,
      academic_year    TEXT    NOT NULL,
      old_amount       NUMERIC(10,2),
      new_amount       NUMERIC(10,2) NOT NULL,
      old_due_day      INTEGER,
      new_due_day      INTEGER NOT NULL,
      change_type      TEXT    NOT NULL DEFAULT 'updated',
      changed_by       TEXT    NOT NULL DEFAULT 'Admin',
      changed_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => {})

  // fee_payments.ledger_id is joined/filtered in nearly every fee route
  // (payments GET, audit-log, day-close, export, passbook, passout,
  // payments/cancel, payments/verify) via `JOIN student_fee_ledger l ON
  // l.id = fp.ledger_id` or `WHERE ledger_id = $1` — never had its own index
  // despite fee_payments growing without bound (one row per payment, forever).
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_fee_payments_ledger ON fee_payments(ledger_id)
  `).catch(() => {})

  // ── One-time backfill: year-end write-offs mislabeled as waiver_type='full' ──
  //
  // What happened: before this fix, a year-end "write off this debt" decision
  // (an admin giving up on collecting from a student who left/graduated
  // without paying) was recorded with the SAME waiver_type ('full') as a
  // genuine discretionary fee waiver granted to a student — e.g. a scholarship
  // or hardship reduction. Because every "Waived" figure in the app (Overview,
  // Reports, Stats, Passbook, Archive, the downloadable Audit Report) excludes
  // only 'carry_forward' bookkeeping entries and treats everything else as a
  // real discretionary waiver, every year-end write-off was silently counted
  // as if the school had chosen to reduce that student's fee — inflating
  // "Waived" and understating "Net Demand" on every closed year's records.
  //
  // The fix (see app/api/fees/year-end/route.ts): write-offs now get their own
  // waiver_type, 'writeoff', which every "Waived" total already excludes
  // alongside 'carry_forward'. This statement retags PAST write-off rows so
  // already-closed years' reports become correct too, not just future ones.
  //
  // How a past write-off is identified: a fee_waivers row with waiver_type =
  // 'full' whose reason matches the exact auto-generated text the year-end
  // route wrote when the admin didn't type a custom reason — 'Year-end
  // write-off <academic year>' (e.g. "Year-end write-off 2026-27"). This only
  // catches write-offs that used that default reason. A write-off where the
  // admin typed their own custom reason instead looks identical, in the
  // data, to a genuine discretionary waiver with an unusual reason — there is
  // no reliable signal to tell those apart after the fact, so this backfill
  // deliberately leaves them as 'full' rather than guessing. Safe to re-run:
  // once retagged to 'writeoff', a row no longer matches waiver_type='full'
  // and this UPDATE will not touch it again.
  await pool.query(`
    UPDATE fee_waivers
    SET waiver_type = 'writeoff'
    WHERE waiver_type = 'full'
      AND reason LIKE 'Year-end write-off %'
  `).catch(() => {})

  // ── Idempotency keys — see lib/idempotency.ts ───────────────────────────────
  // Backs the payments/waivers duplicate-submission guard: a network timeout +
  // client retry (or an impatient double-click) previously had no protection
  // beyond "does the balance still have room for this amount" — which happily
  // admits a genuine duplicate when it does. UNIQUE(school_id, idempotency_key,
  // endpoint) is the actual lock: a second request claiming the same key blocks
  // on this row until the first transaction commits or rolls back, then either
  // replays the first one's stored response or (if it rolled back) proceeds
  // itself — see claimIdempotencyKey()'s comment for the full mechanism.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      id              SERIAL PRIMARY KEY,
      school_id       INTEGER NOT NULL,
      idempotency_key TEXT    NOT NULL,
      endpoint        TEXT    NOT NULL,
      response_status INTEGER,
      response_body   JSONB,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(school_id, idempotency_key, endpoint)
    )
  `).catch(() => {})
  // Rows only need to live long enough to catch a retry (seconds to minutes,
  // realistically) — nothing prunes this table yet. Fine at this scale; revisit
  // with a created_at-based cleanup if it ever becomes a real row-count concern.

  // ── Class Circle birthdays ───────────────────────────────────────────────
  // date_of_birth is optional and never backfilled — existing records are
  // simply never included in the daily birthday sweep until someone fills
  // it in (first-login prompt or profile edit), never a broken/missing state.
  await pool.query(`ALTER TABLE students ADD COLUMN IF NOT EXISTS date_of_birth DATE`).catch(() => {})
  await pool.query(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS date_of_birth DATE`).catch(() => {})
  await pool.query(`ALTER TABLE parents  ADD COLUMN IF NOT EXISTS date_of_birth DATE`).catch(() => {})

  // There is no standalone "grades" table in this schema — students.grade is
  // a plain string, and `classes` rows are per-section (school_id, grade,
  // section), not per-grade. A Class Circle spans every section of a grade,
  // so it's keyed on the natural (school_id, grade) pair directly rather than
  // a foreign key into `classes`. Created lazily (get-or-create) the first
  // time a grade actually needs one — see getOrCreateClassCircle in
  // lib/classCircle.ts — not pre-seeded for every grade in every school.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS class_circles (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      grade VARCHAR(20) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(school_id, grade)
    )
  `).catch(() => {})

  // One row per person per birthday that has actually fired. This is the
  // idempotency ledger for ALL three roles (student/teacher/parent), not
  // just students — the UNIQUE constraint is what guarantees "once per
  // person per year" even if the daily cron somehow runs twice, not just
  // "don't call the job twice" discipline. class_circle_id is only ever set
  // for student posts (the only role shown in a circle); teacher/parent
  // birthdays are notification-only (see the daily cron) and always leave
  // it NULL.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS birthday_posts (
      id SERIAL PRIMARY KEY,
      person_type VARCHAR(10) NOT NULL CHECK (person_type IN ('student', 'teacher', 'parent')),
      person_id INTEGER NOT NULL,
      class_circle_id INTEGER REFERENCES class_circles(id) ON DELETE CASCADE,
      post_date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(person_type, person_id, post_date)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_birthday_posts_circle ON birthday_posts(class_circle_id, post_date)`).catch(() => {})

  // Reactions on a student birthday post only — teacher/parent posts never
  // have a circle_id and never have a wishing UI, so no row is ever created
  // against one. `message` is always the server-side default text, never
  // free-typed by the wisher (no moderation surface needed). One wish per
  // wisher per post — UNIQUE prevents the same classmate padding the count.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS birthday_wishes (
      id SERIAL PRIMARY KEY,
      birthday_post_id INTEGER NOT NULL REFERENCES birthday_posts(id) ON DELETE CASCADE,
      wisher_type VARCHAR(10) NOT NULL CHECK (wisher_type IN ('student', 'teacher', 'parent')),
      wisher_id INTEGER NOT NULL,
      message TEXT NOT NULL DEFAULT 'Happy Birthday! 🎉',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(birthday_post_id, wisher_type, wisher_id)
    )
  `).catch(() => {})
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_birthday_wishes_post ON birthday_wishes(birthday_post_id)`).catch(() => {})

  // ── Server-side sessions for school staff (revocable logout, idle timeout) ──
  // One row per login. The JWT carries the id (`sid`); getSession() rejects a token
  // whose row is revoked, idle or past expires_at, so logout/deactivation take effect
  // immediately instead of waiting for the JWT to expire.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id UUID PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      user_agent VARCHAR(300)
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id) WHERE revoked_at IS NULL`)

  // Revocable sessions for teacher, student and parent portals.  A generic
  // actor key is used because those identities live in three separate tables.
  // The JWT only carries this row's UUID; deleting a cookie is therefore not
  // the security boundary and copied cookies stop working after revocation.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS portal_sessions (
      id UUID PRIMARY KEY,
      actor_type VARCHAR(10) NOT NULL CHECK (actor_type IN ('teacher', 'student', 'parent')),
      actor_id INTEGER NOT NULL,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      user_agent VARCHAR(300)
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_portal_sessions_actor ON portal_sessions(actor_type, actor_id) WHERE revoked_at IS NULL`)

  // Shared, database-backed throttling works across serverless instances. Keys
  // are SHA-256 digests, so email addresses, phone numbers and IPs are not kept
  // in this operational table.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_rate_limits (
      key_hash VARCHAR(64) PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      blocked_until TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_cleanup ON auth_rate_limits(updated_at)`)

  // roll_number is the globally unique WLYL student login id (not the class
  // roll number). Legacy rows may already contain a collision, so a normal
  // unique index cannot always be installed safely. This serialized trigger
  // rejects every future duplicate without rewriting an existing student's
  // login behind their back.
  await pool.query(`
    CREATE OR REPLACE FUNCTION enforce_unique_student_login_id()
    RETURNS trigger AS $$
    BEGIN
      IF NEW.roll_number IS NULL OR BTRIM(NEW.roll_number) = '' THEN
        RETURN NEW;
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext(LOWER(NEW.roll_number)));
      IF EXISTS (
        SELECT 1 FROM students
         WHERE LOWER(roll_number) = LOWER(NEW.roll_number)
           AND id IS DISTINCT FROM NEW.id
      ) THEN
        RAISE EXCEPTION 'student login id already exists' USING ERRCODE = '23505';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql
  `)
  await pool.query(`DROP TRIGGER IF EXISTS trg_unique_student_login_id ON students`)
  await pool.query(`
    CREATE TRIGGER trg_unique_student_login_id
    BEFORE INSERT OR UPDATE OF roll_number ON students
    FOR EACH ROW EXECUTE FUNCTION enforce_unique_student_login_id()
  `)

  // School ID is no longer a login credential, so every onboarding admin needs an email.
  // Older schools were created with the school's contact email optional — backfill the
  // owner account from it where that is unambiguous (skips addresses already used by
  // another user). Owners still without an email need one set by the platform admin.
  await pool.query(`
    UPDATE users u SET email = LOWER(s.email)
      FROM schools s
     WHERE u.school_id = s.id
       AND u.role = 'school_admin' AND u.school_code IS NOT NULL
       AND COALESCE(u.email, '') = ''
       AND COALESCE(s.email, '') <> ''
       AND NOT EXISTS (SELECT 1 FROM users x WHERE LOWER(x.email) = LOWER(s.email))
  `)

  // ── Attendance: session locking, mistake reports, Academic Calendar (#153) ───────────
  // One row per (class, date, session). Its UNIQUE key IS the lock: the first teacher to
  // insert wins, everyone else is told who marked it. attendance keeps the per-student rows.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS attendance_sessions (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      session VARCHAR(20) NOT NULL CHECK (session IN ('morning', 'afternoon')),
      marked_by_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      marked_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      marked_by_name VARCHAR(255) NOT NULL,
      marked_by_role VARCHAR(20) NOT NULL,
      marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_edited_at TIMESTAMPTZ,
      last_edited_by_name VARCHAR(255),
      edit_count INTEGER NOT NULL DEFAULT 0,
      UNIQUE (class_id, date, session)
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_attendance_sessions_school_date ON attendance_sessions(school_id, date)`)
  // Days marked before session locking existed count as already marked (by whoever marked last).
  await pool.query(`
    INSERT INTO attendance_sessions (school_id, class_id, date, session, marked_by_teacher_id, marked_by_name, marked_by_role, marked_at)
    SELECT DISTINCT ON (a.class_id, a.date, a.session)
           a.school_id, a.class_id, a.date, a.session, a.marked_by_teacher_id,
           COALESCE(t.name, 'a teacher'), 'teacher', COALESCE(a.marked_at, NOW())
    FROM attendance a
    LEFT JOIN teachers t ON t.id = a.marked_by_teacher_id
    WHERE a.school_id IS NOT NULL AND a.class_id IS NOT NULL AND a.session IN ('morning', 'afternoon')
    ORDER BY a.class_id, a.date, a.session, a.marked_at DESC NULLS LAST
    ON CONFLICT (class_id, date, session) DO NOTHING
  `)

  // A teacher who spots a wrong record on a locked session tells the admin instead of overwriting it.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS attendance_issue_reports (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      session VARCHAR(20) NOT NULL CHECK (session IN ('morning', 'afternoon')),
      reported_by_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      reported_by_name VARCHAR(255) NOT NULL,
      note TEXT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      resolved_by_name VARCHAR(255),
      resolved_at TIMESTAMPTZ,
      resolution_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_attendance_reports_school ON attendance_issue_reports(school_id, status, created_at DESC)`)
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_reports_open
      ON attendance_issue_reports(class_id, date, session, reported_by_teacher_id) WHERE status = 'open'
  `)

  // Academic Calendar: who can see an entry, who created it, and sane date ranges.
  await pool.query(`ALTER TABLE school_calendar ADD COLUMN IF NOT EXISTS audience VARCHAR(20) NOT NULL DEFAULT 'everyone'`)
  await pool.query(`ALTER TABLE school_calendar ADD COLUMN IF NOT EXISTS created_by_name VARCHAR(255)`)
  await pool.query(`ALTER TABLE school_calendar ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_school_calendar_range ON school_calendar(school_id, event_date, end_date)`)
  // NOT VALID: enforced for new/changed rows without failing on any old bad row.
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'school_calendar_range_chk') THEN
        ALTER TABLE school_calendar ADD CONSTRAINT school_calendar_range_chk
          CHECK (end_date IS NULL OR end_date >= event_date) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'school_calendar_audience_chk') THEN
        ALTER TABLE school_calendar ADD CONSTRAINT school_calendar_audience_chk
          CHECK (audience IN ('everyone', 'staff')) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_status_chk') THEN
        ALTER TABLE attendance ADD CONSTRAINT attendance_status_chk
          CHECK (status IN ('present', 'absent', 'late')) NOT VALID;
      END IF;
    END $$
  `)
  // 0 = Sunday … 6 = Saturday. Weekly-off days are not working days (no marking, not counted).
  await pool.query(`ALTER TABLE schools ADD COLUMN IF NOT EXISTS weekly_off_days SMALLINT[] NOT NULL DEFAULT '{0}'`)

  // The onboarding admin (school_code IS NOT NULL) is the school's recovery path — the
  // only account /api/platform/schools/reset-password recovers. Marked explicitly so it
  // can never be deactivated, even by another school_admin, regardless of what happens
  // to school_code later.
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_primary_admin BOOLEAN NOT NULL DEFAULT FALSE`)
  await pool.query(`
    UPDATE users SET is_primary_admin = TRUE
    WHERE role = 'school_admin' AND school_code IS NOT NULL AND is_primary_admin = FALSE
  `)

  // Per-subject pass mark — exam_subjects already had max_marks (defaulted
  // to 100 at creation, editable via PATCH /api/exams/[id]/subjects/[subjectId]).
  // pass_marks stays NULL until a teacher explicitly configures it right
  // before entering marks for that subject; NULL means "not configured yet"
  // and callers fall back to exam_records.passing_pct (the old exam-wide
  // percentage) so existing exams keep working unchanged.
  await pool.query(`ALTER TABLE exam_subjects ADD COLUMN IF NOT EXISTS pass_marks INTEGER`)
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_records_status_chk') THEN
        ALTER TABLE exam_records ADD CONSTRAINT exam_records_status_chk
          CHECK (status IN ('scheduled', 'collecting', 'teacher_reviewed', 'released', 'cancelled')) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_records_passing_pct_chk') THEN
        ALTER TABLE exam_records ADD CONSTRAINT exam_records_passing_pct_chk
          CHECK (passing_pct BETWEEN 0 AND 100) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_records_student_scope_chk') THEN
        ALTER TABLE exam_records ADD CONSTRAINT exam_records_student_scope_chk
          CHECK (student_scope IN ('all', 'specific')) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_records_duration_chk') THEN
        ALTER TABLE exam_records ADD CONSTRAINT exam_records_duration_chk
          CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 1 AND 1440) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_records_time_range_chk') THEN
        ALTER TABLE exam_records ADD CONSTRAINT exam_records_time_range_chk
          CHECK (start_time IS NULL OR end_time IS NULL OR end_time > start_time) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_subjects_marks_chk') THEN
        ALTER TABLE exam_subjects ADD CONSTRAINT exam_subjects_marks_chk
          CHECK (max_marks > 0 AND (pass_marks IS NULL OR pass_marks BETWEEN 0 AND max_marks)) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_subjects_status_chk') THEN
        ALTER TABLE exam_subjects ADD CONSTRAINT exam_subjects_status_chk
          CHECK (status IN ('pending', 'submitted')) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_marks_value_chk') THEN
        ALTER TABLE exam_marks ADD CONSTRAINT exam_marks_value_chk
          CHECK (marks_obtained IS NULL OR marks_obtained >= 0) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_marks_absence_chk') THEN
        ALTER TABLE exam_marks ADD CONSTRAINT exam_marks_absence_chk
          CHECK (NOT is_absent OR marks_obtained IS NULL) NOT VALID;
      END IF;
    END $$
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_exam_applicable_students_student_exam ON exam_applicable_students(student_id, exam_id)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_exam_marks_exam_student ON exam_marks(exam_id, student_id)`)
  // A school or staff account must remain deletable after marks have been
  // entered. The original FK used the implicit NO ACTION policy, leaving
  // exam_marks as an unexpected blocker even though entered_by is nullable.
  await pool.query(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_marks_entered_by_fkey') THEN
        ALTER TABLE exam_marks DROP CONSTRAINT exam_marks_entered_by_fkey;
      END IF;
      ALTER TABLE exam_marks ADD CONSTRAINT exam_marks_entered_by_fkey
        FOREIGN KEY (entered_by) REFERENCES teachers(id) ON DELETE SET NULL;
    END $$
  `)

  // Syllabus integrity hardening: reject invalid future progress values and
  // retain the same chapter-weighted percentage in historical snapshots that
  // the live analytics UI displays (including partial chapter completion).
  await pool.query(`ALTER TABLE syllabus_coverage_snapshots ADD COLUMN IF NOT EXISTS weighted_coverage_pct NUMERIC(5,2)`)
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'school_topic_progress_status_chk') THEN
        ALTER TABLE school_topic_progress ADD CONSTRAINT school_topic_progress_status_chk
          CHECK (status IN ('pending', 'covered')) NOT VALID;
      END IF;
    END $$
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_school_chapters_name_ci ON school_chapters(school_subject_id, LOWER(TRIM(chapter_name)))`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_school_topics_name_ci ON school_topics(school_chapter_id, LOWER(TRIM(topic_name)))`)

  // ── Push notifications (FCM) ────────────────────────────────────────────────
  // device_tokens: one row per installed browser/app. recipient_role + recipient_id mirror the
  // notifications recipient columns ('school' rows are keyed by school_id, because a school-level
  // notification goes to every admin of that school). token is UNIQUE so a device that logs in as
  // someone else is re-pointed instead of keeping a second owner.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS device_tokens (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      recipient_role VARCHAR(10) NOT NULL CHECK (recipient_role IN ('teacher','student','parent','school')),
      recipient_id INTEGER NOT NULL,
      token TEXT NOT NULL UNIQUE,
      platform VARCHAR(10) NOT NULL CHECK (platform IN ('web','android','ios','expo')),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ DEFAULT NOW()
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_device_tokens_recipient ON device_tokens(recipient_role, recipient_id)`)
  // notifications.push_sent_at is the outbox marker: NULL = not pushed yet. Rows that already exist
  // when the column is first added are stamped so rolling this out never replays old notifications.
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'notifications' AND column_name = 'push_sent_at') THEN
        ALTER TABLE notifications ADD COLUMN push_sent_at TIMESTAMPTZ;
        UPDATE notifications SET push_sent_at = NOW();
      END IF;
    END $$
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_notifications_push_pending ON notifications(created_at) WHERE push_sent_at IS NULL`)

  // The parent mobile app (wlyl-parent-mobile, Expo) registers Expo push tokens, which go through Expo's
  // push service rather than to Firebase directly: one more device_tokens platform, 'expo'.
  await pool.query(`
    DO $$ BEGIN
      ALTER TABLE device_tokens DROP CONSTRAINT IF EXISTS device_tokens_platform_check;
      ALTER TABLE device_tokens ADD CONSTRAINT device_tokens_platform_check CHECK (platform IN ('web','android','ios','expo'));
    END $$
  `)
  // An earlier, unmerged branch (#133) kept Expo tokens in their own table. Where a database has it, move
  // the tokens across so those phones keep getting pushes. The old table is left in place.
  await pool.query(`
    DO $$ BEGIN
      IF to_regclass('public.expo_push_tokens') IS NOT NULL THEN
        INSERT INTO device_tokens (school_id, recipient_role, recipient_id, token, platform, created_at, last_seen_at)
        SELECT school_id, 'parent', parent_id, token, 'expo', created_at, COALESCE(last_used_at, created_at)
          FROM expo_push_tokens
        ON CONFLICT (token) DO NOTHING;
      END IF;
    END $$
  `)

  // Usage tracking, prices and limits for paid services (#358). Records hold ids and
  // counts only — never message text, phone numbers, emails or file names.
  await pool.query(`
    -- Billing tables from the fresh-bootstrap migrations[] list: databases bootstrapped
    -- before they were added never got them, so create them here before altering them.
    CREATE TABLE IF NOT EXISTS billing_cycles (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      cycle_start DATE NOT NULL,
      cycle_end DATE NOT NULL,
      tier VARCHAR(20) NOT NULL,
      plan_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
      included_whatsapp INTEGER NOT NULL DEFAULT 0,
      overage_rate NUMERIC(10,4) NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      closed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS usage_ledger (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      billing_cycle_id INTEGER NOT NULL REFERENCES billing_cycles(id) ON DELETE CASCADE,
      event_type VARCHAR(50) NOT NULL,
      quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
      reference_id INTEGER,
      reference_type VARCHAR(30),
      is_billable BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS saas_invoices (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      billing_cycle_id INTEGER NOT NULL REFERENCES billing_cycles(id),
      invoice_number VARCHAR(50) NOT NULL UNIQUE,
      invoice_date DATE NOT NULL,
      due_date DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
      plan_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
      whatsapp_included INTEGER NOT NULL DEFAULT 0,
      whatsapp_used INTEGER NOT NULL DEFAULT 0,
      whatsapp_overage INTEGER NOT NULL DEFAULT 0,
      overage_charge NUMERIC(10,2) NOT NULL DEFAULT 0,
      total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      notes TEXT,
      generated_by TEXT,
      generated_at TIMESTAMPTZ,
      sent_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS saas_invoice_items (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES saas_invoices(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      item_type VARCHAR(50) NOT NULL,
      description TEXT NOT NULL,
      quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
      unit_rate NUMERIC(10,4) NOT NULL DEFAULT 0,
      amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS saas_payments (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES saas_invoices(id),
      amount NUMERIC(10,2) NOT NULL,
      payment_mode VARCHAR(30) NOT NULL,
      transaction_ref TEXT,
      payment_date DATE NOT NULL,
      recorded_by TEXT NOT NULL,
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS usage_meters (
      key VARCHAR(50) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      unit_label VARCHAR(40) NOT NULL,
      unit_size NUMERIC NOT NULL DEFAULT 1 CHECK (unit_size > 0),
      category VARCHAR(30) NOT NULL,
      our_cost_per_unit NUMERIC,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      is_billable BOOLEAN NOT NULL DEFAULT FALSE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO usage_meters (key, name, unit_label, unit_size, category, our_cost_per_unit, is_billable, sort_order) VALUES
      ('whatsapp.message', 'WhatsApp messages', 'message', 1, 'messaging', 0.13, TRUE, 1),
      ('ai.tokens', 'AI usage', '1,000 tokens', 1000, 'ai', 0.02, TRUE, 2),
      ('ai.request', 'AI requests', 'request', 1, 'ai', NULL, FALSE, 3),
      ('email.sent', 'Emails', 'email', 1, 'messaging', 0.08, FALSE, 4),
      ('export.generated', 'Reports exported', 'export', 1, 'platform', NULL, FALSE, 5),
      ('storage.upload', 'Files uploaded', 'MB', 1, 'storage', NULL, FALSE, 6)
    ON CONFLICT (key) DO NOTHING;

    CREATE TABLE IF NOT EXISTS usage_daily (
      school_id INTEGER NOT NULL,
      day DATE NOT NULL,
      meter_key VARCHAR(50) NOT NULL REFERENCES usage_meters(key),
      quantity NUMERIC(16,4) NOT NULL DEFAULT 0,
      PRIMARY KEY (school_id, day, meter_key)
    );
    CREATE INDEX IF NOT EXISTS idx_usage_daily_day ON usage_daily(day);

    CREATE TABLE IF NOT EXISTS usage_prices (
      meter_key VARCHAR(50) NOT NULL REFERENCES usage_meters(key),
      tier VARCHAR(20) NOT NULL,
      effective_month DATE NOT NULL CHECK (EXTRACT(DAY FROM effective_month) = 1),
      in_plan BOOLEAN NOT NULL DEFAULT TRUE,
      included_per_month NUMERIC NOT NULL DEFAULT 0 CHECK (included_per_month >= 0),
      unit_price NUMERIC(12,4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
      monthly_cap NUMERIC CHECK (monthly_cap IS NULL OR monthly_cap >= 0),
      at_cap VARCHAR(10) NOT NULL DEFAULT 'block' CHECK (at_cap IN ('block', 'allow', 'notify')),
      updated_by VARCHAR(255),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (meter_key, tier, effective_month)
    );
    INSERT INTO usage_prices (meter_key, tier, effective_month, in_plan, included_per_month, unit_price, monthly_cap, at_cap) VALUES
      ('whatsapp.message', 'basic',    '2026-01-01', FALSE, 0, 0, NULL, 'block'),
      ('whatsapp.message', 'standard', '2026-01-01', TRUE, 1000, 0.20, 2000, 'block'),
      ('whatsapp.message', 'premium',  '2026-01-01', TRUE, 5000, 0.20, 10000, 'block'),
      ('ai.tokens', 'basic',    '2026-01-01', FALSE, 0, 0, NULL, 'block'),
      ('ai.tokens', 'standard', '2026-01-01', TRUE, 1000000, 0.05, 5000000, 'block'),
      ('ai.tokens', 'premium',  '2026-01-01', TRUE, 5000000, 0.04, 25000000, 'block')
    ON CONFLICT DO NOTHING;

    CREATE TABLE IF NOT EXISTS school_usage_overrides (
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      meter_key VARCHAR(50) NOT NULL REFERENCES usage_meters(key),
      included_per_month NUMERIC CHECK (included_per_month IS NULL OR included_per_month >= 0),
      unit_price NUMERIC(12,4) CHECK (unit_price IS NULL OR unit_price >= 0),
      monthly_cap NUMERIC CHECK (monthly_cap IS NULL OR monthly_cap >= 0),
      at_cap VARCHAR(10) CHECK (at_cap IS NULL OR at_cap IN ('block', 'allow', 'notify')),
      note TEXT NOT NULL,
      updated_by VARCHAR(255),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (school_id, meter_key)
    );

    CREATE TABLE IF NOT EXISTS usage_alerts_sent (
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      meter_key VARCHAR(50) NOT NULL,
      month DATE NOT NULL,
      threshold SMALLINT NOT NULL,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (school_id, meter_key, month, threshold)
    );

    ALTER TABLE usage_ledger ALTER COLUMN school_id DROP NOT NULL;
    ALTER TABLE usage_ledger ALTER COLUMN billing_cycle_id DROP NOT NULL;
    ALTER TABLE usage_ledger ALTER COLUMN quantity TYPE NUMERIC(16,4);
    ALTER TABLE usage_ledger ADD COLUMN IF NOT EXISTS occurred_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE usage_ledger ADD COLUMN IF NOT EXISTS source VARCHAR(60);
    ALTER TABLE usage_ledger ADD COLUMN IF NOT EXISTS actor_role VARCHAR(20);
    ALTER TABLE usage_ledger ADD COLUMN IF NOT EXISTS actor_id INTEGER;
    ALTER TABLE usage_ledger ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
    ALTER TABLE usage_ledger ADD COLUMN IF NOT EXISTS meta JSONB DEFAULT '{}';
    CREATE UNIQUE INDEX IF NOT EXISTS uq_usage_ledger_idem ON usage_ledger(idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_usage_ledger_school_occurred ON usage_ledger(school_id, occurred_at);
    CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_provider_id ON whatsapp_messages(provider_message_id) WHERE provider_message_id IS NOT NULL;
  `)

  // Bills and plan prices (#358). Usage bills are keyed by school + month so the
  // automatic run on the 1st can be repeated safely; plan bills point at a plan term.
  await pool.query(`
    ALTER TABLE plan_pricing ADD COLUMN IF NOT EXISTS yearly_price NUMERIC(10,2);
    ALTER TABLE plan_pricing ADD COLUMN IF NOT EXISTS description TEXT;
    ALTER TABLE plan_pricing ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE plan_pricing ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE plan_pricing ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
    UPDATE plan_pricing SET yearly_price = monthly_price * 10, sort_order = CASE tier WHEN 'basic' THEN 1 WHEN 'standard' THEN 2 WHEN 'premium' THEN 3 ELSE 0 END
     WHERE yearly_price IS NULL;

    CREATE TABLE IF NOT EXISTS school_plan_terms (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      tier VARCHAR(20) NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL CHECK (end_date >= start_date),
      billing_period VARCHAR(10) NOT NULL CHECK (billing_period IN ('monthly', 'yearly')),
      list_price NUMERIC(10,2) NOT NULL CHECK (list_price >= 0),
      agreed_price NUMERIC(10,2) NOT NULL CHECK (agreed_price >= 0),
      discount_reason TEXT,
      created_by VARCHAR(255),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_school_plan_terms_school ON school_plan_terms(school_id, start_date DESC);

    ALTER TABLE saas_invoices ALTER COLUMN billing_cycle_id DROP NOT NULL;
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'usage';
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS bill_month DATE;
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS plan_term_id INTEGER REFERENCES school_plan_terms(id) ON DELETE SET NULL;
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12,2) NOT NULL DEFAULT 0;
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS last_reminder_at TIMESTAMPTZ;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_invoices_usage_month ON saas_invoices(school_id, bill_month) WHERE kind = 'usage';
    CREATE INDEX IF NOT EXISTS idx_saas_invoices_month ON saas_invoices(bill_month);

    ALTER TABLE saas_invoice_items ADD COLUMN IF NOT EXISTS meter_key VARCHAR(50);
    ALTER TABLE saas_invoice_items ADD COLUMN IF NOT EXISTS used NUMERIC(16,4);
    ALTER TABLE saas_invoice_items ADD COLUMN IF NOT EXISTS included NUMERIC(16,4);
    ALTER TABLE saas_invoice_items ADD COLUMN IF NOT EXISTS created_by VARCHAR(255);
    CREATE INDEX IF NOT EXISTS idx_saas_invoice_items_invoice ON saas_invoice_items(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_saas_payments_invoice ON saas_payments(invoice_id);

    -- Corrections never edit a closed bill: they wait here and land on the school's next usage bill.
    CREATE TABLE IF NOT EXISTS billing_adjustments (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      source_invoice_id INTEGER REFERENCES saas_invoices(id) ON DELETE SET NULL,
      amount NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
      description TEXT NOT NULL,
      created_by VARCHAR(255),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      applied_invoice_id INTEGER REFERENCES saas_invoices(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_billing_adjustments_pending ON billing_adjustments(school_id) WHERE applied_invoice_id IS NULL;

    INSERT INTO usage_meters (key, name, unit_label, unit_size, category, is_billable, sort_order)
    VALUES ('api.request', 'Platform activity', '1,000 requests', 1000, 'platform', FALSE, 7)
    ON CONFLICT (key) DO NOTHING;

    CREATE TABLE IF NOT EXISTS billing_runs (
      id SERIAL PRIMARY KEY,
      bill_month DATE NOT NULL,
      ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created INTEGER NOT NULL DEFAULT 0,
      failed JSONB NOT NULL DEFAULT '[]'
    );
  `)

  // ── Student AI tutor: textbook/handbook chunks for RAG (#407) ──────────────
  // indexed_at/chunk_count/index_error are written by scripts/index-materials.ts.
  await pool.query(`
    ALTER TABLE master_subject_materials ADD COLUMN IF NOT EXISTS indexed_at TIMESTAMPTZ;
    ALTER TABLE master_subject_materials ADD COLUMN IF NOT EXISTS chunk_count INTEGER;
    ALTER TABLE master_subject_materials ADD COLUMN IF NOT EXISTS index_error TEXT;
  `)
  // pgvector may be unavailable (e.g. a plain local Postgres). The tutor is optional,
  // so a missing extension must not abort initDB for the whole app.
  try {
    await pool.query(`
      CREATE EXTENSION IF NOT EXISTS vector;
      CREATE TABLE IF NOT EXISTS material_chunks (
        id BIGSERIAL PRIMARY KEY,
        material_id INTEGER NOT NULL REFERENCES master_subject_materials(id) ON DELETE CASCADE,
        board VARCHAR(20) NOT NULL,
        grade VARCHAR(10) NOT NULL,
        subject VARCHAR(100) NOT NULL,
        page INTEGER NOT NULL,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        embedding vector(1024) NOT NULL,
        tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
        UNIQUE (material_id, chunk_index)
      );
      CREATE INDEX IF NOT EXISTS idx_material_chunks_scope ON material_chunks(board, grade, subject);
      CREATE INDEX IF NOT EXISTS idx_material_chunks_tsv ON material_chunks USING GIN (tsv);
      CREATE INDEX IF NOT EXISTS idx_material_chunks_embedding ON material_chunks USING hnsw (embedding vector_cosine_ops);
    `)
  } catch (err) {
    console.warn('[db] pgvector unavailable — material_chunks not created; AI tutor retrieval disabled:', err)
  }
  // Chunks indexed without an embedding provider keep embedding NULL (keyword search only).
  try {
    await pool.query(`ALTER TABLE material_chunks ALTER COLUMN embedding DROP NOT NULL`)
  } catch (err) {
    console.warn('[db] material_chunks.embedding DROP NOT NULL skipped:', err)
  }
  // Student AI tutor metering (#441). Questions carry the limit (what schools think in); tokens carry
  // our cost — ₹0.013 per 1,000 tokens is Claude Haiku at $0.10 in / $0.50 out per million, ~3,000 in
  // + 400 out per question, ₹88/$ (see DOCS/ai-tutor-cost-deck.html); editable in Plans & Pricing.
  // Defaults: 10,000 questions a month per school, no extra charge.
  await pool.query(`
    INSERT INTO usage_meters (key, name, unit_label, unit_size, category, our_cost_per_unit, is_billable, sort_order) VALUES
      ('tutor.question', 'AI tutor questions', 'question', 1, 'ai', NULL, TRUE, 8),
      ('tutor.tokens', 'AI tutor tokens', '1,000 tokens', 1000, 'ai', 0.013, FALSE, 9)
    ON CONFLICT (key) DO NOTHING;
    INSERT INTO usage_prices (meter_key, tier, effective_month, in_plan, included_per_month, unit_price, monthly_cap, at_cap) VALUES
      ('tutor.question', 'basic',    '2026-01-01', TRUE, 10000, 0, 10000, 'block'),
      ('tutor.question', 'standard', '2026-01-01', TRUE, 10000, 0, 10000, 'block'),
      ('tutor.question', 'premium',  '2026-01-01', TRUE, 10000, 0, 10000, 'block')
    ON CONFLICT DO NOTHING;
  `)

  // What we know about a school (DOCS/SCHOOL-ONBOARDING.md): legal entity and GST details for the invoice
  // (state → CGST+SGST or IGST), profile, size, commercial and needs; extra contacts (the accountant also gets
  // the bills); and each bill's "bill to", fixed when the bill is made so later edits never change it.
  await pool.query(`
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS legal_name VARCHAR(255);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS entity_type VARCHAR(20);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS state_code VARCHAR(2);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS pin VARCHAR(6);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS gstin VARCHAR(15);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS pan VARCHAR(10);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS website VARCHAR(255);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS medium VARCHAR(40);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS classes_from VARCHAR(20);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS classes_to VARCHAR(20);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS academic_start_month SMALLINT;
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS udise_code VARCHAR(20);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS affiliation_no VARCHAR(40);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS approx_students INTEGER;
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS approx_staff INTEGER;
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS sales_owner_id INTEGER;
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS referral_source VARCHAR(120);
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS go_live_date DATE;
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS onboarding_notes TEXT;
    ALTER TABLE schools ADD COLUMN IF NOT EXISTS needs JSONB NOT NULL DEFAULT '{}';
    CREATE TABLE IF NOT EXISTS school_contacts (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      role VARCHAR(20) NOT NULL CHECK (role IN ('principal', 'correspondent', 'accountant')),
      name VARCHAR(120) NOT NULL,
      mobile VARCHAR(10),
      email VARCHAR(255),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (school_id, role)
    );
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS bill_to_name VARCHAR(255);
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS bill_to_address TEXT;
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS bill_to_state_code VARCHAR(2);
    ALTER TABLE saas_invoices ADD COLUMN IF NOT EXISTS bill_to_gstin VARCHAR(15);
  `)

  // Daily Quiz question bank (#432). Questions belong to a syllabus topic: a master topic (shared by every
  // school on that board) or, later, a school's own custom topic. Prepared once per subject from Platform
  // Admin (Claude writes, Groq answers blind, only agreeing questions are kept), then published per subject.
  // A subject's questions reach students only after quiz_bank_subjects.status = 'published'.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS quiz_questions (
      id SERIAL PRIMARY KEY,
      master_subject_id INTEGER REFERENCES master_subjects(id) ON DELETE CASCADE,
      master_topic_id INTEGER REFERENCES master_topics(id) ON DELETE CASCADE,
      school_topic_id INTEGER REFERENCES school_topics(id) ON DELETE CASCADE,
      language VARCHAR(20) NOT NULL DEFAULT 'english',
      stem TEXT NOT NULL,
      options JSONB NOT NULL,
      correct_index SMALLINT NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
      explanation TEXT,
      difficulty VARCHAR(10) NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
      source VARCHAR(10) NOT NULL CHECK (source IN ('ai', 'import', 'admin')),
      status VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired', 'pulled')),
      fingerprint VARCHAR(64) NOT NULL,
      served_count INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      report_count INTEGER NOT NULL DEFAULT 0,
      updated_by INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (master_topic_id IS NOT NULL OR school_topic_id IS NOT NULL)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_quiz_questions_master_fp ON quiz_questions(master_topic_id, fingerprint) WHERE master_topic_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_quiz_questions_school_fp ON quiz_questions(school_topic_id, fingerprint) WHERE school_topic_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_quiz_questions_subject ON quiz_questions(master_subject_id, status);

    CREATE TABLE IF NOT EXISTS quiz_question_reports (
      id SERIAL PRIMARY KEY,
      question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      reason VARCHAR(20) NOT NULL CHECK (reason IN ('wrong_answer', 'unclear', 'typo', 'other')),
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ,
      UNIQUE (question_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS quiz_bank_subjects (
      master_subject_id INTEGER PRIMARY KEY REFERENCES master_subjects(id) ON DELETE CASCADE,
      -- Preparation progress only. Being live is published_at, kept separate so topping up a published
      -- subject never takes it offline for the daily quiz.
      status VARCHAR(12) NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'generating', 'checking', 'ready')),
      use_textbook BOOLEAN NOT NULL DEFAULT FALSE,
      material_id INTEGER REFERENCES master_subject_materials(id) ON DELETE SET NULL,
      anthropic_file_id VARCHAR(120),
      anthropic_file_expires_at TIMESTAMPTZ,
      textbook_tokens INTEGER,
      batch_id VARCHAR(120),
      batch_submitted_at TIMESTAMPTZ,
      last_error TEXT,
      started_by INTEGER,
      published_by INTEGER,
      published_at TIMESTAMPTZ,
      -- Set while one caller (an open admin screen or the daily cron) collects this subject's batch,
      -- so two callers never collect it twice. A stale claim (>10 min) is taken over.
      claimed_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS quiz_bank_chapters (
      master_chapter_id INTEGER PRIMARY KEY REFERENCES master_chapters(id) ON DELETE CASCADE,
      master_subject_id INTEGER NOT NULL REFERENCES master_subjects(id) ON DELETE CASCADE,
      status VARCHAR(10) NOT NULL CHECK (status IN ('queued', 'generated', 'done', 'failed')),
      raw_output JSONB,
      attempts INTEGER NOT NULL DEFAULT 0,
      generated_count INTEGER NOT NULL DEFAULT 0,
      kept_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      claimed_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_quiz_bank_chapters_subject ON quiz_bank_chapters(master_subject_id, status);
    -- Tokens Claude used for the chapter (#463), so the real cost can be shown.
    ALTER TABLE quiz_bank_chapters ADD COLUMN IF NOT EXISTS input_tokens INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE quiz_bank_chapters ADD COLUMN IF NOT EXISTS output_tokens INTEGER NOT NULL DEFAULT 0;
    -- OmniRoute writing (#478): the topics of the chapter still to write, and the questions already written.
    ALTER TABLE quiz_bank_chapters ADD COLUMN IF NOT EXISTS omni JSONB;
  `)

  // Daily Quiz (#433). One quiz per class per working day: one question per class subject whose bank is
  // published (lib/quizBank.ts), from topics the class covered recently. Each student draws their own
  // questions. Answers stay hidden until the class quiz closes; a missed quiz can be taken late for 7 days.
  await pool.query(`
    -- Platform Admin only. school_id NULL = the global row; a school row overrides only the fields it sets.
    CREATE TABLE IF NOT EXISTS quiz_settings (
      id SERIAL PRIMARY KEY,
      school_id INTEGER UNIQUE REFERENCES schools(id) ON DELETE CASCADE,
      season_start CHAR(5),
      season_end CHAR(5),
      open_time CHAR(5),
      close_time CHAR(5),
      grades INTEGER[],
      updated_by INTEGER,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_quiz_settings_global ON quiz_settings ((school_id IS NULL)) WHERE school_id IS NULL;
    INSERT INTO quiz_settings (school_id, season_start, season_end, open_time, close_time, grades)
    SELECT NULL, '07-01', '03-15', '15:30', '21:00', ARRAY[3,4,5,6,7,8,9,10]
    WHERE NOT EXISTS (SELECT 1 FROM quiz_settings WHERE school_id IS NULL);

    -- opens_at / closes_at are frozen when the quiz is created, so a later settings change never moves a past quiz.
    CREATE TABLE IF NOT EXISTS daily_quizzes (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      quiz_date DATE NOT NULL,
      opens_at TIMESTAMPTZ NOT NULL,
      closes_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (class_id, quiz_date)
    );
    CREATE INDEX IF NOT EXISTS idx_daily_quizzes_school_date ON daily_quizzes(school_id, quiz_date);

    -- One item per class subject. topic_ids are the class's own school_topics rows (master-backed or the
    -- school's custom ones): 'covered' = the one newly completed topic of the day, 'revision' = earlier ones.
    CREATE TABLE IF NOT EXISTS daily_quiz_items (
      id SERIAL PRIMARY KEY,
      quiz_id INTEGER NOT NULL REFERENCES daily_quizzes(id) ON DELETE CASCADE,
      position SMALLINT NOT NULL,
      school_subject_id INTEGER NOT NULL REFERENCES school_subjects(id) ON DELETE CASCADE,
      subject_name VARCHAR(100) NOT NULL,
      source VARCHAR(10) NOT NULL CHECK (source IN ('covered', 'revision')),
      topic_ids INTEGER[] NOT NULL,
      UNIQUE (quiz_id, school_subject_id)
    );

    CREATE TABLE IF NOT EXISTS daily_quiz_attempts (
      id SERIAL PRIMARY KEY,
      quiz_id INTEGER NOT NULL REFERENCES daily_quizzes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      is_late BOOLEAN NOT NULL DEFAULT FALSE,
      status VARCHAR(12) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMPTZ,
      correct_count INTEGER,
      total_count INTEGER,
      UNIQUE (quiz_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS idx_daily_quiz_attempts_student ON daily_quiz_attempts(student_id, quiz_id);

    -- One row per drawn question. chosen_index can change until submit; is_correct is set on submit.
    CREATE TABLE IF NOT EXISTS daily_quiz_answers (
      id SERIAL PRIMARY KEY,
      attempt_id INTEGER NOT NULL REFERENCES daily_quiz_attempts(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES daily_quiz_items(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
      -- The class's topic the question was drawn for (mastery, revision order, doubts).
      school_topic_id INTEGER REFERENCES school_topics(id) ON DELETE SET NULL,
      position SMALLINT NOT NULL,
      chosen_index SMALLINT CHECK (chosen_index BETWEEN 0 AND 3),
      is_correct BOOLEAN,
      answered_at TIMESTAMPTZ,
      UNIQUE (attempt_id, item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_daily_quiz_answers_question ON daily_quiz_answers(question_id);

    CREATE TABLE IF NOT EXISTS student_topic_mastery (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_topic_id INTEGER NOT NULL REFERENCES school_topics(id) ON DELETE CASCADE,
      attempted INTEGER NOT NULL DEFAULT 0,
      correct INTEGER NOT NULL DEFAULT 0,
      last_wrong_at TIMESTAMPTZ,
      last_seen_at TIMESTAMPTZ,
      PRIMARY KEY (student_id, school_topic_id)
    );

    -- Claimed before sending, so each notice (ready / reminder / results) goes once per quiz however often the cron runs.
    CREATE TABLE IF NOT EXISTS daily_quiz_notices (
      quiz_id INTEGER NOT NULL REFERENCES daily_quizzes(id) ON DELETE CASCADE,
      kind VARCHAR(10) NOT NULL CHECK (kind IN ('ready', 'reminder', 'results')),
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (quiz_id, kind)
    );
  `)

  // Daily Quiz rewards (#434). student_points is the points ledger (balance = sum; a future marketplace spends
  // with negative rows). Learning awards are unique per (student, action, reference) so a retry or a second
  // cron run never pays twice; older rows (no reference type in this list) are untouched by the index.
  // lib/quizRewards.ts LEARNING_REFS must match the WHERE clause exactly.
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_student_points_learning
      ON student_points (student_id, action_type, reference_type, reference_id)
      WHERE reference_type IN ('daily_quiz_attempt', 'daily_quiz_week', 'student_doubt');
    CREATE INDEX IF NOT EXISTS idx_student_points_earned ON student_points (student_id, earned_at);

    -- Accuracy points are paid once the answers are out; this marks an attempt as paid.
    ALTER TABLE daily_quiz_attempts ADD COLUMN IF NOT EXISTS points_settled_at TIMESTAMPTZ;

    -- The parents' weekly "learning week" report, claimed per student per week so it goes once.
    CREATE TABLE IF NOT EXISTS quiz_weekly_reports (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      week_start DATE NOT NULL,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (student_id, week_start)
    );
  `)

  // Student Doubts (#435). After a quiz's answers are out: read the explanation → Ask WLYL AI → Ask Teacher.
  // A doubt goes to the subject teacher (else the class teacher). It is clarified only when the student answers
  // a fresh question on the same topic correctly and confirms; then the student earns points and the teacher
  // who explained earns WLYL Stars (teacher_star_points, a ledger like student_points).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_doubts (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      attempt_id INTEGER REFERENCES daily_quiz_attempts(id) ON DELETE SET NULL,
      question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
      school_topic_id INTEGER REFERENCES school_topics(id) ON DELETE SET NULL,
      subject_name VARCHAR(100) NOT NULL,
      chosen_index SMALLINT,
      note TEXT,
      ai_tried BOOLEAN NOT NULL DEFAULT FALSE,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'explained', 'clarified')),
      reply TEXT,
      replied_by INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      explained_at TIMESTAMPTZ,
      explained_in_class BOOLEAN NOT NULL DEFAULT FALSE,
      proof_question_id INTEGER REFERENCES quiz_questions(id) ON DELETE SET NULL,
      proof_chosen_index SMALLINT,
      proof_correct BOOLEAN,
      proof_at TIMESTAMPTZ,
      clarified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (student_id, question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_student_doubts_teacher ON student_doubts(teacher_id, status);
    CREATE INDEX IF NOT EXISTS idx_student_doubts_class ON student_doubts(class_id, question_id, status);
    CREATE INDEX IF NOT EXISTS idx_student_doubts_school ON student_doubts(school_id, status, created_at);

    -- Every step, for the student, parent, teacher and school timelines.
    CREATE TABLE IF NOT EXISTS student_doubt_events (
      id SERIAL PRIMARY KEY,
      doubt_id INTEGER NOT NULL REFERENCES student_doubts(id) ON DELETE CASCADE,
      actor_type VARCHAR(10) NOT NULL CHECK (actor_type IN ('student', 'teacher', 'system')),
      actor_id INTEGER,
      event VARCHAR(20) NOT NULL,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_student_doubt_events_doubt ON student_doubt_events(doubt_id, created_at);

    -- "Ask WLYL AI" answers: shown again on reload, and counted for the per-student daily limit.
    CREATE TABLE IF NOT EXISTS doubt_ai_help (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
      attempt_id INTEGER REFERENCES daily_quiz_attempts(id) ON DELETE SET NULL,
      message TEXT,
      reply TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_doubt_ai_help_student ON doubt_ai_help(student_id, created_at);

    -- A teacher's one-tap "Covered in class" on a most-missed question.
    CREATE TABLE IF NOT EXISTS quiz_misconceptions_covered (
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      covered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (class_id, question_id)
    );

    -- WLYL Stars for teachers: one row per award (balance = sum), unique per (teacher, action, reference).
    CREATE TABLE IF NOT EXISTS teacher_star_points (
      id SERIAL PRIMARY KEY,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      action VARCHAR(40) NOT NULL,
      stars INTEGER NOT NULL,
      reference_type VARCHAR(30) NOT NULL,
      reference_id INTEGER NOT NULL,
      earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (teacher_id, action, reference_type, reference_id)
    );
    CREATE INDEX IF NOT EXISTS idx_teacher_star_points_school ON teacher_star_points(school_id, earned_at);
  `)

  // Questions made at syllabus import (#444). Importing or adding Master Syllabus topics prepares that subject's
  // bank automatically (8 per topic) and publishes it once the checks pass; a school's own custom topics get
  // their own questions through quiz_bank_school_chapters. The quiz language is a setting on the subject.
  await pool.query(`
    ALTER TABLE master_subjects ADD COLUMN IF NOT EXISTS quiz_language VARCHAR(10) CHECK (quiz_language IN ('english', 'telugu', 'hindi'));
    ALTER TABLE school_subjects ADD COLUMN IF NOT EXISTS quiz_language VARCHAR(10) CHECK (quiz_language IN ('english', 'telugu', 'hindi'));

    -- auto_prepare: preparation was started by an import (not a person), so the jobs retry it themselves.
    -- rerun_requested: topics were added while a preparation was running; prepare again when it finishes.
    -- unpublished_at: an admin took the subject offline; automatic publishing then leaves it offline.
    ALTER TABLE quiz_bank_subjects ADD COLUMN IF NOT EXISTS auto_prepare BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE quiz_bank_subjects ADD COLUMN IF NOT EXISTS rerun_requested BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE quiz_bank_subjects ADD COLUMN IF NOT EXISTS auto_tries INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE quiz_bank_subjects ADD COLUMN IF NOT EXISTS unpublished_at TIMESTAMPTZ;

    -- A school's own (custom) chapter whose topics need questions: one Claude batch request per chapter,
    -- then the same Groq check. Questions are stored with school_topic_id and used only by that school.
    CREATE TABLE IF NOT EXISTS quiz_bank_school_chapters (
      school_chapter_id INTEGER PRIMARY KEY REFERENCES school_chapters(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      status VARCHAR(10) NOT NULL CHECK (status IN ('queued', 'generated', 'done', 'failed')),
      batch_id VARCHAR(120),
      raw_output JSONB,
      attempts INTEGER NOT NULL DEFAULT 0,
      generated_count INTEGER NOT NULL DEFAULT 0,
      kept_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      claimed_at TIMESTAMPTZ,
      submitted_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_quiz_bank_school_chapters_status ON quiz_bank_school_chapters(status, batch_id);
    ALTER TABLE quiz_bank_school_chapters ADD COLUMN IF NOT EXISTS input_tokens INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE quiz_bank_school_chapters ADD COLUMN IF NOT EXISTS output_tokens INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE quiz_bank_school_chapters ADD COLUMN IF NOT EXISTS omni JSONB;
  `)

  // Daily Newspaper (tables, ledger index, feature seeded OFF).
  await ensureNewspaperSchema(pool)

  // Student Search (#538): consent and history tables, feature seeded OFF.
  await ensureStudentSearchSchema(pool)

  // Teacher Chat (#558): chat tables, feature seeded OFF.
  await ensureTeacherChatSchema(pool)

  // Student Games (#582): one row per finished game, feature seeded OFF at every tier.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_game_results (
      id BIGSERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      game_key TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('classic', 'daily')),
      score INTEGER NOT NULL CHECK (score >= 0),
      level INTEGER,
      duration_ms INTEGER,
      meta JSONB,
      played_on DATE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_student_game_results_student ON student_game_results (student_id, game_key);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_student_game_results_daily
      ON student_game_results (student_id, game_key, played_on) WHERE mode = 'daily';

    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('student-games', 'basic', false), ('student-games', 'standard', false), ('student-games', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)

  // Help Centre (#590): guides and the search log, with the first guides seeded.
  await ensureHelpSchema(pool)

  // Support tickets and reported help answers (#590).
  await ensureSupportSchema(pool)

  // WLYL staff roles, ticket teams, owners and escalation (#594).
  await ensureStaffSchema(pool)

  // School audit trail: who changed students, marks, attendance and staff logins (#624).
  await ensureSchoolSchema(pool)

  // Daily quiz levels (#633): each student's question level per subject (1 Easy, 2 Standard, 3 Challenge).
  // No row means Standard. changed_at is the last time the level moved; the next move needs 6 answers after it.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_subject_levels (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_subject_id INTEGER NOT NULL REFERENCES school_subjects(id) ON DELETE CASCADE,
      level SMALLINT NOT NULL DEFAULT 2 CHECK (level BETWEEN 1 AND 3),
      changed_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (student_id, school_subject_id)
    );
    -- The level the question was drawn for, kept for checking how well levels work.
    ALTER TABLE daily_quiz_answers ADD COLUMN IF NOT EXISTS level SMALLINT;
  `)

  // Sales section: quotes, quote settings and the sales kit (#597).
  await ensureSalesSchema(pool)

  // Weekly Test: one 30-question test per class per week, feature seeded OFF.
  await ensureWeeklyTestSchema(pool)

  // Screen Time and eye protection (#647): a parent's settings and each child's daily total, feature seeded OFF.
  await ensureScreenTimeSchema(pool)
  // Rewards Marketplace (#486): school store on reward points, catalog, delivery runs, feature seeded OFF.
  await ensureMarketplaceSchema(pool)

  // Class timetable (#175): its tables already exist; the feature is seeded OFF at every tier.
  await pool.query(`
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('class-timetable', 'basic', false), ('class-timetable', 'standard', false), ('class-timetable', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)

  // Customized quizzes a student makes from the question bank. Part of daily-quiz, no feature key of its own.
  await ensureCustomQuizSchema(pool)

  // Daily mood check-in (#656): answers, same-day alerts and the school's named responder, feature seeded OFF.
  await ensureMoodSchema(pool)
  await ensureCareersSchema(pool)
  await ensureBusSchema(pool)
  // Stress helper (#665): a child's daily stress check, tool counts and the weekly parent alert, feature seeded OFF.
  await ensureStressSchema(pool)
  await ensureExpertsSchema(pool)
  // Cashfree pay links on WLYL's bills to schools (#650).
  await ensureBillPayLinkSchema(pool)
  // Cashfree pay links on school fees, paid into each school's own account (#652).
  await ensureFeePayLinkSchema(pool)
  // A sales quote's first payment, paid online when the school accepts it (#657). After the sales and bill tables.
  await ensureQuotePayLinkSchema(pool)
  // WhatsApp credits (#696): schools buy credits and send approved templates. After whatsapp_messages and plan_features.
  await ensureWhatsappCreditSchema(pool)
  // v110: AI tutor add-on parents buy for one child (#697).
  await ensureAiAddonSchema(pool)
}
