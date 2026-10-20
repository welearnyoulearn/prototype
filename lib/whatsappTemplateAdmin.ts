// Platform admin side of the template library: submit templates to Meta for approval and read back
// Meta's decisions. Needs WHATSAPP_WABA_ID (WhatsApp Business Account id) besides the access token.
// Templates with a picture/PDF header need a sample file uploaded through Meta's resumable upload,
// so those are created once by hand in WhatsApp Manager (same name/text) and then synced here.
import pool from './db'
import { TEMPLATE_BY_KEY } from './whatsappTemplates'
import { ensureTemplateRows } from './whatsappCampaigns'

export const TEMPLATE_FOOTER = 'Reply STOP to stop these messages'

function graph(path: string): string {
  return `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v21.0'}/${path}`
}

export function isTemplateAdminConfigured(): boolean {
  return !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_WABA_ID)
}

export async function submitTemplate(key: string, by: string): Promise<{ status: 'pending' | 'approved' | 'rejected' }> {
  const def = TEMPLATE_BY_KEY.get(key)
  if (!def) throw new Error('Unknown template')
  if (def.header !== 'none') throw new Error('Templates with a picture or PDF are created in WhatsApp Manager, then synced.')
  if (!isTemplateAdminConfigured()) throw new Error('Set WHATSAPP_WABA_ID and WHATSAPP_ACCESS_TOKEN first.')
  await ensureTemplateRows()
  const { rows: [row] } = await pool.query<{ meta_name: string; language: string; category: string }>(
    `SELECT meta_name, language, category FROM whatsapp_templates WHERE key = $1`, [key])
  const res = await fetch(graph(`${process.env.WHATSAPP_WABA_ID}/message_templates`), {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: row.meta_name, language: row.language, category: row.category.toUpperCase(),
      components: [
        { type: 'BODY', text: def.body, example: { body_text: [def.vars.map(v => v.sample)] } },
        { type: 'FOOTER', text: TEMPLATE_FOOTER },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const body = await res.json().catch(() => null) as { status?: string; category?: string; error?: { message?: string; error_user_msg?: string } } | null
  if (!res.ok) throw new Error(body?.error?.error_user_msg || body?.error?.message || `Meta HTTP ${res.status}`)
  const status = body?.status === 'APPROVED' ? 'approved' : body?.status === 'REJECTED' ? 'rejected' : 'pending'
  await pool.query(
    `UPDATE whatsapp_templates SET status = $2, category = COALESCE($3, category), updated_by = $4, updated_at = NOW() WHERE key = $1`,
    [key, status, body?.category ? (body.category.toLowerCase() === 'marketing' ? 'marketing' : 'utility') : null, by])
  return { status }
}

// Reads every template's review status and category from Meta and stores them. Meta may move a
// template to MARKETING; we then charge the marketing price for it.
export async function syncTemplates(by: string): Promise<{ updated: number; missing: string[] }> {
  if (!isTemplateAdminConfigured()) throw new Error('Set WHATSAPP_WABA_ID and WHATSAPP_ACCESS_TOKEN first.')
  await ensureTemplateRows()
  const res = await fetch(graph(`${process.env.WHATSAPP_WABA_ID}/message_templates?fields=name,status,category,rejected_reason&limit=200`), {
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(15_000),
  })
  const body = await res.json().catch(() => null) as { data?: { name: string; status: string; category: string; rejected_reason?: string }[]; error?: { message?: string } } | null
  if (!res.ok || !body?.data) throw new Error(body?.error?.message || `Meta HTTP ${res.status}`)
  const { rows } = await pool.query<{ key: string; meta_name: string }>(`SELECT key, meta_name FROM whatsapp_templates`)
  let updated = 0
  const missing: string[] = []
  for (const r of rows) {
    const m = body.data.find(d => d.name === r.meta_name)
    if (!m) { missing.push(r.meta_name); continue }
    const status = m.status === 'APPROVED' ? 'approved' : m.status === 'REJECTED' ? 'rejected' : ['PAUSED', 'DISABLED'].includes(m.status) ? 'disabled' : 'pending'
    await pool.query(
      `UPDATE whatsapp_templates SET status = $2, category = $3, rejected_reason = $4, updated_by = $5, updated_at = NOW() WHERE key = $1`,
      [r.key, status, m.category === 'MARKETING' ? 'marketing' : 'utility', status === 'rejected' ? (m.rejected_reason ?? null) : null, by])
    updated++
  }
  return { updated, missing }
}
