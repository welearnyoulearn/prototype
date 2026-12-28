import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { checkAuthRateLimit, LOGIN_LIMIT } from '@/lib/authRateLimit'
import { acceptInvite, startSession } from '@/lib/experts/auth'

// POST /api/expert/auth/set-password — Experts (#666): an expert opens their invite link and sets a password.
// Who can call: anyone holding a valid, unexpired invite token (7 days); rate limited.
const body = z.object({
  token: z.string().min(20).max(100),
  password: z.string().min(10, 'Use at least 10 characters.').max(200),
})

export async function POST(req: NextRequest) {
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  try {
    if (!await checkAuthRateLimit(req, 'expert-invite', parsed.data.token.slice(0, 16), LOGIN_LIMIT)) {
      return NextResponse.json({ error: 'Too many tries. Please wait 15 minutes.' }, { status: 429 })
    }
    const id = await acceptInvite(pool, parsed.data.token, parsed.data.password)
    if (!id) return NextResponse.json({ error: 'This invite link has expired or was already used. Ask WLYL for a new one.' }, { status: 400 })
    await startSession(pool, id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[expert/auth/set-password]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
