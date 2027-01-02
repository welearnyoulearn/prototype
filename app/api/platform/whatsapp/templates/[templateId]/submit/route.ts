import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { submitToMeta } from '@/lib/whatsappCredits/templates'

const paramsSchema = z.object({ templateId: z.coerce.number().int().positive() })

// POST /api/platform/whatsapp/templates/[templateId]/submit — sends a template to Meta for approval (#696).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  const session = await requirePlatformAdmin(['pricing', 'content'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid template' }, { status: 400 })
  try {
    return NextResponse.json({ template: await submitToMeta(p.data.templateId) })
  } catch (err) {
    if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[platform/whatsapp/templates/submit]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
