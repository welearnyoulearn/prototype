import pool from '@/lib/db'
import type { JWTPayload } from '@/lib/auth'

/** One line in Platform Admin → Audit Log. A failed write is logged and never undoes the work it describes. */
export async function auditStaff(session: JWTPayload, action: string, entityType: string, entityId: number, entityName: string, details: Record<string, unknown> = {}): Promise<void> {
  await pool.query(
    `INSERT INTO platform_audit_log (actor_id, actor_email, action, entity_type, entity_id, entity_name, details)
     VALUES ($1, (SELECT email FROM users WHERE id = $1), $2, $3, $4, $5, $6)`,
    [session.userId, action, entityType, entityId, entityName.slice(0, 200), JSON.stringify(details)],
  ).catch(err => console.error('[audit]', action, err))
}
