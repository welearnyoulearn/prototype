// Tables for WhatsApp credits (#696). Called from the bottom of runIncrementalMigrations(), and once per server from
// lib/whatsappCredits/store.ts so a database a build behind still works. Idempotent: safe to run again and again.
import type { Pool } from 'pg'

// Starter templates, kept as drafts until a WLYL admin sends them to Meta for approval. Never overwritten.
const STARTER_TEMPLATES: { name: string; label: string; kind: string; category: string; body: string; variables: { label: string; example: string; fill: string }[] }[] = [
  {
    name: 'wlyl_holiday_notice', label: 'Holiday notice', kind: 'holiday', category: 'UTILITY',
    body: 'Dear Parent,\n\n{{1}} will stay closed on *{{2}}* for {{3}}. Classes start again on *{{4}}*.\n\nThank you.',
    variables: [
      { label: 'School name', example: 'Green Valley School', fill: 'school_name' },
      { label: 'Closed on', example: '14 January', fill: 'typed' },
      { label: 'Reason', example: 'Sankranti', fill: 'typed' },
      { label: 'Classes start again on', example: '17 January', fill: 'typed' },
    ],
  },
  {
    name: 'wlyl_fee_reminder', label: 'Fee reminder', kind: 'fee', category: 'UTILITY',
    body: 'Dear {{1}},\n\nThis is a reminder from {{2}} that the {{3}} fee for {{4}} is due on *{{5}}*. Please pay on time to avoid a late fee.\n\nThank you.',
    variables: [
      { label: 'Parent name', example: 'Ravi Kumar', fill: 'parent_name' },
      { label: 'School name', example: 'Green Valley School', fill: 'school_name' },
      { label: 'Which fee', example: 'Term 2', fill: 'typed' },
      { label: 'Student name', example: 'Anika', fill: 'student_name' },
      { label: 'Due date', example: '31 January', fill: 'typed' },
    ],
  },
  {
    name: 'wlyl_exam_schedule', label: 'Exam dates', kind: 'exam', category: 'UTILITY',
    body: 'Dear Parent,\n\n{{1}} for {{2}} starts on *{{3}}*. The full timetable is in the WLYL parent app.\n\nRegards, {{4}}.',
    variables: [
      { label: 'Exam name', example: 'The half-yearly exam', fill: 'typed' },
      { label: 'Class', example: 'Class 7 A', fill: 'class_name' },
      { label: 'Starts on', example: '3 February', fill: 'typed' },
      { label: 'School name', example: 'Green Valley School', fill: 'school_name' },
    ],
  },
  {
    name: 'wlyl_ptm_invite', label: 'Parent-teacher meeting', kind: 'event', category: 'UTILITY',
    body: 'Dear {{1}},\n\nYou are invited to the parent-teacher meeting for {{2}} on *{{3}}* at {{4}}. Please come to {{5}} on time.\n\nThank you.',
    variables: [
      { label: 'Parent name', example: 'Ravi Kumar', fill: 'parent_name' },
      { label: 'Student name', example: 'Anika', fill: 'student_name' },
      { label: 'Date', example: 'Saturday, 8 February', fill: 'typed' },
      { label: 'Time', example: '10 AM', fill: 'typed' },
      { label: 'School name', example: 'Green Valley School', fill: 'school_name' },
    ],
  },
  {
    name: 'wlyl_general_notice', label: 'General notice', kind: 'notice', category: 'UTILITY',
    body: 'Dear Parent,\n\nA notice from {{1}}:\n\n{{2}}\n\nFor any questions, please contact the school office.',
    variables: [
      { label: 'School name', example: 'Green Valley School', fill: 'school_name' },
      { label: 'Notice', example: 'School buses will leave 30 minutes late tomorrow because of road work.', fill: 'typed' },
    ],
  },
  {
    name: 'wlyl_event_invite', label: 'Event invitation', kind: 'event', category: 'MARKETING',
    body: 'Hello from {{1}}!\n\nWe warmly invite you to *{{2}}* on {{3}}. {{4}}\n\nWe look forward to seeing you.',
    variables: [
      { label: 'School name', example: 'Green Valley School', fill: 'school_name' },
      { label: 'Event', example: 'Annual Day', fill: 'typed' },
      { label: 'Date and time', example: '22 February at 5 PM', fill: 'typed' },
      { label: 'Details', example: 'Children will perform songs and plays.', fill: 'typed' },
    ],
  },
]

export async function ensureWhatsappCreditSchema(db: Pool): Promise<void> {
  await db.query(`
    -- One row: WLYL's prices for WhatsApp credits. Changed from Platform Admin → WhatsApp.
    CREATE TABLE IF NOT EXISTS wa_credit_settings (
      id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      price_per_credit NUMERIC(10,4) NOT NULL DEFAULT 0.25 CHECK (price_per_credit >= 0),
      gst_percent NUMERIC(5,2) NOT NULL DEFAULT 18 CHECK (gst_percent >= 0 AND gst_percent <= 50),
      credits_utility INTEGER NOT NULL DEFAULT 1 CHECK (credits_utility > 0),
      credits_marketing INTEGER NOT NULL DEFAULT 6 CHECK (credits_marketing > 0),
      meta_cost_utility NUMERIC(10,4) NOT NULL DEFAULT 0.14 CHECK (meta_cost_utility >= 0),
      meta_cost_marketing NUMERIC(10,4) NOT NULL DEFAULT 0.88 CHECK (meta_cost_marketing >= 0),
      min_recharge_credits INTEGER NOT NULL DEFAULT 500 CHECK (min_recharge_credits > 0),
      max_recharge_credits INTEGER NOT NULL DEFAULT 200000 CHECK (max_recharge_credits > 0),
      low_balance_credits INTEGER NOT NULL DEFAULT 200 CHECK (low_balance_credits >= 0),
      packs JSONB NOT NULL DEFAULT '[{"credits":1000,"bonus":0},{"credits":5000,"bonus":250},{"credits":20000,"bonus":2000}]',
      sales_open BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO wa_credit_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

    -- Each school's credit balance. The ledger is the record; the balance is kept in step inside the same transaction.
    CREATE TABLE IF NOT EXISTS wa_wallets (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS wa_recharges (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      credits INTEGER NOT NULL CHECK (credits > 0),
      bonus_credits INTEGER NOT NULL DEFAULT 0 CHECK (bonus_credits >= 0),
      price_per_credit NUMERIC(10,4) NOT NULL,
      gst_percent NUMERIC(5,2) NOT NULL,
      amount NUMERIC(12,2) NOT NULL,
      gst_amount NUMERIC(12,2) NOT NULL,
      total_amount NUMERIC(12,2) NOT NULL,
      -- online: a Cashfree link; manual: WLYL recorded a payment made another way.
      mode VARCHAR(10) NOT NULL DEFAULT 'online' CHECK (mode IN ('online', 'manual')),
      status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
      payment_ref TEXT,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_wa_recharges_school ON wa_recharges(school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS wa_recharge_links (
      id SERIAL PRIMARY KEY,
      recharge_id INTEGER NOT NULL REFERENCES wa_recharges(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      link_id VARCHAR(50) NOT NULL UNIQUE,
      cf_link_id TEXT,
      link_url TEXT NOT NULL,
      amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      env VARCHAR(10) NOT NULL CHECK (env IN ('sandbox', 'production')),
      status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
      amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      checked_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_wa_recharge_links_open ON wa_recharge_links(status) WHERE status IN ('ACTIVE', 'PARTIALLY_PAID');

    -- One row per paid Cashfree order: the guard that adds credits for each payment once.
    CREATE TABLE IF NOT EXISTS wa_recharge_orders (
      order_id VARCHAR(100) PRIMARY KEY,
      link_id VARCHAR(50) NOT NULL REFERENCES wa_recharge_links(link_id) ON DELETE CASCADE,
      recharge_id INTEGER NOT NULL REFERENCES wa_recharges(id) ON DELETE CASCADE,
      cf_order_id TEXT,
      amount NUMERIC(12,2) NOT NULL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Approved message layouts. school_id NULL: WLYL's library for every school. A school's own request has its id.
    CREATE TABLE IF NOT EXISTS wa_templates (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL UNIQUE,
      label VARCHAR(120) NOT NULL,
      kind VARCHAR(20) NOT NULL DEFAULT 'notice',
      category VARCHAR(12) NOT NULL DEFAULT 'UTILITY' CHECK (category IN ('UTILITY', 'MARKETING')),
      language VARCHAR(10) NOT NULL DEFAULT 'en',
      header TEXT,
      body TEXT NOT NULL,
      footer TEXT,
      variables JSONB NOT NULL DEFAULT '[]',
      -- requested: a school asked for it; draft: WLYL is writing it; submitted: waiting for Meta; approved/rejected: Meta's answer.
      status VARCHAR(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('requested', 'draft', 'submitted', 'approved', 'rejected', 'paused')),
      active BOOLEAN NOT NULL DEFAULT TRUE,
      meta_template_id TEXT,
      rejection_reason TEXT,
      requested_by TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMPTZ,
      approved_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_wa_templates_school ON wa_templates(school_id);

    CREATE TABLE IF NOT EXISTS wa_campaigns (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      template_id INTEGER REFERENCES wa_templates(id) ON DELETE SET NULL,
      template_name VARCHAR(100) NOT NULL,
      template_label VARCHAR(120) NOT NULL,
      category VARCHAR(12) NOT NULL,
      language VARCHAR(10) NOT NULL DEFAULT 'en',
      typed_values JSONB NOT NULL DEFAULT '[]',
      audience JSONB NOT NULL,
      audience_label TEXT NOT NULL,
      preview TEXT NOT NULL,
      recipient_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      credits_per_message INTEGER NOT NULL,
      credits_held INTEGER NOT NULL DEFAULT 0,
      credits_refunded INTEGER NOT NULL DEFAULT 0,
      status VARCHAR(12) NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'done', 'cancelled')),
      created_by_user_id INTEGER,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_wa_campaigns_school ON wa_campaigns(school_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_wa_campaigns_sending ON wa_campaigns(status) WHERE status = 'sending';

    CREATE TABLE IF NOT EXISTS wa_credit_ledger (
      id BIGSERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
      kind VARCHAR(10) NOT NULL CHECK (kind IN ('recharge', 'bonus', 'send', 'refund', 'adjust')),
      recharge_id INTEGER REFERENCES wa_recharges(id) ON DELETE SET NULL,
      campaign_id INTEGER REFERENCES wa_campaigns(id) ON DELETE SET NULL,
      note TEXT,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_wa_credit_ledger_school ON wa_credit_ledger(school_id, created_at DESC);

    -- Messages of a campaign wait in whatsapp_messages as 'pending' until the sender picks them up.
    ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS campaign_id INTEGER REFERENCES wa_campaigns(id) ON DELETE SET NULL;
    ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS credits INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS credits_refunded_at TIMESTAMPTZ;
    ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_campaign ON whatsapp_messages(campaign_id, status) WHERE campaign_id IS NOT NULL;

    -- On at every tier: nothing is sent without credits the school bought.
    INSERT INTO plan_features (feature_key, tier, enabled)
    VALUES ('whatsapp-messaging', 'basic', true), ('whatsapp-messaging', 'standard', true), ('whatsapp-messaging', 'premium', true)
    ON CONFLICT (feature_key, tier) DO NOTHING;
  `)
  for (const t of STARTER_TEMPLATES) {
    await db.query(
      `INSERT INTO wa_templates (name, label, kind, category, body, variables, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'draft', 'WLYL starter') ON CONFLICT (name) DO NOTHING`,
      [t.name, t.label, t.kind, t.category, t.body, JSON.stringify(t.variables)])
  }
}

export const STARTER_TEMPLATE_BODIES = STARTER_TEMPLATES
