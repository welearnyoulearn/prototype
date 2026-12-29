// Schema for experts (#666): psychologist sessions and paid tuitions. Called from the bottom of
// runIncrementalMigrations() in lib/db.ts. Every statement is idempotent.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>

export async function ensureExpertsSchema(db: Db): Promise<void> {
  await db.query(`
    -- Psychologists and tutors that WLYL has checked. Not tied to a school: they serve families of any school.
    CREATE TABLE IF NOT EXISTS experts (
      id SERIAL PRIMARY KEY,
      kind VARCHAR(20) NOT NULL CHECK (kind IN ('psychologist', 'tutor', 'career_counsellor')),
      name VARCHAR(120) NOT NULL,
      email VARCHAR(255) NOT NULL,
      phone VARCHAR(20),
      password_hash TEXT,
      invite_token_hash VARCHAR(64),
      invite_expires_at TIMESTAMPTZ,
      bio TEXT,
      qualification TEXT,
      languages VARCHAR(30)[] NOT NULL DEFAULT '{}',
      subjects VARCHAR(40)[] NOT NULL DEFAULT '{}',
      rci_number VARCHAR(40),
      rci_verified BOOLEAN NOT NULL DEFAULT FALSE,
      police_verified BOOLEAN NOT NULL DEFAULT FALSE,
      -- The school a tutor teaches at, if any: they can never tutor that school's students (RTE s28 spirit).
      teaches_at_school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      rules_accepted_at TIMESTAMPTZ,
      session_fee_paise INTEGER CHECK (session_fee_paise IS NULL OR session_fee_paise > 0),
      session_minutes SMALLINT NOT NULL DEFAULT 45 CHECK (session_minutes IN (30, 45, 60)),
      default_meeting_link VARCHAR(300),
      cashfree_vendor_id VARCHAR(50),
      commission_pct NUMERIC(5,2) NOT NULL DEFAULT 20 CHECK (commission_pct BETWEEN 0 AND 50),
      status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'suspended')),
      approved_at TIMESTAMPTZ,
      approved_by INTEGER,
      admin_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_experts_email ON experts (LOWER(email));

    -- Expert portal sign-ins. Only a hash of the cookie token is kept.
    CREATE TABLE IF NOT EXISTS expert_login_sessions (
      token_hash VARCHAR(64) PRIMARY KEY,
      expert_id INTEGER NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_expert_login_sessions_expert ON expert_login_sessions (expert_id);

    -- An expert's free times for one-to-one sessions: psychologists, tutors' one-hour doubt sessions (#671) and career counsellors.
    CREATE TABLE IF NOT EXISTS expert_slots (
      id SERIAL PRIMARY KEY,
      expert_id INTEGER NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
      starts_at TIMESTAMPTZ NOT NULL,
      minutes SMALLINT NOT NULL CHECK (minutes IN (30, 45, 60)),
      removed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_expert_slots_time ON expert_slots (expert_id, starts_at) WHERE removed_at IS NULL;

    -- A parent's booking of a slot for one child. A slot holds at most one live booking (the partial unique index).
    CREATE TABLE IF NOT EXISTS expert_bookings (
      id SERIAL PRIMARY KEY,
      slot_id INTEGER NOT NULL REFERENCES expert_slots(id),
      expert_id INTEGER NOT NULL REFERENCES experts(id),
      parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      status VARCHAR(20) NOT NULL CHECK (status IN ('pending_payment', 'confirmed', 'completed', 'cancelled', 'refund_due', 'refunded')),
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      note_for_expert TEXT,
      consent_at TIMESTAMPTZ NOT NULL,
      meeting_link VARCHAR(300),
      hold_until TIMESTAMPTZ,
      cancelled_by VARCHAR(10),
      cancel_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_expert_bookings_live_slot ON expert_bookings (slot_id)
      WHERE status IN ('pending_payment', 'confirmed', 'completed');
    CREATE INDEX IF NOT EXISTS idx_expert_bookings_parent ON expert_bookings (parent_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_expert_bookings_expert ON expert_bookings (expert_id, created_at DESC);

    -- A tutor's online batch: subject, classes, days and time, monthly fee, at most 25 seats.
    CREATE TABLE IF NOT EXISTS tuition_batches (
      id SERIAL PRIMARY KEY,
      expert_id INTEGER NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
      title VARCHAR(120) NOT NULL,
      subject VARCHAR(40) NOT NULL,
      grades VARCHAR(4)[] NOT NULL,
      days VARCHAR(3)[] NOT NULL,
      start_time TIME NOT NULL,
      minutes SMALLINT NOT NULL CHECK (minutes BETWEEN 30 AND 120),
      monthly_fee_paise INTEGER NOT NULL CHECK (monthly_fee_paise > 0),
      seats SMALLINT NOT NULL CHECK (seats BETWEEN 1 AND 25),
      join_link VARCHAR(300),
      description TEXT,
      status VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- A child in a batch. paid_through is the last month paid for, as YYYY-MM.
    CREATE TABLE IF NOT EXISTS tuition_enrolments (
      id SERIAL PRIMARY KEY,
      batch_id INTEGER NOT NULL REFERENCES tuition_batches(id) ON DELETE CASCADE,
      parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      status VARCHAR(20) NOT NULL CHECK (status IN ('pending_payment', 'active', 'stopped', 'cancelled', 'refund_due', 'refunded')),
      paid_through VARCHAR(7),
      consent_at TIMESTAMPTZ NOT NULL,
      hold_until TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tuition_enrolments_live ON tuition_enrolments (batch_id, student_id)
      WHERE status IN ('pending_payment', 'active');

    -- Every payment link WLYL made for a booking or a tuition month, and what happened to the money.
    CREATE TABLE IF NOT EXISTS expert_payments (
      id SERIAL PRIMARY KEY,
      purpose VARCHAR(10) NOT NULL CHECK (purpose IN ('session', 'tuition')),
      booking_id INTEGER REFERENCES expert_bookings(id),
      enrolment_id INTEGER REFERENCES tuition_enrolments(id),
      month VARCHAR(7),
      expert_id INTEGER NOT NULL REFERENCES experts(id),
      parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      commission_paise INTEGER NOT NULL CHECK (commission_paise >= 0),
      link_id VARCHAR(50) NOT NULL UNIQUE,
      link_url TEXT,
      status VARCHAR(10) NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'expired', 'cancelled')),
      cf_order_id VARCHAR(60),
      paid_at TIMESTAMPTZ,
      split_status VARCHAR(10) NOT NULL DEFAULT 'none' CHECK (split_status IN ('none', 'done', 'failed')),
      split_error TEXT,
      refund_status VARCHAR(10) NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'due', 'done')),
      refund_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK ((purpose = 'session' AND booking_id IS NOT NULL) OR (purpose = 'tuition' AND enrolment_id IS NOT NULL AND month IS NOT NULL))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_expert_payments_month ON expert_payments (enrolment_id, month) WHERE status = 'paid';
    CREATE INDEX IF NOT EXISTS idx_expert_payments_open ON expert_payments (status, created_at);

    -- #671: career counsellors; WLYL's checks before listing (only that each was done, never an ID number or a copy);
    -- and one-to-one daily tuition plans next to group batches.
    ALTER TABLE experts DROP CONSTRAINT IF EXISTS experts_kind_check;
    ALTER TABLE experts ADD CONSTRAINT experts_kind_check CHECK (kind IN ('psychologist', 'tutor', 'career_counsellor'));
    ALTER TABLE experts ADD COLUMN IF NOT EXISTS experience_years SMALLINT CHECK (experience_years IS NULL OR experience_years BETWEEN 0 AND 50);
    ALTER TABLE experts ADD COLUMN IF NOT EXISTS id_checked BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE experts ADD COLUMN IF NOT EXISTS qualification_checked BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE experts ADD COLUMN IF NOT EXISTS experience_checked BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE tuition_batches ADD COLUMN IF NOT EXISTS plan_type VARCHAR(10) NOT NULL DEFAULT 'group';
    ALTER TABLE tuition_batches DROP CONSTRAINT IF EXISTS tuition_batches_plan_check;
    ALTER TABLE tuition_batches ADD CONSTRAINT tuition_batches_plan_check
      CHECK (plan_type = 'group' OR (plan_type = 'personal' AND seats = 1 AND minutes IN (30, 45, 60)));
    CREATE INDEX IF NOT EXISTS idx_expert_bookings_school ON expert_bookings (school_id, status);

    -- OFF at every tier until a platform admin switches them on.
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('expert-sessions', 'basic', false), ('expert-sessions', 'standard', false), ('expert-sessions', 'premium', false),
           ('tuitions', 'basic', false), ('tuitions', 'standard', false), ('tuitions', 'premium', false)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
}
