import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { declineRequest } from '@/lib/whatsappCredits/templates'

const paramsSchema = z.object({ templateId: z.coerce.number().int().positive() })
const bodySchema = z.object({ reason: z.string().trim().min(3, 'Say why, so the school can fix it.').max(300) })

// POST /api/platform/whatsapp/templates/[templateId]/decline — turns down a school's template request with a reason (#696).
export async function POST(req: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  const session = await requirePlatformAdmin(['pricing', 'content'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid template' }, { status: 400 })
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  try {
    return NextResponse.json({ template: await declineRequest(p.data.templateId, parsed.data.reason) })
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[platform/whatsapp/templates/decline]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
