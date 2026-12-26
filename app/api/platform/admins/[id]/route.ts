import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin, revokeUserSessions } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { STAFF_ROLES, canManage, type StaffRole } from '@/lib/staff/roles'

const idSchema = z.coerce.number().int().positive().max(2147483647)
const patchSchema = z.object({
  platform_role: z.enum(STAFF_ROLES).optional(),
  status: z.enum(['active', 'inactive']).optional(),
}).refine(b => b.platform_role || b.status, 'Nothing to change')

// PATCH /api/platform/admins/:id { platform_role?, status? } — change a staff member's role, or switch them off or on.
// Works from their next request. Nobody can change themselves, so there is always at least one founder left.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePlatformAdmin('team')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idSchema.safeParse((await params).id)
  const body = patchSchema.safeParse(await req.json().catch(() => null))
  if (!id.success || !body.success) return NextResponse.json({ error: body.error?.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  if (id.data === session.userId) return NextResponse.json({ error: 'You cannot change your own access. Ask another founder or manager.' }, { status: 400 })
  const db = await pool.connect().catch(() => null)
  if (!db) return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  let before: { full_name: string | null; email: string; platform_role: StaffRole | null; status: string }
  let after: { id: number; platform_role: StaffRole; status: string }
  try {
    await db.query('BEGIN')
    // Lock both people in id order and re-read the actor: two founders removing each other at once must not both succeed.
    const { rows } = await db.query<typeof before & { id: number }>(
      `SELECT id, full_name, email, platform_role, COALESCE(status, 'active') AS status FROM users
        WHERE id = ANY($1) AND role = 'platform_admin' ORDER BY id FOR UPDATE`, [[id.data, session.userId]])
    const target = rows.find(r => r.id === id.data), actor = rows.find(r => r.id === session.userId)
    const actorRole = actor?.status === 'active' ? actor.platform_role : null
    // An account without a role (made outside this screen) can only be given one by a founder.
    const allowed = target && (target.platform_role ? canManage(actorRole, target.platform_role) : actorRole === 'founder')
      && (!body.data.platform_role || canManage(actorRole, body.data.platform_role))
    if (!target || !allowed) {
      await db.query('ROLLBACK')
      return target ? NextResponse.json({ error: 'Your role cannot make this change' }, { status: 403 }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    before = target
    after = (await db.query<typeof after>(
      `UPDATE users SET platform_role = COALESCE($2, platform_role), status = COALESCE($3, status) WHERE id = $1 RETURNING id, platform_role, status`,
      [id.data, body.data.platform_role ?? null, body.data.status ?? null])).rows[0]
    if (after.status === 'inactive') {
      await revokeUserSessions(id.data, undefined, db)
      // Their open tickets go back to the team, so none is forgotten.
      await db.query(`UPDATE support_tickets SET assigned_to = NULL WHERE assigned_to = $1 AND status <> 'closed'`, [id.data])
    }
    await db.query('COMMIT')
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {})
    console.error('[platform/admins/:id PATCH]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  } finally {
    db.release()
  }
  await auditStaff(session, 'change_staff', 'staff', id.data, before.full_name || before.email, {
    ...(before.platform_role !== after.platform_role && { role: [before.platform_role, after.platform_role] }),
    ...(before.status !== after.status && { status: [before.status, after.status] }),
  })
  return NextResponse.json(after)
}
