// Tables for paying a sales quote's first payment online when the school accepts it (#657). Called from the bottom of
// runIncrementalMigrations(), and once per server from lib/quotePayLinks.ts so a database a build behind still works.
// Idempotent.
//
// sales_quote_pay_links: one row per Cashfree payment link made for a quote, on WLYL's own Cashfree account.
// sales_quote_pay_orders: one row per paid Cashfree order, the guard that records each payment once. The school may not
// exist yet when it pays, so the money waits here until the school is added and its plan bill made; then it is applied
// to that bill as a payment (saas_payments), and anything more becomes a credit on the next bill (billing_adjustments).
// A quote with a payment can't be deleted: the order rows keep it (ON DELETE RESTRICT).
import type { Pool } from 'pg'

export async function ensureQuotePayLinkSchema(db: Pick<Pool, 'query'>): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS sales_quote_pay_links (
      id SERIAL PRIMARY KEY,
      quote_id INTEGER NOT NULL REFERENCES sales_quotes(id) ON DELETE CASCADE,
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
    CREATE INDEX IF NOT EXISTS idx_sales_quote_pay_links_quote ON sales_quote_pay_links(quote_id, status);
    CREATE INDEX IF NOT EXISTS idx_sales_quote_pay_links_open ON sales_quote_pay_links(status) WHERE status IN ('ACTIVE', 'PARTIALLY_PAID');

    CREATE TABLE IF NOT EXISTS sales_quote_pay_orders (
      order_id VARCHAR(100) PRIMARY KEY,
      link_id VARCHAR(50) NOT NULL REFERENCES sales_quote_pay_links(link_id) ON DELETE RESTRICT,
      quote_id INTEGER NOT NULL REFERENCES sales_quotes(id) ON DELETE RESTRICT,
      cf_order_id TEXT,
      amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      invoice_id INTEGER REFERENCES saas_invoices(id) ON DELETE SET NULL,
      applied NUMERIC(12,2) NOT NULL DEFAULT 0,
      payment_id INTEGER REFERENCES saas_payments(id) ON DELETE SET NULL,
      adjustment_id INTEGER REFERENCES billing_adjustments(id) ON DELETE SET NULL,
      applied_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_sales_quote_pay_orders_quote ON sales_quote_pay_orders(quote_id);
    CREATE INDEX IF NOT EXISTS idx_sales_quote_pay_orders_waiting ON sales_quote_pay_orders(quote_id) WHERE applied_at IS NULL;
  `)
}
