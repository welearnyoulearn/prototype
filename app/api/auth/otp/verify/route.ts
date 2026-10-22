import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ensureDB } from '@/lib/db'
import { OTP_LENGTH } from '@/lib/otpCrypto'
import { OTP_ACCOUNT_ROLES, verifyAccountOtp, type OtpAccountRole } from '@/lib/accountOtp'

const bodySchema = z.object({
  role: z.enum(OTP_ACCOUNT_ROLES as [OtpAccountRole, ...OtpAccountRole[]]),
  challengeId: z.string().uuid(),
  code: z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`),
}).strict()

// POST /api/auth/otp/verify { role, challengeId, code } — step 2: a correct code returns the portal's own
// reset page with a one-hour reset token (resetUrl), where the new password is set.
export async function POST(req: NextRequest) {
  try {
    await ensureDB()
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
    const r = await verifyAccountOtp(parsed.data.role, parsed.data.challengeId, parsed.data.code)
    if (!r.ok) return NextResponse.json({ error: r.message, reason: r.reason, attemptsLeft: r.attemptsLeft }, { status: 400 })
    return NextResponse.json({ ok: true, resetUrl: r.resetUrl })
  } catch (error) {
    console.error('[auth/otp/verify]', error)
    return NextResponse.json({ error: 'Could not verify the code. Please try again.' }, { status: 500 })
  }
}
