// WhatsApp credits (#696): the template library. WLYL writes templates (or a school asks for one), sends them to Meta
// for approval from Platform Admin, and reads back Meta's answer. Only approved, switched-on templates reach schools.
// Meta does not allow an approved template's wording to change, so editing is only possible before it is sent.
import pool from '../db'
import { CreditError, waTablesReady } from './store'
import { fetchTemplateStatus, submitTemplate, whatsappTemplatesReady } from './meta'
import { metaTemplateName, templateProblem, type TemplateCategory, type TemplateKind, type TemplateVariable } from './rules'

export type TemplateStatus = 'requested' | 'draft' | 'submitted' | 'approved' | 'rejected' | 'paused'
export type AdminTemplate = {
  id: number; schoolId: number | null; schoolName: string | null; name: string; label: string; kind: TemplateKind; category: TemplateCategory
  language: string; header: string | null; body: string; footer: string | null; variables: TemplateVariable[]; status: TemplateStatus
  active: boolean; rejectionReason: string | null; requestedBy: string | null; updatedAt: string; approvedAt: string | null
}
type Row = {
  id: number; school_id: number | null; school_name: string | null; name: string; label: string; kind: TemplateKind; category: TemplateCategory
  language: string; header: string | null; body: string; footer: string | null; variables: TemplateVariable[]; status: TemplateStatus
  active: boolean; rejection_reason: string | null; requested_by: string | null; updated_at: Date; approved_at: Date | null
}
const COLS = `t.id, t.school_id, s.name AS school_name, t.name, t.label, t.kind, t.category, t.language, t.header, t.body, t.footer, t.variables,
  t.status, t.active, t.rejection_reason, t.requested_by, t.updated_at, t.approved_at`
const toAdmin = (r: Row): AdminTemplate => ({
  id: r.id, schoolId: r.school_id, schoolName: r.school_name, name: r.name, label: r.label, kind: r.kind, category: r.category, language: r.language,
  header: r.header, body: r.body, footer: r.footer, variables: Array.isArray(r.variables) ? r.variables : [], status: r.status, active: r.active,
  rejectionReason: r.rejection_reason, requestedBy: r.requested_by, updatedAt: r.updated_at.toISOString(), approvedAt: r.approved_at ? r.approved_at.toISOString() : null,
})

export async function listTemplates(): Promise<AdminTemplate[]> {
  await waTablesReady()
  const { rows } = await pool.query<Row>(`SELECT ${COLS} FROM wa_templates t LEFT JOIN schools s ON s.id = t.school_id
    ORDER BY CASE t.status WHEN 'requested' THEN 0 WHEN 'submitted' THEN 1 ELSE 2 END, t.school_id NULLS FIRST, t.kind, t.label`)
  return rows.map(toAdmin)
}

async function getTemplate(id: number): Promise<AdminTemplate> {
  const { rows: [r] } = await pool.query<Row>(`SELECT ${COLS} FROM wa_templates t LEFT JOIN schools s ON s.id = t.school_id WHERE t.id = $1`, [id])
  if (!r) throw new CreditError('Template not found', 404)
  return toAdmin(r)
}

export type TemplateInput = {
  label: string; kind: TemplateKind; category: TemplateCategory; language: string
  header: string | null; body: string; footer: string | null; variables: TemplateVariable[]
}

// Adds a WLYL library template as a draft. Its Meta name comes from the label and can't change later.
export async function createTemplate(input: TemplateInput, by: string): Promise<AdminTemplate> {
  await waTablesReady()
  const problem = templateProblem(input)
  if (problem) throw new CreditError(problem)
  const base = metaTemplateName(input.label)
  const { rows: [taken] } = await pool.query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM wa_templates WHERE name = $1 OR name LIKE $2`, [base, `${base}\\_%`])
  const name = Number(taken?.n ?? 0) ? `${base}_${Number(taken.n) + 1}` : base
  const { rows: [r] } = await pool.query<{ id: number }>(
    `INSERT INTO wa_templates (name, label, kind, category, language, header, body, footer, variables, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft', $10) RETURNING id`,
    [name, input.label.trim(), input.kind, input.category, input.language, input.header?.trim() || null, input.body.trim(), input.footer?.trim() || null,
     JSON.stringify(input.variables), by])
  return getTemplate(r.id)
}

// Changes a template that Meta hasn't approved yet (a draft, a school's request, or one Meta turned down).
export async function updateTemplate(id: number, input: TemplateInput): Promise<AdminTemplate> {
  await waTablesReady()
  const t = await getTemplate(id)
  if (!['draft', 'requested', 'rejected'].includes(t.status)) throw new CreditError('Meta has this template already, so its words can’t change. Make a new one instead.', 409)
  const problem = templateProblem(input)
  if (problem) throw new CreditError(problem)
  await pool.query(
    `UPDATE wa_templates SET label = $2, kind = $3, category = $4, language = $5, header = $6, body = $7, footer = $8, variables = $9,
       status = CASE WHEN status = 'rejected' THEN 'draft' ELSE status END, updated_at = NOW() WHERE id = $1`,
    [id, input.label.trim(), input.kind, input.category, input.language, input.header?.trim() || null, input.body.trim(), input.footer?.trim() || null,
     JSON.stringify(input.variables)])
  return getTemplate(id)
}

// Meta keeps a rejected name for a while, so a rejected template goes back with a fresh name.
async function freshName(t: AdminTemplate): Promise<string> {
  if (t.status !== 'rejected') return t.name
  const stem = t.name.replace(/_v\d+$/, '')
  for (let v = 2; v < 50; v++) {
    const name = `${stem}_v${v}`
    const { rowCount } = await pool.query(`SELECT 1 FROM wa_templates WHERE name = $1`, [name])
    if (!rowCount) return name
  }
  throw new CreditError('Too many versions of this template. Make a new one instead.', 409)
}

export async function submitToMeta(id: number): Promise<AdminTemplate> {
  await waTablesReady()
  if (!whatsappTemplatesReady()) throw new CreditError('Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_WABA_ID in Vercel first, then send templates to Meta from here.', 503)
  const t = await getTemplate(id)
  if (!['draft', 'requested', 'rejected'].includes(t.status)) throw new CreditError('This template is already with Meta.', 409)
  const problem = templateProblem(t)
  if (problem) throw new CreditError(problem)
  const name = await freshName(t)
  let meta: { id: string; status: string }
  try {
    meta = await submitTemplate({ name, language: t.language, category: t.category, header: t.header, body: t.body, footer: t.footer, variables: t.variables })
  } catch (err) {
    throw new CreditError(`Meta did not accept it: ${err instanceof Error ? err.message : String(err)}`, 502)
  }
  const status = meta.status === 'APPROVED' ? 'approved' : meta.status === 'REJECTED' ? 'rejected' : 'submitted'
  await pool.query(
    `UPDATE wa_templates SET name = $2, meta_template_id = $3, status = $4, rejection_reason = NULL, submitted_at = NOW(),
       approved_at = CASE WHEN $4 = 'approved' THEN NOW() ELSE NULL END, updated_at = NOW() WHERE id = $1`, [id, name, meta.id, status])
  return getTemplate(id)
}

// Reads Meta's answer for every template waiting on it (or one). Meta may also move a template to MARKETING: we follow.
export async function syncFromMeta(id?: number): Promise<{ checked: number; changed: number }> {
  await waTablesReady()
  if (!whatsappTemplatesReady()) throw new CreditError('Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_WABA_ID in Vercel first.', 503)
  const { rows } = await pool.query<{ id: number; name: string; language: string; status: TemplateStatus; category: string }>(
    `SELECT id, name, language, status, category FROM wa_templates WHERE ($1::int IS NULL AND status IN ('submitted', 'approved', 'paused')) OR id = $1`, [id ?? null])
  let changed = 0
  for (const t of rows) {
    const meta = await fetchTemplateStatus(t.name, t.language)
    if (!meta) continue
    const status: TemplateStatus = meta.status === 'APPROVED' ? 'approved' : meta.status === 'REJECTED' ? 'rejected'
      : meta.status === 'PAUSED' || meta.status === 'DISABLED' ? 'paused' : 'submitted'
    const category = meta.category === 'MARKETING' || meta.category === 'UTILITY' ? meta.category : t.category
    if (status !== t.status || category !== t.category) {
      changed++
      await pool.query(
        `UPDATE wa_templates SET status = $2, category = $3, rejection_reason = $4, meta_template_id = $5,
           approved_at = CASE WHEN $2 = 'approved' THEN COALESCE(approved_at, NOW()) ELSE approved_at END, updated_at = NOW() WHERE id = $1`,
        [t.id, status, category, meta.reason, meta.id])
    }
  }
  return { checked: rows.length, changed }
}

export async function setTemplateActive(id: number, active: boolean): Promise<AdminTemplate> {
  await waTablesReady()
  await getTemplate(id)
  await pool.query(`UPDATE wa_templates SET active = $2, updated_at = NOW() WHERE id = $1`, [id, active])
  return getTemplate(id)
}

// A draft or a school's request that never went to Meta can be deleted.
export async function deleteTemplate(id: number): Promise<void> {
  await waTablesReady()
  const t = await getTemplate(id)
  if (!['draft', 'requested', 'rejected'].includes(t.status)) throw new CreditError('Meta has this template, so switch it off instead of deleting it.', 409)
  await pool.query(`DELETE FROM wa_templates WHERE id = $1`, [id])
}

// Turns down a school's request without sending it to Meta. The school sees the reason and can ask again.
export async function declineRequest(id: number, reason: string): Promise<AdminTemplate> {
  await waTablesReady()
  const t = await getTemplate(id)
  if (t.schoolId === null || t.status !== 'requested') throw new CreditError('Only a school’s request that hasn’t gone to Meta can be turned down.', 409)
  await pool.query(`UPDATE wa_templates SET status = 'rejected', rejection_reason = $2, updated_at = NOW() WHERE id = $1`, [id, reason.trim()])
  return getTemplate(id)
}

// ── A school asking for its own template ────────────────────────────────────

export type SchoolRequest = { id: number; label: string; body: string; status: TemplateStatus; rejectionReason: string | null; at: string }

export async function schoolRequests(schoolId: number): Promise<SchoolRequest[]> {
  await waTablesReady()
  const { rows } = await pool.query<{ id: number; label: string; body: string; status: TemplateStatus; rejection_reason: string | null; created_at: Date }>(
    `SELECT id, label, body, status, rejection_reason, created_at FROM wa_templates WHERE school_id = $1 ORDER BY id DESC LIMIT 30`, [schoolId])
  return rows.map(r => ({ id: r.id, label: r.label, body: r.body, status: r.status, rejectionReason: r.rejection_reason, at: r.created_at.toISOString() }))
}

const MAX_OPEN_REQUESTS = 5

// The school writes the message it wants with blanks; WLYL checks it and sends it to Meta. Costs nothing until used.
export async function requestTemplate(schoolId: number, input: TemplateInput, by: string): Promise<SchoolRequest> {
  await waTablesReady()
  const problem = templateProblem(input)
  if (problem) throw new CreditError(problem)
  const { rows: [open] } = await pool.query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM wa_templates WHERE school_id = $1 AND status IN ('requested', 'draft', 'submitted')`, [schoolId])
  if (Number(open?.n ?? 0) >= MAX_OPEN_REQUESTS) throw new CreditError(`You have ${MAX_OPEN_REQUESTS} requests waiting already. WLYL will get to them soon.`, 409)
  const base = metaTemplateName(input.label, `s${schoolId}`)
  const { rows: [taken] } = await pool.query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM wa_templates WHERE name = $1 OR name LIKE $2`, [base, `${base}\\_%`])
  const name = Number(taken?.n ?? 0) ? `${base}_${Number(taken.n) + 1}` : base
  const { rows: [r] } = await pool.query<{ id: number; created_at: Date }>(
    `INSERT INTO wa_templates (school_id, name, label, kind, category, language, header, body, footer, variables, status, requested_by, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'requested', $11, $11) RETURNING id, created_at`,
    [schoolId, name, input.label.trim(), input.kind, input.category, input.language, input.header?.trim() || null, input.body.trim(),
     input.footer?.trim() || null, JSON.stringify(input.variables), by])
  return { id: r.id, label: input.label.trim(), body: input.body.trim(), status: 'requested', rejectionReason: null, at: r.created_at.toISOString() }
}
