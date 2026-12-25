import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin, revokeUserSessions } from '@/lib/auth'
import { sendPasswordResetEmail } from '@/lib/email'
import { issueResetToken } from '@/lib/passwordReset'

// POST /api/platform/schools/reset-password
// Body: { school_id: number }
// Generates a new temp password for the school's owner admin (the onboarding account,
// the only school_admin row carrying a school_code) and returns it. Other staff added
// later have their own logins and are left alone.
export async function POST(req: NextRequest) {
  try {
    const session = await requirePlatformAdmin('schools.reset')
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    try {
      const { school_id } = await req.json()
      if (!school_id) return NextResponse.json({ error: 'school_id required' }, { status: 400 })

      const schoolRes = await pool.query('SELECT id, name, school_code FROM schools WHERE id = $1', [school_id])
      if (schoolRes.rows.length === 0) return NextResponse.json({ error: 'School not found' }, { status: 404 })
      const school = schoolRes.rows[0]

      const updated = await pool.query(
        // status = 'active' too: this is the platform admin's recovery path for a school
        // that can't sign in. It used to reset the password but leave a deactivated
        // owner deactivated, so the school stayed locked out with no way back short of
        // editing the database.
        `UPDATE users SET first_login = TRUE, status = 'active'
         WHERE school_id = $1 AND role = 'school_admin' AND school_code IS NOT NULL
         RETURNING id, email, school_code`,
        [school_id]
      )

      if (updated.rowCount === 0) {
        return NextResponse.json({ error: 'No school admin user found for this school' }, { status: 404 })
      }

      // The old password is dead — end any session it opened.
      await revokeUserSessions(updated.rows[0].id)
      if (!updated.rows[0].email) return NextResponse.json({ error: 'School owner has no recovery email' }, { status: 409 })
      const token = await issueResetToken('user', updated.rows[0].id)
      await sendPasswordResetEmail({
        to: updated.rows[0].email,
        name: school.name,
        schoolId: school.id,
        resetUrl: `${process.env.APP_URL || 'http://localhost:3000'}/reset-password?token=${token}`,
      })

      // Audit log
      await pool.query(
        `INSERT INTO platform_audit_log (actor_id, action, entity_type, entity_id, entity_name, details)
         VALUES ($1, 'reset_password', 'school', $2, $3, $4)`,
        [session.userId, school.id, school.name, JSON.stringify({ admin_user_id: updated.rows[0].id })]
      ).catch(() => {})

      return NextResponse.json({
        success: true,
        email: updated.rows[0].email,
        emailSent: true,
      })
    } catch (error) {
      console.error('[platform/reset-password]', error)
      return NextResponse.json({ error: 'Failed to reset password' }, { status: 500 })
    }
} catch (err: unknown) {
    console.error('[API]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
