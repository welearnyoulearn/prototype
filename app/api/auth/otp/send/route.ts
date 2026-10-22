import { NextRequest, NextResponse, after } from 'next/server'
import { z } from 'zod'
import { ensureDB } from '@/lib/db'
import { clientIp, OTP_RESEND_COOLDOWN_SECONDS, OTP_TTL_MINUTES } from '@/lib/otp'
import { OTP_ACCOUNT_ROLES, startAccountOtp, type OtpAccountRole } from '@/lib/accountOtp'
import { checkAuthRateLimit, RECOVERY_LIMIT } from '@/lib/authRateLimit'

const bodySchema = z.object({
  role: z.enum(OTP_ACCOUNT_ROLES as [OtpAccountRole, ...OtpAccountRole[]]),
  login: z.string().trim().min(1).max(320),
}).strict()

// POST /api/auth/otp/send { role: 'student' | 'teacher' | 'staff', login } — step 1 of the WhatsApp code
// password reset (lib/accountOtp.ts). The answer is the same whether or not the login exists or has a
// WhatsApp number; the code is sent after the response. Parents use /api/parent/auth/otp/*.
export async function POST(req: NextRequest) {
  try {
    await ensureDB()
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Enter your login' }, { status: 400 })
    const { role, login } = parsed.data
    if (!await checkAuthRateLimit(req, `${role}-otp`, login, RECOVERY_LIMIT)) {
      return NextResponse.json({ error: 'Too many requests. Please try again later.', retryAfter: 3600 }, { status: 429, headers: { 'Retry-After': '3600' } })
    }
    const r = await startAccountOtp(role, login, clientIp(req))
    if (!r.ok) return NextResponse.json({ error: r.message, retryAfter: r.retryAfter }, { status: 429, headers: { 'Retry-After': String(r.retryAfter) } })
    if (r.deliver) after(() => r.deliver!().catch(err => console.error('[auth/otp/send] deliver', err)))
    return NextResponse.json({ ok: true, challengeId: r.challengeId, resendAfter: OTP_RESEND_COOLDOWN_SECONDS, expiresInMinutes: OTP_TTL_MINUTES })
  } catch (error) {
    console.error('[auth/otp/send]', error)
    return NextResponse.json({ error: 'Could not send the code. Please try again.' }, { status: 500 })
  }
}
