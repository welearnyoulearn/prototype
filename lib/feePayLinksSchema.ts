// Cashfree pay links for school fees, paid into each school's own Cashfree account (#652).
// payment_transactions and school_payment_config were created long ago as scaffolding (lib/db.ts); this adds what
// the working flow needs. Called from the bottom of runIncrementalMigrations(), and once per server from
// lib/feePayLinks.ts so a database a build behind still works. Idempotent.
//
// payment_transactions: one row per Cashfree payment link a parent opened. cashfree_order_id holds our link id
// (wlyl-fee-<school>-<row id>-<random>), because that column was already unique and required.
// fee_pay_orders: one row per paid Cashfree order: the guard that records each payment once.
import type { Pool } from 'pg'

export async function ensureFeePayLinkSchema(db: Pool): Promise<void> {
  // The scaffolding tables live in initDB's bootstrap list, which an already-provisioned database never runs, so
  // they can be missing (wlyl-dev was). Create them here first, with the same columns, before the ALTERs (#680).
  await db.query(`
    CREATE TABLE IF NOT EXISTS school_payment_config (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE UNIQUE,
      cashfree_app_id TEXT,
      cashfree_secret_encrypted TEXT,
      cashfree_env VARCHAR(10) NOT NULL DEFAULT 'sandbox',
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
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
    );
    CREATE INDEX IF NOT EXISTS idx_payment_txn_school ON payment_transactions(school_id, status);
    CREATE INDEX IF NOT EXISTS idx_payment_txn_student ON payment_transactions(student_id);
    CREATE INDEX IF NOT EXISTS idx_payment_txn_order ON payment_transactions(cashfree_order_id);

    CREATE TABLE IF NOT EXISTS payment_webhook_log (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      cashfree_order_id VARCHAR(100),
      event_type VARCHAR(50),
      raw_payload JSONB NOT NULL DEFAULT '{}',
      signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
      processed BOOLEAN NOT NULL DEFAULT FALSE,
      processing_error TEXT,
      received_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_webhook_log_order ON payment_webhook_log(cashfree_order_id);
    CREATE INDEX IF NOT EXISTS idx_webhook_log_received ON payment_webhook_log(received_at DESC);
  `)

  await db.query(`
    ALTER TABLE school_payment_config ADD COLUMN IF NOT EXISTS keys_checked_at TIMESTAMPTZ;
    ALTER TABLE school_payment_config ADD COLUMN IF NOT EXISTS updated_by TEXT;

    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS parent_id INTEGER;
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS env VARCHAR(10);
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS cf_link_id TEXT;
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(10,2) NOT NULL DEFAULT 0;
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS refund_due NUMERIC(10,2) NOT NULL DEFAULT 0;
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_payment_txn_open ON payment_transactions(status) WHERE status IN ('PENDING', 'ACTIVE', 'PARTIALLY_PAID');

    CREATE TABLE IF NOT EXISTS fee_pay_orders (
      order_id VARCHAR(100) PRIMARY KEY,
      transaction_id INTEGER NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      amount NUMERIC(10,2) NOT NULL,
      applied NUMERIC(10,2) NOT NULL DEFAULT 0,
      refund_due NUMERIC(10,2) NOT NULL DEFAULT 0,
      receipt_number VARCHAR(50),
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_fee_pay_orders_school ON fee_pay_orders(school_id, recorded_at DESC);
  `)
}
