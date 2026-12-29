import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getExpertSession } from '@/lib/experts/auth'
import { acceptRules, profile, updateProfile } from '@/lib/experts/expert'
import { POLICY } from '@/lib/experts/rules'
import { fail, noStore, zodError } from '@/lib/experts/http'

// GET /api/expert/me — Experts (#666): the signed-in expert's profile, what still blocks bookings, and the rules.
// PATCH /api/expert/me — change bio, languages and default meeting link, or accept the WLYL expert rules.
// Who can call: a signed-in expert.
export async function GET() {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ ...await profile(pool, s.expertId), policy: POLICY }, { headers: noStore })
  } catch (err) { return fail('expert/me GET', err) }
}

const patch = z.union([
  z.object({ acceptRules: z.literal(true) }),
  z.object({
    bio: z.string().max(1000).nullable(),
    languages: z.array(z.string().trim().min(1).max(30)).max(8),
    defaultMeetingLink: z.string().trim().max(300).nullable(),
  }),
])

export async function PATCH(req: NextRequest) {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = patch.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    if ('acceptRules' in parsed.data) await acceptRules(pool, s.expertId)
    else await updateProfile(pool, s.expertId, parsed.data)
    return NextResponse.json(await profile(pool, s.expertId))
  } catch (err) { return fail('expert/me PATCH', err) }
}
