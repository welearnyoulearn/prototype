// Support tickets (#590). Called from the bottom of runIncrementalMigrations() in lib/db.ts. Idempotent.
import type { Pool } from 'pg'
import { SUPPORT_ROLES, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES } from './rules'

const list = (values: readonly string[]) => values.map(v => `'${v}'`).join(', ')

export async function ensureSupportSchema(db: Pick<Pool, 'query'>): Promise<void> {
  await db.query(`
    -- Exactly one raiser column is set, matching role. Deleting a teacher, parent or student deletes their tickets
    -- (account deletion must remove their data); a school's own ticket outlives the staff login that raised it.
    CREATE TABLE IF NOT EXISTS support_tickets (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      role VARCHAR(20) NOT NULL CHECK (role IN (${list(SUPPORT_ROLES)})),
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES parents(id) ON DELETE CASCADE,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      raised_by VARCHAR(200) NOT NULL,
      phone VARCHAR(20),
      source VARCHAR(10) NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'app')),
      category VARCHAR(20) NOT NULL CHECK (category IN (${list(TICKET_CATEGORIES)})),
      priority VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (priority IN (${list(TICKET_PRIORITIES)})),
      subject VARCHAR(120) NOT NULL,
      description TEXT NOT NULL,
      asked JSONB,
      status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN (${list(TICKET_STATUSES)})),
      handled_by VARCHAR(200),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ,
      closed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_school ON support_tickets(school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS support_ticket_messages (
      id SERIAL PRIMARY KEY,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      author VARCHAR(10) NOT NULL CHECK (author IN ('user', 'support')),
      author_name VARCHAR(200) NOT NULL,
      body TEXT NOT NULL,
      internal BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_ticket ON support_ticket_messages(ticket_id, id);

    -- "Report this answer" on the help assistant. Google Play requires it for AI answers shown in an app.
    CREATE TABLE IF NOT EXISTS help_ai_reports (
      id SERIAL PRIMARY KEY,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      role VARCHAR(20) NOT NULL,
      question VARCHAR(200) NOT NULL,
      answer TEXT NOT NULL,
      reason VARCHAR(20) NOT NULL CHECK (reason IN ('harmful', 'inappropriate', 'wrong', 'other')),
      status VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_help_ai_reports_open ON help_ai_reports(status, created_at DESC);
  `)
}
