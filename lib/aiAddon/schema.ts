// Tables for the AI add-on (#697). Called from the bottom of runIncrementalMigrations(), and once per server from
// lib/aiAddon/store.ts so a database a build behind still works. Idempotent: safe to run again and again.
import type { Pool } from 'pg'

export async function ensureAiAddonSchema(db: Pick<Pool, 'query'>): Promise<void> {
  // One row. Prices are settings, never code: the parent's price includes GST.
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_addon_settings (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      price_rupees NUMERIC(10,2) NOT NULL DEFAULT 99,
      gst_percent NUMERIC(5,2) NOT NULL DEFAULT 18,
      days INTEGER NOT NULL DEFAULT 365 CHECK (days > 0),
      question_cap INTEGER NOT NULL DEFAULT 60 CHECK (question_cap > 0),
      cap_period VARCHAR(10) NOT NULL DEFAULT 'month' CHECK (cap_period IN ('day', 'week', 'month')),
      sales_open BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by VARCHAR(255),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)
  await db.query(`INSERT INTO ai_addon_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`)

  // A school can be kept out of the add-on. Schools with no row are in.
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_addon_school_rules (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      allowed BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by VARCHAR(255),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)

  // One row per child who has (or had) the add-on.
  await db.query(`
    CREATE TABLE IF NOT EXISTS student_ai_addons (
      student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      valid_until TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)
  await db.query(`CREATE INDEX IF NOT EXISTS idx_student_ai_addons_school ON student_ai_addons (school_id, valid_until)`)

  // Each purchase and its Cashfree link, on WLYL's own account. Paid once: status moves to paid a single time.
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_addon_orders (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES parents(id) ON DELETE SET NULL,
      amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
      gst_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      days INTEGER NOT NULL CHECK (days > 0),
      status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
      link_id VARCHAR(50) UNIQUE,
      link_url TEXT,
      env VARCHAR(20),
      cf_order_id VARCHAR(100),
      expires_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)
  await db.query(`CREATE INDEX IF NOT EXISTS idx_ai_addon_orders_student ON ai_addon_orders (student_id, status)`)
  await db.query(`CREATE INDEX IF NOT EXISTS idx_ai_addon_orders_open ON ai_addon_orders (status, expires_at) WHERE status = 'pending'`)

  // The tutor records add-on questions on their own meters (usage_daily needs the meter to exist). Never billed to
  // the school, since the parent paid: they show WLYL what the add-on costs in AI.
  await db.query(`
    INSERT INTO usage_meters (key, name, unit_label, unit_size, category, our_cost_per_unit, is_billable, sort_order) VALUES
      ('addon.tutor.question', 'AI tutor questions (parent add-on)', 'question', 1, 'ai', NULL, FALSE, 10),
      ('addon.tutor.tokens', 'AI tutor tokens (parent add-on)', '1,000 tokens', 1000, 'ai', 0.013, FALSE, 11)
    ON CONFLICT (key) DO NOTHING`)

  // Questions asked in each period, for the add-on's cap.
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_addon_usage (
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      period_key VARCHAR(20) NOT NULL,
      questions INTEGER NOT NULL DEFAULT 0 CHECK (questions >= 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (student_id, period_key)
    )`)
}
