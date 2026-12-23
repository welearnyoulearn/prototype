import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin, hashPassword, generateTempPassword } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { sendStaffLink } from '@/lib/staff/invite'
import { ROLES, STAFF_ROLES, can, canManage } from '@/lib/staff/roles'

const createSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter their full name').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(200),
  platform_role: z.enum(STAFF_ROLES, { message: 'Choose a role' }),
})

// GET /api/platform/admins — WLYL staff. People who manage the team or work on tickets/onboarding need the names to
// pick an owner; emails and sign-in details are only for those who manage the team.
export async function GET() {
  try {
    const session = await requirePlatformAdmin(['team', 'schools.view', 'tickets'])
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const { rows } = await pool.query<{ id: number; full_name: string | null; email: string; status: string; platform_role: string | null; last_login_at: string | null; first_login: boolean; created_at: string }>(
      `SELECT id, full_name, email, COALESCE(status, 'active') AS status, platform_role, last_login_at, first_login, created_at
         FROM users WHERE role = 'platform_admin' ORDER BY created_at ASC`)
    if (can(session.platformRole, 'team')) return NextResponse.json(rows)
    return NextResponse.json(rows.map(r => ({ id: r.id, full_name: r.full_name || r.email.split('@')[0], status: r.status, platform_role: r.platform_role })))
  } catch (err: unknown) {
    console.error('[platform/admins GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/platform/admins { full_name, email, platform_role } — add a staff member. They get a link to set their password.
export async function POST(req: NextRequest) {
  try {
    const session = await requirePlatformAdmin('team')
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = createSchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
    const { full_name, email, platform_role } = body.data
    if (!canManage(session.platformRole, platform_role)) {
      return NextResponse.json({ error: `Your role cannot add a ${ROLES[platform_role].label.toLowerCase()}` }, { status: 403 })
    }
    if ((await pool.query(`SELECT 1 FROM users WHERE LOWER(email) = $1`, [email])).rowCount) {
      return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 })
    }
    // An unknown bootstrap secret; the person only ever receives a one-time set-password link.
    const { rows: [made] } = await pool.query<{ id: number; full_name: string; email: string }>(
      `INSERT INTO users (full_name, email, password_hash, role, platform_role, first_login, profile_completed, status)
       VALUES ($1, $2, $3, 'platform_admin', $4, TRUE, FALSE, 'active')
       RETURNING id, full_name, email, status, platform_role, last_login_at, first_login, created_at`,
      [full_name, email, await hashPassword(generateTempPassword(32)), platform_role])
    await auditStaff(session, 'add_staff', 'staff', made.id, full_name, { role: platform_role })
    const emailSent = await sendStaffLink(made)
    return NextResponse.json({ ...made, emailSent }, { status: 201 })
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 })
    console.error('[platform/admins POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
