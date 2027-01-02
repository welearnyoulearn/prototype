import { NextRequest, NextResponse } from 'next/server'
import { requireSchoolPermission } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { requestTemplate } from '@/lib/whatsappCredits/templates'
import { firstError, templateSchema } from '@/lib/whatsappCredits/validation'

// POST /api/school/whatsapp/requests — the school asks for a message layout of its own (#696). WLYL checks it and sends
// it to Meta for approval; once approved it shows with the school's other templates.
export async function POST(req: NextRequest) {
  const session = await requireSchoolPermission('notices')
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = templateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ request: await requestTemplate(session.schoolId, parsed.data, session.displayName ?? `user #${session.userId}`) })
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[school/whatsapp/requests]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
