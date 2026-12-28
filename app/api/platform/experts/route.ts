import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { addExpert, listExperts } from '@/lib/experts/admin'
import { appUrl, fail, noStore, zodError } from '@/lib/experts/http'
import { EXPERT_KINDS } from '@/lib/experts/rules'

// GET /api/platform/experts — Experts (#666): every psychologist, tutor and career counsellor (#671), with what still stops them taking bookings.
// POST /api/platform/experts — add one; the answer holds their one-time invite link (7 days) to send them.
// Who can call: WLYL staff with the experts permission.
const body = z.object({
  kind: z.enum(EXPERT_KINDS),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().regex(/^\+?\d{10,13}$/, 'Enter a 10-digit mobile number').nullable(),
  qualification: z.string().trim().max(300).nullable(),
  subjects: z.array(z.string().trim().min(1).max(40)).max(10),
  rciNumber: z.string().trim().max(40).nullable(),
})

export async function GET() {
  const session = await requirePlatformAdmin('experts')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try { return NextResponse.json({ experts: await listExperts(pool) }, { headers: noStore }) } catch (err) { return fail('platform/experts GET', err) }
}

export async function POST(req: NextRequest) {
  const session = await requirePlatformAdmin('experts')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  try {
    const { id, token } = await addExpert(pool, parsed.data)
    await auditStaff(session, 'add_expert', 'expert', id, parsed.data.name, { kind: parsed.data.kind })
    return NextResponse.json({ id, inviteUrl: `${appUrl()}/expert/set-password?token=${token}` }, { status: 201, headers: noStore })
  } catch (err) { return fail('platform/experts POST', err) }
}
