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
