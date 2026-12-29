import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { checkAuthRateLimit, clearAuthRateLimit, LOGIN_LIMIT } from '@/lib/authRateLimit'
import { checkLogin, startSession } from '@/lib/experts/auth'

// POST /api/expert/auth/login — Experts (#666): a psychologist or tutor signs in to the expert portal.
// Who can call: anyone; rate limited per address and email.
const body = z.object({ email: z.string().trim().email().max(255), password: z.string().min(1).max(200) })

export async function POST(req: NextRequest) {
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter your email and password.' }, { status: 400 })
  try {
    if (!await checkAuthRateLimit(req, 'expert-login', parsed.data.email, LOGIN_LIMIT)) {
      return NextResponse.json({ error: 'Too many tries. Please wait 15 minutes.' }, { status: 429 })
    }
    const id = await checkLogin(pool, parsed.data.email, parsed.data.password)
    if (!id) return NextResponse.json({ error: 'That email and password don’t match.' }, { status: 401 })
    await clearAuthRateLimit(req, 'expert-login', parsed.data.email)
    await startSession(pool, id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[expert/auth/login]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
