// Help Centre (#590) tables, called once from the bottom of runIncrementalMigrations() in lib/db.ts.
// Every statement is idempotent. Seed guides are inserted only if their slug is new, so an edit made in
// Platform Admin is never overwritten by a later deploy.
import type { Pool } from 'pg'
import { HELP_APPS, HELP_AUDIENCES, HELP_CATEGORIES } from './guides'
import { SEED_GUIDES } from './seedGuides'

type Db = Pick<Pool, 'query'>
const list = (xs: readonly string[]) => xs.map(x => `'${x}'`).join(', ')

export async function ensureHelpSchema(db: Db): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS help_guides (
      id SERIAL PRIMARY KEY,
      slug VARCHAR(80) NOT NULL UNIQUE,
      title VARCHAR(140) NOT NULL,
      summary VARCHAR(300) NOT NULL,
      audience VARCHAR(20) NOT NULL CHECK (audience IN (${list(HELP_AUDIENCES)})),
      app VARCHAR(20) NOT NULL CHECK (app IN (${list(HELP_APPS)})),
      category VARCHAR(30) NOT NULL DEFAULT 'getting-started' CHECK (category IN (${list(HELP_CATEGORIES)})),
      keywords VARCHAR(500) NOT NULL DEFAULT '',
      steps JSONB NOT NULL,
      video_url VARCHAR(300),
      published BOOLEAN NOT NULL DEFAULT TRUE,
      views INTEGER NOT NULL DEFAULT 0,
      helpful_yes INTEGER NOT NULL DEFAULT 0,
      helpful_no INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    -- One row per search someone paused on; the report groups them. results = 0 marks a search with no answer.
    CREATE TABLE IF NOT EXISTS help_searches (
      id BIGSERIAL PRIMARY KEY,
      query VARCHAR(120) NOT NULL,
      results SMALLINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_help_searches_created ON help_searches(created_at);
  `)
  // Remembers which starter guides were already added, so one the team deletes does not come back with the next update.
  await db.query(`CREATE TABLE IF NOT EXISTS help_seeded_guides (slug VARCHAR(80) PRIMARY KEY)`)
  const { rows } = await db.query<{ slug: string }>(`SELECT slug FROM help_seeded_guides`)
  const seeded = new Set(rows.map(r => r.slug))
  for (const g of SEED_GUIDES) {
    if (seeded.has(g.slug)) continue
    await db.query(
      `INSERT INTO help_guides (slug, title, summary, audience, app, category, keywords, steps, video_url, published)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (slug) DO NOTHING`,
      [g.slug, g.title, g.summary, g.audience, g.app, g.category, g.keywords, JSON.stringify(g.steps), g.video_url ?? null, g.published],
    )
    await db.query(`INSERT INTO help_seeded_guides (slug) VALUES ($1) ON CONFLICT DO NOTHING`, [g.slug])
  }
}
