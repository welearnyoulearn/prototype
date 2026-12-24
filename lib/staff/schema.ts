// WLYL staff roles and ticket ownership (#594). Called from the bottom of runIncrementalMigrations(). Idempotent.
import type { Pool } from 'pg'
import { STAFF_ROLES } from './roles'
import { ESCALATION_LEVELS, TICKET_TEAMS } from '../support/rules'

const list = (values: readonly string[]) => values.map(v => `'${v}'`).join(', ')

export async function ensureStaffSchema(db: Pick<Pool, 'query'>): Promise<void> {
  await db.query(`
    -- Everyone who was a platform admin before roles existed keeps full access. This runs only when the column is
    -- first added: afterwards an account without a role can do nothing.
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'platform_role') THEN
        ALTER TABLE users ADD COLUMN platform_role VARCHAR(20);
        UPDATE users SET platform_role = 'founder' WHERE role = 'platform_admin';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'support_tickets' AND column_name = 'team') THEN
        ALTER TABLE support_tickets ADD COLUMN team VARCHAR(20) NOT NULL DEFAULT 'support';
        UPDATE support_tickets SET team = 'finance' WHERE category = 'billing';
      END IF;
    END $$;
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_platform_role_check;
    ALTER TABLE users ADD CONSTRAINT users_platform_role_check CHECK (platform_role IS NULL OR (role = 'platform_admin' AND platform_role IN (${list(STAFF_ROLES)})));
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS escalated_to VARCHAR(20);
    ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_team_check;
    ALTER TABLE support_tickets ADD CONSTRAINT support_tickets_team_check CHECK (team IN (${list(TICKET_TEAMS)}) AND (escalated_to IS NULL OR escalated_to IN (${list(ESCALATION_LEVELS)})));
    CREATE INDEX IF NOT EXISTS idx_support_tickets_team ON support_tickets(team, status);
    -- Two-step sign-in (#620): the secret is stored encrypted, recovery codes as SHA-256 hashes.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_secret TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_pending TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_enabled_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_recovery JSONB;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_last_step BIGINT;
    CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned ON support_tickets(assigned_to) WHERE assigned_to IS NOT NULL;

    -- One row: a school with invented data on the test website. Its passwords are meant to be read by staff.
    CREATE TABLE IF NOT EXISTS support_demo_school (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      site_url VARCHAR(200) NOT NULL,
      school_name VARCHAR(120) NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      logins JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `)
}
