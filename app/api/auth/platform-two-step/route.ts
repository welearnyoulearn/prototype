import { NextRequest, NextResponse } from 'next/server'
import pool, { ensureDB } from '@/lib/db'
import { checkAuthRateLimit, clearAuthRateLimit, LOGIN_LIMIT } from '@/lib/authRateLimit'
import { readTwoStepTicket, redeemSecondStep } from '@/lib/staff/twoStep'
import { completePlatformSignIn, SIGN_IN_USER_SQL, type SignInUser } from '@/lib/staff/platformSignIn'
import { auditStaff } from '@/lib/staff/audit'

// POST /api/auth/platform-two-step { ticket, code } — the second step of a WLYL staff sign-in (#620).
// `ticket` comes from /api/auth/login after a correct password; `code` is the 6-digit code or a recovery code.
export async function POST(req: NextRequest) {
  try {
    await ensureDB()
    const { ticket, code } = await req.json().catch(() => ({}))
    const userId = readTwoStepTicket(ticket)
    if (!userId) return NextResponse.json({ error: 'Your sign-in took too long. Enter your password again.', restart: true }, { status: 401 })
    if (!await checkAuthRateLimit(req, 'platform-two-step', String(userId), LOGIN_LIMIT)) {
      return NextResponse.json({ error: 'Too many wrong codes. Try again in 15 minutes.' }, { status: 429, headers: { 'Retry-After': '900' } })
    }
    const { rows: [user] } = await pool.query<SignInUser & { status: string | null }>(
      `${SIGN_IN_USER_SQL} WHERE u.id = $1 AND u.role = 'platform_admin' AND u.two_step_enabled_at IS NOT NULL LIMIT 1`, [userId])
    if (!user || user.status === 'inactive') return NextResponse.json({ error: 'Enter your password again.', restart: true }, { status: 401 })

    const used = await redeemSecondStep(userId, code)
    if (!used) return NextResponse.json({ error: 'That code is not right. Check your app and try again.' }, { status: 401 })
    await clearAuthRateLimit(req, 'platform-two-step', String(userId))

    const body = await completePlatformSignIn(req, user, used.method === 'recovery' ? 'recovery_code' : 'two_step_code')
    if (used.method === 'recovery') {
      await auditStaff({ userId, role: 'platform_admin', firstLogin: false, profileCompleted: true }, 'two_step_recovery_used', 'user', userId, user.email, { remaining: used.remaining })
    }
    return NextResponse.json({ ...body, ...(used.method === 'recovery' && { recoveryCodesLeft: used.remaining }) })
  } catch (error) {
    console.error('[auth/platform-two-step]', error)
    return NextResponse.json({ error: 'Sign-in failed' }, { status: 500 })
  }
}
