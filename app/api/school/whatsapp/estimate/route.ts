import { NextRequest, NextResponse } from 'next/server'
import { requireSchoolPermission } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { estimateSend } from '@/lib/whatsappCredits/campaigns'
import { firstError, sendSchema } from '@/lib/whatsappCredits/validation'

// POST /api/school/whatsapp/estimate — how many people a send reaches, what it costs in credits and how it reads (#696).
// Takes nothing: the school presses Send separately.
export async function POST(req: NextRequest) {
  const session = await requireSchoolPermission('notices')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = sendSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(await estimateSend(session.schoolId, parsed.data))
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[school/whatsapp/estimate]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
