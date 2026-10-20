import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { listTemplates } from '@/lib/whatsappCampaigns'
import { TEMPLATE_FOOTER, isTemplateAdminConfigured, submitTemplate, syncTemplates } from '@/lib/whatsappTemplateAdmin'

// GET /api/platform/whatsapp/templates — the whole library with Meta review status and category.
export async function GET() {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ templates: await listTemplates(), footer: TEMPLATE_FOOTER, metaConnected: isTemplateAdminConfigured() })
  } catch (err) {
    console.error('[API] platform/whatsapp/templates', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit'), key: z.string().min(1).max(40) }).strict(),
  z.object({ action: z.literal('sync') }).strict(),
  // Manual record of Meta's decision (e.g. a template created in WhatsApp Manager), or switching one off.
  z.object({
    action: z.literal('set'), key: z.string().min(1).max(40),
    status: z.enum(['not_submitted', 'pending', 'approved', 'rejected', 'disabled']),
    category: z.enum(['utility', 'marketing']).optional(),
  }).strict(),
])

// POST /api/platform/whatsapp/templates — submit to Meta, sync from Meta, or set a status by hand.
export async function POST(req: NextRequest) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = actionSchema.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const by = session.displayName ?? `platform admin #${session.userId}`
  const b = body.data
  try {
    if (b.action === 'submit') return NextResponse.json(await submitTemplate(b.key, by))
    if (b.action === 'sync') return NextResponse.json(await syncTemplates(by))
    const { rowCount } = await pool.query(
      `UPDATE whatsapp_templates SET status = $2, category = COALESCE($3, category), rejected_reason = NULL, updated_by = $4, updated_at = NOW() WHERE key = $1`,
      [b.key, b.status, b.category ?? null, by])
    if (!rowCount) return NextResponse.json({ error: 'Unknown template' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[API] platform/whatsapp/templates POST', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 502 })
  }
}
