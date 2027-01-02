import { NextRequest, NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { createTemplate, listTemplates } from '@/lib/whatsappCredits/templates'
import { firstError, templateSchema } from '@/lib/whatsappCredits/validation'

const NEED = ['pricing', 'content'] as const

// GET /api/platform/whatsapp/templates — WLYL's WhatsApp template library and schools' requests (#696).
export async function GET() {
  const session = await requirePlatformAdmin(NEED)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ templates: await listTemplates() }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[platform/whatsapp/templates GET]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// POST /api/platform/whatsapp/templates — a new library template, as a draft until it is sent to Meta.
export async function POST(req: NextRequest) {
  const session = await requirePlatformAdmin(NEED)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = templateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ template: await createTemplate(parsed.data, session.displayName ?? `staff #${session.userId}`) })
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[platform/whatsapp/templates POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
