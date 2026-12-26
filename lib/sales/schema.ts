// Sales section tables (#597). Called from the bottom of runIncrementalMigrations(), and once per server from the sales
// APIs so a database a build behind still works. Idempotent.
import type { Pool } from 'pg'
import { QUOTE_STATUSES } from './quotes'
import { KIT_KINDS } from './kit'

const list = (values: readonly string[]) => values.map(v => `'${v}'`).join(', ')

export async function ensureSalesSchema(db: Pick<Pool, 'query'>): Promise<void> {
  await db.query(`
    -- One row: GST, term discounts, discount limits, add-ons and one-time charges. Plan prices stay in plan_pricing.
    CREATE TABLE IF NOT EXISTS sales_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      settings JSONB NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- A price quote for a school that is not a customer yet. The inputs and the worked-out totals are kept as they were
    -- quoted, so a later price change never changes a quote already sent.
    CREATE TABLE IF NOT EXISTS sales_quotes (
      id SERIAL PRIMARY KEY,
      school_name VARCHAR(160) NOT NULL,
      contact_name VARCHAR(120) NOT NULL DEFAULT '',
      contact_phone VARCHAR(20) NOT NULL DEFAULT '',
      contact_email VARCHAR(160) NOT NULL DEFAULT '',
      city VARCHAR(80) NOT NULL DEFAULT '',
      state_code VARCHAR(2) NOT NULL DEFAULT '',
      board VARCHAR(40) NOT NULL DEFAULT '',
      approx_students INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      tier VARCHAR(20) NOT NULL,
      term VARCHAR(10) NOT NULL,
      input JSONB NOT NULL,
      totals JSONB NOT NULL,
      discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
      status VARCHAR(12) NOT NULL DEFAULT 'draft',
      review_note TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TIMESTAMPTZ,
      lost_reason TEXT NOT NULL DEFAULT '',
      valid_until DATE,
      sent_at TIMESTAMPTZ,
      closed_at TIMESTAMPTZ,
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      plan_set_at TIMESTAMPTZ,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE sales_quotes DROP CONSTRAINT IF EXISTS sales_quotes_status_check;
    ALTER TABLE sales_quotes ADD CONSTRAINT sales_quotes_status_check CHECK (status IN (${list(QUOTE_STATUSES)}));
    ALTER TABLE sales_quotes DROP CONSTRAINT IF EXISTS sales_quotes_tier_check;
    ALTER TABLE sales_quotes ADD CONSTRAINT sales_quotes_tier_check CHECK (tier IN ('basic', 'standard', 'premium') AND term IN ('monthly', 'yearly', 'three'));
    CREATE INDEX IF NOT EXISTS idx_sales_quotes_owner ON sales_quotes(created_by, status);
    CREATE INDEX IF NOT EXISTS idx_sales_quotes_status ON sales_quotes(status, updated_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_quotes_school ON sales_quotes(school_id) WHERE school_id IS NOT NULL;

    -- What sales shows and hands out: deck, leaflet, posters, videos, playbook. A link or an uploaded file.
    CREATE TABLE IF NOT EXISTS sales_kit_items (
      id SERIAL PRIMARY KEY,
      kind VARCHAR(20) NOT NULL,
      title VARCHAR(120) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE sales_kit_items DROP CONSTRAINT IF EXISTS sales_kit_items_kind_check;
    ALTER TABLE sales_kit_items ADD CONSTRAINT sales_kit_items_kind_check CHECK (kind IN (${list(KIT_KINDS)}));
  `)
}

let ready: Promise<void> | null = null
/** Run the schema once per server before the first sales query. A failure is retried on the next call. */
export function salesSchemaReady(db: Pick<Pool, 'query'>): Promise<void> {
  ready ??= ensureSalesSchema(db).catch(err => { ready = null; throw err })
  return ready
}
