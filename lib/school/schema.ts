// School audit trail (#624). Called from the bottom of runIncrementalMigrations(). Idempotent.
import type { Pool } from 'pg'

export async function ensureSchoolSchema(db: Pick<Pool, 'query'>): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS school_audit_log (
      id BIGSERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('school_staff', 'teacher', 'wlyl_staff')),
      actor_id INTEGER,
      actor_name VARCHAR(200),
      action VARCHAR(50) NOT NULL,
      entity_type VARCHAR(30) NOT NULL,
      entity_id INTEGER,
      details JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_school_audit_school ON school_audit_log(school_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_school_audit_entity ON school_audit_log(school_id, entity_type, entity_id);
  `)
}
