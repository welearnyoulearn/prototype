import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin, revokeUserSessions } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { sendStaffLink } from '@/lib/staff/invite'
import { canManage, type StaffRole } from '@/lib/staff/roles'

// POST /api/platform/admins/:id/reset — sign the person out everywhere and email them a new set-password link.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePlatformAdmin('team')
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = Number((await params).id)
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    const { rows: [user] } = await pool.query<{ id: number; full_name: string | null; email: string; status: string; platform_role: StaffRole | null }>(
      `SELECT id, full_name, email, COALESCE(status, 'active') AS status, platform_role FROM users WHERE id = $1 AND role = 'platform_admin'`, [id])
    if (!user) return NextResponse.json({ error: 'Admin not found' }, { status: 404 })
    if (id !== session.userId && !(user.platform_role ? canManage(session.platformRole, user.platform_role) : session.platformRole === 'founder')) {
      return NextResponse.json({ error: 'Your role cannot do this for them' }, { status: 403 })
    }
    if (user.status !== 'active') return NextResponse.json({ error: 'This account is switched off. Switch it on first.' }, { status: 400 })
    // Also clears two-step sign-in (#620): this is how someone who lost their phone and recovery codes gets back in.
    await pool.query(
      `UPDATE users SET first_login = TRUE, two_step_secret = NULL, two_step_pending = NULL, two_step_enabled_at = NULL,
         two_step_recovery = NULL, two_step_last_step = NULL WHERE id = $1`, [id])
    await revokeUserSessions(id)
    const emailSent = await sendStaffLink(user)
    await auditStaff(session, 'reset_staff_login', 'staff', id, user.full_name || user.email)
    return NextResponse.json({ success: true, emailSent, email: user.email, name: user.full_name })
  } catch (error) {
    console.error('[platform/admins/reset]', error)
    return NextResponse.json({ error: 'Failed to reset credentials' }, { status: 500 })
  }
}
