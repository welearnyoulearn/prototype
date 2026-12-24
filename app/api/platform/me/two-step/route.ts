import { NextRequest, NextResponse } from 'next/server'
import QRCode from 'qrcode'
import pool from '@/lib/db'
import { getPlatformSession, platformTwoStepRequired } from '@/lib/auth'
import { checkAuthRateLimit, LOGIN_LIMIT } from '@/lib/authRateLimit'
import { auditStaff } from '@/lib/staff/audit'
import { checkTotp, hashRecoveryCode, newRecoveryCodes, newTotpSecret, otpauthUri } from '@/lib/staff/totp'
import { openTwoStepSecret, sealTwoStepSecret, redeemSecondStep } from '@/lib/staff/twoStep'

// Two-step sign-in settings for the signed-in WLYL staff member (#620). Reachable even when two-step sign-in is
// required and not yet on, so they can turn it on.
const session = () => getPlatformSession(undefined, { forTwoStepSetup: true })

type Row = { email: string; two_step_enabled_at: string | null; recovery_left: number | null; two_step_pending: string | null }
const load = async (id: number) => (await pool.query<Row>(
  `SELECT email, two_step_enabled_at, jsonb_array_length(COALESCE(two_step_recovery, '[]'::jsonb)) AS recovery_left, two_step_pending
   FROM users WHERE id = $1 AND role = 'platform_admin'`, [id])).rows[0]

export async function GET() {
  const s = await session()
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const u = await load(s.userId)
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ on: !!u.two_step_enabled_at, since: u.two_step_enabled_at, recoveryLeft: u.recovery_left ?? 0, required: platformTwoStepRequired() })
}

// POST { action: 'start' } → a new secret and QR code (not on until confirmed)
// POST { action: 'confirm', code } → turns it on, returns recovery codes once
// POST { action: 'new_codes', code } → replaces the recovery codes
// POST { action: 'off', code } → turns it off (not allowed while it is required for everyone)
export async function POST(req: NextRequest) {
  try {
    const s = await session()
    if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const { action, code } = await req.json().catch(() => ({}))
    const u = await load(s.userId)
    if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (action !== 'start' && !await checkAuthRateLimit(req, 'two-step-settings', String(s.userId), LOGIN_LIMIT)) {
      return NextResponse.json({ error: 'Too many wrong codes. Try again in 15 minutes.' }, { status: 429 })
    }

    if (action === 'start') {
      if (u.two_step_enabled_at) return NextResponse.json({ error: 'Two-step sign-in is already on.' }, { status: 409 })
      const secret = newTotpSecret()
      await pool.query(`UPDATE users SET two_step_pending = $2 WHERE id = $1`, [s.userId, sealTwoStepSecret(secret)])
      const uri = otpauthUri(u.email, secret)
      return NextResponse.json({ secret: secret.match(/.{1,4}/g)!.join(' '), uri, qr: await QRCode.toDataURL(uri, { width: 220, margin: 1 }) })
    }

    if (action === 'confirm') {
      if (u.two_step_enabled_at) return NextResponse.json({ error: 'Two-step sign-in is already on.' }, { status: 409 })
      if (!u.two_step_pending) return NextResponse.json({ error: 'Start again to get a new QR code.' }, { status: 400 })
      const secret = openTwoStepSecret(u.two_step_pending)
      const step = typeof code === 'string' ? checkTotp(secret, code, Date.now()) : null
      if (step === null) return NextResponse.json({ error: 'That code is not right. Check the time on your phone and try the newest code.' }, { status: 400 })
      const codes = newRecoveryCodes()
      const { rowCount } = await pool.query(
        `UPDATE users SET two_step_secret = two_step_pending, two_step_pending = NULL, two_step_enabled_at = NOW(),
           two_step_last_step = $2, two_step_recovery = $3::jsonb
         WHERE id = $1 AND two_step_enabled_at IS NULL AND two_step_pending = $4`,
        [s.userId, step, JSON.stringify(codes.map(hashRecoveryCode)), u.two_step_pending])
      if (!rowCount) return NextResponse.json({ error: 'Start again to get a new QR code.' }, { status: 409 })
      await auditStaff(s, 'two_step_on', 'user', s.userId, u.email)
      return NextResponse.json({ on: true, recoveryCodes: codes })
    }

    if (action === 'new_codes' || action === 'off') {
      if (!u.two_step_enabled_at) return NextResponse.json({ error: 'Two-step sign-in is off.' }, { status: 400 })
      if (action === 'off' && platformTwoStepRequired()) return NextResponse.json({ error: 'Two-step sign-in is required for all WLYL staff.' }, { status: 400 })
      if (!await redeemSecondStep(s.userId, code)) return NextResponse.json({ error: 'That code is not right.' }, { status: 400 })
      if (action === 'off') {
        await pool.query(
          `UPDATE users SET two_step_secret = NULL, two_step_pending = NULL, two_step_enabled_at = NULL, two_step_recovery = NULL,
             two_step_last_step = NULL WHERE id = $1`, [s.userId])
        await auditStaff(s, 'two_step_off', 'user', s.userId, u.email)
        return NextResponse.json({ on: false })
      }
      const codes = newRecoveryCodes()
      await pool.query(`UPDATE users SET two_step_recovery = $2::jsonb WHERE id = $1`, [s.userId, JSON.stringify(codes.map(hashRecoveryCode))])
      await auditStaff(s, 'two_step_new_codes', 'user', s.userId, u.email)
      return NextResponse.json({ on: true, recoveryCodes: codes })
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    console.error('[platform/me/two-step]', error)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
