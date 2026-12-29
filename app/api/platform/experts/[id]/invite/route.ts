import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { newInvite } from '@/lib/experts/admin'
import { appUrl, fail, idParam, noStore } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// POST /api/platform/experts/[id]/invite — Experts (#666): a new one-time link for the expert to set their password
// (the old one stops working). Who can call: WLYL staff with the experts permission.
export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin('experts')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const token = await newInvite(pool, id.data)
    await auditStaff(session, 'expert_invite', 'expert', id.data, `Expert ${id.data}`)
    return NextResponse.json({ inviteUrl: `${appUrl()}/expert/set-password?token=${token}` }, { headers: noStore })
  } catch (err) { return fail('platform/experts invite', err) }
}
