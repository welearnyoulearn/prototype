// The end of a WLYL staff sign-in, shared by the password step and the two-step code step (#620).
import type { NextRequest } from 'next/server'
import pool from '@/lib/db'
import { createStaffSession, setPlatformAuthCookie, type JWTPayload } from '@/lib/auth'
import { recordSessionStart } from '@/lib/usageTracking'
import { ROLES, isStaffRole, type StaffRole } from './roles'
import { auditStaff } from './audit'

export type SignInUser = {
  id: number; role: 'platform_admin'; school_id: number | null; school_code: string | null; first_login: boolean
  profile_completed: boolean; display_name: string | null; email: string; platform_role: string | null
}

export const SIGN_IN_USER_SQL = `SELECT u.*, COALESCE(up.full_name, u.full_name) AS display_name
  FROM users u LEFT JOIN user_profiles up ON up.user_id = u.id`

export async function completePlatformSignIn(req: NextRequest, user: SignInUser, how: 'password' | 'two_step_code' | 'recovery_code') {
  const payload: JWTPayload = {
    userId: user.id, role: user.role, schoolId: user.school_id ?? undefined, schoolCode: user.school_code ?? undefined,
    firstLogin: user.first_login, profileCompleted: user.profile_completed,
  }
  // Platform Admin gets its own cookie so logging into School Admin in the
  // same browser can't silently overwrite/invalidate the Platform Admin session.
  payload.sid = await createStaffSession(user.id)
  await setPlatformAuthCookie(payload)
  // Every WLYL staff sign-in shows in Platform Admin → Audit Log.
  await auditStaff(payload, 'sign_in', 'user', user.id, user.email, {
    how,
    ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    userAgent: req.headers.get('user-agent')?.slice(0, 200) || null,
  })
  pool.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]).catch(() => {})
  const usageSessionId = await recordSessionStart({
    schoolId: user.school_id ?? null, actorId: user.id, actorRole: user.role, actorName: user.display_name || user.email,
  })
  return {
    success: true,
    role: user.role,
    // Where this person's work starts: each WLYL team has its own first screen.
    home: isStaffRole(user.platform_role) ? ROLES[user.platform_role as StaffRole].home : '/platform-admin',
    firstLogin: user.first_login,
    profileCompleted: user.profile_completed,
    schoolId: user.school_id,
    usageSessionId,
    account: { name: user.display_name || user.email, email: user.email, role: user.role },
  }
}
