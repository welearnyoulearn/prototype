import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { CreditError } from '@/lib/whatsappCredits/store'
import { deleteTemplate, setTemplateActive, updateTemplate } from '@/lib/whatsappCredits/templates'
import { firstError, templateSchema } from '@/lib/whatsappCredits/validation'

const NEED = ['pricing', 'content'] as const
const paramsSchema = z.object({ templateId: z.coerce.number().int().positive() })

function failed(err: unknown, where: string) {
  if (err instanceof CreditError) return NextResponse.json({ error: err.message }, { status: err.status })
  console.error(`[platform/whatsapp/templates ${where}]`, err)
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
}

// PUT /api/platform/whatsapp/templates/[templateId] — change a template Meta hasn't approved yet (#696).
export async function PUT(req: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  const session = await requirePlatformAdmin(NEED)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid template' }, { status: 400 })
  const parsed = templateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try { return NextResponse.json({ template: await updateTemplate(p.data.templateId, parsed.data) }) } catch (err) { return failed(err, 'PUT') }
}

const activeSchema = z.object({ active: z.boolean() })

// PATCH — switch a template on or off for schools.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  const session = await requirePlatformAdmin(NEED)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid template' }, { status: 400 })
  const parsed = activeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstError(parsed.error) }, { status: 400 })
  try { return NextResponse.json({ template: await setTemplateActive(p.data.templateId, parsed.data.active) }) } catch (err) { return failed(err, 'PATCH') }
}

// DELETE — a draft or request that never went to Meta.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  const session = await requirePlatformAdmin(NEED)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid template' }, { status: 400 })
  try { await deleteTemplate(p.data.templateId); return NextResponse.json({ ok: true }) } catch (err) { return failed(err, 'DELETE') }
}
