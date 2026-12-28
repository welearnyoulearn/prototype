// Tables for Cashfree pay links on WLYL's bills to schools (#650). Called from the bottom of runIncrementalMigrations(),
// and once per server from lib/billPayLinks.ts so a database a build behind still works. Idempotent.
import type { Pool } from 'pg'

export async function ensureBillPayLinkSchema(db: Pool): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS saas_bill_pay_links (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES saas_invoices(id) ON DELETE CASCADE,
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
    CREATE INDEX IF NOT EXISTS idx_saas_bill_pay_links_invoice ON saas_bill_pay_links(invoice_id, status);
    CREATE INDEX IF NOT EXISTS idx_saas_bill_pay_links_open ON saas_bill_pay_links(status) WHERE status IN ('ACTIVE', 'PARTIALLY_PAID');

    -- One row per paid Cashfree order: the guard that records each payment once.
    CREATE TABLE IF NOT EXISTS saas_bill_pay_orders (
      order_id VARCHAR(100) PRIMARY KEY,
      link_id VARCHAR(50) NOT NULL REFERENCES saas_bill_pay_links(link_id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES saas_invoices(id) ON DELETE CASCADE,
      amount NUMERIC(12,2) NOT NULL,
      applied NUMERIC(12,2) NOT NULL,
      payment_id INTEGER REFERENCES saas_payments(id) ON DELETE SET NULL,
      adjustment_id INTEGER REFERENCES billing_adjustments(id) ON DELETE SET NULL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `)
}
