// WhatsApp composer: a school sends a library template to parents / students / teachers.
//
// Money rules (custom messages need credit, unlike system messages):
//   • A campaign is accepted only if the school's AVAILABLE credit covers all of it:
//       available = balance − what its other unfinished campaigns still need
//     checked under the wallet row lock, so two campaigns started at once can't both spend the same rupees.
//   • Each message is charged when Meta accepts it (lib/whatsapp.ts) and refunded if Meta later reports
//     it failed (webhook). If the balance can't cover the next message (e.g. password messages used it
//     up meanwhile), the campaign PAUSES; a recharge resumes it.
//
// Sending runs in batches: right after the campaign is created (after()), whenever its status is
// polled, and from the safety-net cron. Each recipient row is claimed with SKIP LOCKED, so parallel
// runs never send the same message twice.
import type { PoolClient } from 'pg'
import pool from './db'
import { schoolHasFeature } from './auth'
import { computeRecipients } from './announcementAudience'
import { normaliseAudience, normaliseClasses, type TargetClass } from './announcements'
import { getRates, isWhatsappInPlan, ensureMonthlyGrant } from './whatsappWallet'
import { normalisePhone, sendTemplateMessage, sendWhatsappText } from './whatsapp'
import { escapeHtml, sendMail } from './email'
import {
  TEMPLATE_LIBRARY, TEMPLATE_BY_KEY, fillTemplate, missingInputs,
  type TemplateCategory, type TemplateDef, type TemplateHeader, type TemplateStatus,
} from './whatsappTemplates'

export const MAX_RECIPIENTS = 5000
export const MAX_CAMPAIGNS_PER_DAY = 10
const BATCH = 25
const STUCK_MINUTES = 10
const r2 = (n: number) => Math.round(n * 100) / 100

export class CampaignError extends Error {
  constructor(message: string, readonly status = 400, readonly code?: string) { super(message) }
}

// ─── Template library ───────────────────────────────────────────────────────

let seeded: Promise<void> | null = null
export function ensureTemplateRows(): Promise<void> {
  seeded ??= (async () => {
    for (const t of TEMPLATE_LIBRARY) {
      await pool.query(
        `INSERT INTO whatsapp_templates (key, meta_name, category) VALUES ($1,$2,$3) ON CONFLICT (key) DO NOTHING`,
        [t.key, t.metaName, t.category])
    }
  })().catch(err => { seeded = null; throw err })
  return seeded
}

export type LibraryTemplate = {
  key: string; metaName: string; language: string; title: string; description: string
  header: TemplateHeader; category: TemplateCategory; status: TemplateStatus; rejectedReason: string | null
  body: string; price: number
  vars: { key: string; label: string; source: 'school' | 'recipient' | 'input'; maxLength: number; placeholder?: string; sample: string }[]
}

export async function listTemplates(): Promise<LibraryTemplate[]> {
  await ensureTemplateRows()
  const [{ rows }, rates] = await Promise.all([
    pool.query<{ key: string; meta_name: string; language: string; category: TemplateCategory; status: TemplateStatus; rejected_reason: string | null }>(
      `SELECT key, meta_name, language, category, status, rejected_reason FROM whatsapp_templates`),
    getRates(),
  ])
  const byKey = new Map(rows.map(r => [r.key, r]))
  return TEMPLATE_LIBRARY.filter(t => byKey.has(t.key)).sort((a, b) => a.sortOrder - b.sortOrder).map(t => {
    const r = byKey.get(t.key)!
    return {
      key: t.key, metaName: r.meta_name, language: r.language, title: t.title, description: t.description,
      header: t.header, category: r.category, status: r.status, rejectedReason: r.rejected_reason,
      body: t.body, price: rates[r.category].price, vars: t.vars,
    }
  })
}

async function templateForSend(key: string): Promise<{ def: TemplateDef; row: LibraryTemplate }> {
  const def = TEMPLATE_BY_KEY.get(key)
  const row = (await listTemplates()).find(t => t.key === key)
  if (!def || !row) throw new CampaignError('Unknown template', 404)
  if (row.status !== 'approved') throw new CampaignError('This template is not available yet.', 409, 'template_not_approved')
  return { def, row }
}

// ─── Recipients ─────────────────────────────────────────────────────────────

export type Audience = { audience: string; classes: TargetClass[] | null }
type Recipient = { role: 'teacher' | 'student' | 'parent'; refId: number; name: string; phone: string }
export type RecipientPlan = { send: Recipient[]; noPhone: number; optedOut: number; duplicates: number; total: number }

// Everyone the audience reaches, with a usable WhatsApp number, each number once, minus opt-outs.
export async function planRecipients(schoolId: number, a: Audience): Promise<RecipientPlan> {
  const people = await computeRecipients(schoolId, normaliseAudience(a.audience), normaliseClasses(a.classes))
  const ids = { teacher: people.teachers.map(p => p.id), student: people.students.map(p => p.id), parent: people.parents.map(p => p.id) }
  const [teachers, students, parents, optouts] = await Promise.all([
    ids.teacher.length ? pool.query<{ id: number; name: string; phone: string | null }>(`SELECT id, name, phone FROM teachers WHERE id = ANY($1::int[]) AND school_id = $2`, [ids.teacher, schoolId]) : { rows: [] },
    ids.student.length ? pool.query<{ id: number; name: string; phone: string | null }>(`SELECT id, name, phone FROM students WHERE id = ANY($1::int[]) AND school_id = $2`, [ids.student, schoolId]) : { rows: [] },
    ids.parent.length ? pool.query<{ id: number; name: string; phone: string | null }>(`SELECT id, name, phone FROM parents WHERE id = ANY($1::int[]) AND school_id = $2`, [ids.parent, schoolId]) : { rows: [] },
    pool.query<{ phone: string }>(`SELECT phone FROM whatsapp_optouts`),
  ])
  const optedOut = new Set(optouts.rows.map(o => o.phone))
  const plan: RecipientPlan = { send: [], noPhone: 0, optedOut: 0, duplicates: 0, total: 0 }
  const seen = new Set<string>()
  // Parents first: a parent who is also a teacher gets one message, addressed as the parent.
  const all: [Recipient['role'], { id: number; name: string; phone: string | null }[]][] = [['parent', parents.rows], ['teacher', teachers.rows], ['student', students.rows]]
  for (const [role, rows] of all) {
    for (const r of rows) {
      plan.total++
      const phone = r.phone ? normalisePhone(r.phone) : null
      if (!phone || !/^(91[6-9]\d{9}|(?!91)\d{11,15})$/.test(phone)) { plan.noPhone++; continue }
      if (seen.has(phone)) { plan.duplicates++; continue }
      seen.add(phone)
      if (optedOut.has(phone)) { plan.optedOut++; continue }
      plan.send.push({ role, refId: r.id, name: r.name, phone })
    }
  }
  return plan
}

// ─── Credit ─────────────────────────────────────────────────────────────────

// Credit still needed by a school's unfinished campaigns (messages not yet sent × their price).
async function committedCredit(db: Pick<PoolClient, 'query'>, schoolId: number, exceptCampaignId?: number): Promise<number> {
  const { rows: [r] } = await db.query<{ amt: string }>(
    `SELECT COALESCE(SUM(c.price), 0) AS amt
       FROM whatsapp_campaign_recipients cr JOIN whatsapp_campaigns c ON c.id = cr.campaign_id
      WHERE c.school_id = $1 AND c.status IN ('sending', 'paused') AND cr.status IN ('pending', 'sending')
        AND ($2::int IS NULL OR c.id <> $2)`,
    [schoolId, exceptCampaignId ?? null])
  return Number(r.amt)
}

export type Preview = {
  template: string; text: string; recipients: RecipientPlan & { send: never[] }; sendCount: number
  price: number; cost: number; balance: number; available: number; canSend: boolean
  blocker: null | 'not_in_plan' | 'feature_off' | 'no_recipients' | 'too_many' | 'no_credit' | 'insufficient_credit' | 'missing_inputs' | 'missing_media' | 'daily_limit'
  missing: string[]
}

type ComposeInput = { templateKey: string; inputs: Record<string, string>; audience: string; classes: TargetClass[] | null; mediaId?: string | null }

async function schoolName(schoolId: number): Promise<string> {
  const { rows: [s] } = await pool.query<{ name: string }>(`SELECT name FROM schools WHERE id = $1`, [schoolId])
  if (!s) throw new CampaignError('School not found', 404)
  return s.name
}

export async function previewCampaign(schoolId: number, input: ComposeInput): Promise<Preview> {
  const { def, row } = await templateForSend(input.templateKey)
  await ensureMonthlyGrant(schoolId)
  const [name, plan, inPlan, featureOn, balanceRow, committed, today] = await Promise.all([
    schoolName(schoolId),
    planRecipients(schoolId, input),
    isWhatsappInPlan(schoolId),
    schoolHasFeature(schoolId, 'whatsapp'),
    pool.query<{ balance: string }>(`SELECT balance FROM whatsapp_wallets WHERE school_id = $1`, [schoolId]),
    committedCredit(pool, schoolId),
    pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM whatsapp_campaigns WHERE school_id = $1 AND created_at > NOW() - INTERVAL '24 hours'`, [schoolId]),
  ])
  const first = plan.send[0]
  const { text } = fillTemplate(def, { school: name, recipient: first?.name ?? 'Ramesh', inputs: input.inputs })
  const balance = r2(Number(balanceRow.rows[0]?.balance ?? 0))
  const available = r2(balance - committed)
  const cost = r2(plan.send.length * row.price)
  const missing = missingInputs(def, input.inputs)
  const blocker: Preview['blocker'] =
    !inPlan ? 'not_in_plan'
    : !featureOn ? 'feature_off'
    : missing.length > 0 ? 'missing_inputs'
    : def.header !== 'none' && !input.mediaId ? 'missing_media'
    : plan.send.length === 0 ? 'no_recipients'
    : plan.send.length > MAX_RECIPIENTS ? 'too_many'
    : today.rows[0].n >= MAX_CAMPAIGNS_PER_DAY ? 'daily_limit'
    : available <= 0 ? 'no_credit'
    : available < cost ? 'insufficient_credit'
    : null
  const { send: _send, ...counts } = plan
  void _send
  return {
    template: def.title, text, recipients: { ...counts, send: [] }, sendCount: plan.send.length,
    price: row.price, cost, balance, available, canSend: blocker === null, blocker, missing,
  }
}

export const BLOCKER_MESSAGE: Record<NonNullable<Preview['blocker']>, string> = {
  not_in_plan: 'WhatsApp is turned off for your school. Contact WLYL to turn it on.',
  feature_off: 'WhatsApp is switched off for your school.',
  missing_inputs: 'Fill in every field of the message.',
  missing_media: 'Attach the picture or PDF for this template.',
  no_recipients: 'Nobody in this audience has a WhatsApp number on record.',
  too_many: `One message can go to at most ${MAX_RECIPIENTS.toLocaleString('en-IN')} people. Narrow the audience.`,
  daily_limit: `You can send at most ${MAX_CAMPAIGNS_PER_DAY} messages a day.`,
  no_credit: 'You have no WhatsApp credit. Recharge to send messages.',
  insufficient_credit: 'Not enough WhatsApp credit for this many messages. Recharge or narrow the audience.',
}

export async function createCampaign(schoolId: number, input: ComposeInput & { mediaName?: string | null }, by: { userId: number; name: string | null }): Promise<{ id: number; sendCount: number; cost: number }> {
  const { def, row } = await templateForSend(input.templateKey)
  // Re-run every check the preview showed (the page may be stale).
  const preview = await previewCampaign(schoolId, input)
  if (!preview.canSend) throw new CampaignError(BLOCKER_MESSAGE[preview.blocker!], preview.blocker === 'no_credit' || preview.blocker === 'insufficient_credit' ? 402 : 400, preview.blocker!)
  const plan = await planRecipients(schoolId, input)
  const cost = r2(plan.send.length * row.price)
  const inputs = Object.fromEntries(def.vars.filter(v => v.source === 'input').map(v => [v.key, String(input.inputs[v.key] ?? '')]))

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`INSERT INTO whatsapp_wallets (school_id) VALUES ($1) ON CONFLICT (school_id) DO NOTHING`, [schoolId])
    // The wallet lock serialises every credit decision for this school.
    const { rows: [w] } = await client.query<{ balance: string }>(`SELECT balance FROM whatsapp_wallets WHERE school_id = $1 FOR UPDATE`, [schoolId])
    const available = r2(Number(w.balance) - await committedCredit(client, schoolId))
    if (available < cost || available <= 0) {
      throw new CampaignError(BLOCKER_MESSAGE[available <= 0 ? 'no_credit' : 'insufficient_credit'], 402, available <= 0 ? 'no_credit' : 'insufficient_credit')
    }
    const { rows: [c] } = await client.query<{ id: number }>(
      `INSERT INTO whatsapp_campaigns (school_id, template_key, category, price, inputs, audience, classes, media_id, media_name, total, created_by_user_id, created_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [schoolId, def.key, row.category, row.price, JSON.stringify(inputs), normaliseAudience(input.audience),
       input.classes ? JSON.stringify(normaliseClasses(input.classes)) : null, input.mediaId ?? null, input.mediaName ?? null,
       plan.send.length, by.userId, by.name])
    // One multi-row insert per 500 recipients.
    for (let i = 0; i < plan.send.length; i += 500) {
      const chunk = plan.send.slice(i, i + 500)
      const values: unknown[] = []
      const tuples = chunk.map((r, j) => {
        values.push(c.id, r.role, r.refId, r.name, r.phone)
        const b = j * 5
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5})`
      })
      await client.query(`INSERT INTO whatsapp_campaign_recipients (campaign_id, role, ref_id, name, phone) VALUES ${tuples.join(',')}`, values)
    }
    await client.query('COMMIT')
    return { id: c.id, sendCount: plan.send.length, cost }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

// ─── Sending ────────────────────────────────────────────────────────────────

type ClaimedRow = { id: number; campaign_id: number; name: string | null; phone: string }
type CampaignRow = { id: number; school_id: number; template_key: string; category: TemplateCategory; price: string; inputs: Record<string, string>; media_id: string | null; media_name: string | null; status: string }

// Sends pending messages until there is nothing left or the time budget runs out. Returns how many
// recipients it processed. Safe to run in parallel with itself.
export async function drainCampaigns(opts: { schoolId?: number; campaignId?: number; maxMs?: number } = {}): Promise<number> {
  const deadline = Date.now() + (opts.maxMs ?? 40_000)
  // A run that died mid-send leaves rows in 'sending'; give them back unless a message was recorded.
  await pool.query(
    `UPDATE whatsapp_campaign_recipients SET status = 'pending'
      WHERE status = 'sending' AND message_id IS NULL AND attempted_at < NOW() - make_interval(mins => $1)`, [STUCK_MINUTES])
  let processed = 0
  const names = new Map<number, string>()
  const templates = new Map((await listTemplates()).map(t => [t.key, t]))
  while (Date.now() < deadline) {
    const { rows: batch } = await pool.query<ClaimedRow>(
      `UPDATE whatsapp_campaign_recipients SET status = 'sending', attempted_at = NOW()
        WHERE id IN (
          SELECT cr.id FROM whatsapp_campaign_recipients cr JOIN whatsapp_campaigns c ON c.id = cr.campaign_id
           JOIN schools s ON s.id = c.school_id AND COALESCE(s.status, 'active') = 'active' AND s.deleted_at IS NULL
           WHERE cr.status = 'pending' AND c.status = 'sending'
             AND ($1::int IS NULL OR c.school_id = $1) AND ($2::int IS NULL OR c.id = $2)
           ORDER BY cr.id LIMIT $3 FOR UPDATE OF cr SKIP LOCKED)
        RETURNING id, campaign_id, name, phone`,
      [opts.schoolId ?? null, opts.campaignId ?? null, BATCH])
    if (batch.length === 0) break
    const campaigns = new Map<number, CampaignRow>()
    for (const id of new Set(batch.map(b => b.campaign_id))) {
      const { rows: [c] } = await pool.query<CampaignRow>(
        `SELECT id, school_id, template_key, category, price, inputs, media_id, media_name, status FROM whatsapp_campaigns WHERE id = $1`, [id])
      campaigns.set(id, c)
    }
    for (const r of batch) {
      const c = campaigns.get(r.campaign_id)!
      if (c.status !== 'sending') { await release(r.id); continue }
      const sent = await sendOne(c, r, templates, names)
      if (sent === 'paused') { c.status = 'paused'; continue }
      processed++
      if (Date.now() >= deadline) break
    }
    // Anything claimed but not reached (deadline / paused) goes back to pending.
    await pool.query(`UPDATE whatsapp_campaign_recipients SET status = 'pending' WHERE id = ANY($1::int[]) AND status = 'sending' AND message_id IS NULL`, [batch.map(b => b.id)])
    for (const c of campaigns.values()) await finishIfDone(c.id)
  }
  return processed
}

async function release(recipientId: number) {
  await pool.query(`UPDATE whatsapp_campaign_recipients SET status = 'pending' WHERE id = $1 AND status = 'sending'`, [recipientId])
}

async function sendOne(c: CampaignRow, r: ClaimedRow, templates: Map<string, LibraryTemplate>, names: Map<number, string>): Promise<'sent' | 'failed' | 'skipped' | 'paused'> {
  const price = Number(c.price)
  const { rows: [w] } = await pool.query<{ balance: string }>(`SELECT balance FROM whatsapp_wallets WHERE school_id = $1`, [c.school_id])
  if (Number(w?.balance ?? 0) < price) {
    await pool.query(`UPDATE whatsapp_campaigns SET status = 'paused', pause_reason = 'no_credit', updated_at = NOW() WHERE id = $1 AND status = 'sending'`, [c.id])
    await release(r.id)
    return 'paused'
  }
  const { rows: [opt] } = await pool.query(`SELECT 1 FROM whatsapp_optouts WHERE phone = $1`, [r.phone])
  if (opt) {
    await pool.query(`UPDATE whatsapp_campaign_recipients SET status = 'skipped', skip_reason = 'opted_out' WHERE id = $1`, [r.id])
    return 'skipped'
  }
  const t = templates.get(c.template_key)
  const def = TEMPLATE_BY_KEY.get(c.template_key)
  if (!t || !def || t.status !== 'approved') {
    await pool.query(`UPDATE whatsapp_campaign_recipients SET status = 'skipped', skip_reason = 'template_unavailable' WHERE id = $1`, [r.id])
    return 'skipped'
  }
  if (!names.has(c.school_id)) names.set(c.school_id, await schoolName(c.school_id))
  const { params } = fillTemplate(def, { school: names.get(c.school_id)!, recipient: r.name ?? 'Parent', inputs: c.inputs })
  const out = await sendTemplateMessage({
    schoolId: c.school_id, campaignId: c.id, to: r.phone, recipientName: r.name, metaName: t.metaName, language: t.language,
    category: c.category, messageType: `campaign:${c.template_key}`, bodyParams: params,
    header: def.header !== 'none' && c.media_id ? { type: def.header, mediaId: c.media_id, filename: c.media_name } : undefined,
  })
  const status = out.status === 'sent' ? 'sent' : out.status === 'queued' ? 'skipped' : 'failed'
  await pool.query(
    `UPDATE whatsapp_campaign_recipients SET status = $2, message_id = $3, skip_reason = $4 WHERE id = $1`,
    [r.id, status, out.messageId, out.status === 'queued' ? 'whatsapp_not_configured' : out.status === 'failed' ? (out.failureReason ?? 'failed').slice(0, 40) : null])
  return status
}

async function finishIfDone(campaignId: number) {
  await pool.query(
    `UPDATE whatsapp_campaigns SET status = 'done', finished_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND status = 'sending'
        AND NOT EXISTS (SELECT 1 FROM whatsapp_campaign_recipients WHERE campaign_id = $1 AND status IN ('pending', 'sending'))`,
    [campaignId])
}

// After a recharge: restart the school's campaigns that paused for lack of credit.
export async function resumePausedCampaigns(schoolId: number): Promise<number> {
  const { rowCount } = await pool.query(
    `UPDATE whatsapp_campaigns c SET status = 'sending', pause_reason = NULL, updated_at = NOW()
      WHERE c.school_id = $1 AND c.status = 'paused' AND c.pause_reason = 'no_credit'
        AND (SELECT balance FROM whatsapp_wallets WHERE school_id = $1) >= c.price`,
    [schoolId])
  return rowCount ?? 0
}

export async function cancelCampaign(schoolId: number, campaignId: number): Promise<boolean> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rowCount } = await client.query(
      `UPDATE whatsapp_campaigns SET status = 'cancelled', finished_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND school_id = $2 AND status IN ('sending', 'paused')`, [campaignId, schoolId])
    if (rowCount) {
      await client.query(
        `UPDATE whatsapp_campaign_recipients SET status = 'skipped', skip_reason = 'cancelled' WHERE campaign_id = $1 AND status = 'pending'`, [campaignId])
    }
    await client.query('COMMIT')
    return (rowCount ?? 0) > 0
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

// ─── Reading ────────────────────────────────────────────────────────────────

export type CampaignSummary = {
  id: number; templateKey: string; title: string; status: 'sending' | 'paused' | 'done' | 'cancelled'; pauseReason: string | null
  audience: string; classes: TargetClass[] | null; total: number; price: number
  counts: { pending: number; sent: number; delivered: number; read: number; failed: number; skipped: number }
  spent: number; createdBy: string | null; createdAt: string; finishedAt: string | null; mediaName: string | null
}

export async function listCampaigns(schoolId: number, opts: { id?: number; limit?: number } = {}): Promise<CampaignSummary[]> {
  const { rows } = await pool.query<{
    id: number; template_key: string; status: CampaignSummary['status']; pause_reason: string | null; audience: string; classes: TargetClass[] | null
    total: number; price: string; created_by_name: string | null; created_at: string; finished_at: string | null; media_name: string | null
    pending: number; skipped: number; failed_r: number; sent_r: number; delivered: number; read: number; failed_m: number; spent: string
  }>(
    `SELECT c.id, c.template_key, c.status, c.pause_reason, c.audience, c.classes, c.total, c.price, c.created_by_name, c.created_at,
            c.finished_at, c.media_name,
            COUNT(cr.*) FILTER (WHERE cr.status IN ('pending', 'sending'))::int AS pending,
            COUNT(cr.*) FILTER (WHERE cr.status = 'skipped')::int AS skipped,
            COUNT(cr.*) FILTER (WHERE cr.status = 'failed')::int AS failed_r,
            COUNT(cr.*) FILTER (WHERE cr.status = 'sent')::int AS sent_r,
            COUNT(m.*) FILTER (WHERE m.status IN ('delivered', 'read'))::int AS delivered,
            COUNT(m.*) FILTER (WHERE m.status = 'read')::int AS read,
            COUNT(m.*) FILTER (WHERE cr.status = 'sent' AND m.status = 'failed')::int AS failed_m,
            COALESCE(SUM(m.charge) FILTER (WHERE m.status IN ('sent', 'delivered', 'read')), 0) AS spent
       FROM whatsapp_campaigns c
       LEFT JOIN whatsapp_campaign_recipients cr ON cr.campaign_id = c.id
       LEFT JOIN whatsapp_messages m ON m.id = cr.message_id
      WHERE c.school_id = $1 AND ($2::int IS NULL OR c.id = $2)
      GROUP BY c.id ORDER BY c.id DESC LIMIT $3`,
    [schoolId, opts.id ?? null, opts.limit ?? 30])
  return rows.map(r => ({
    id: r.id, templateKey: r.template_key, title: TEMPLATE_BY_KEY.get(r.template_key)?.title ?? r.template_key,
    status: r.status, pauseReason: r.pause_reason, audience: r.audience, classes: r.classes, total: r.total, price: Number(r.price),
    counts: {
      pending: r.pending, skipped: r.skipped,
      // A message Meta accepted and later failed counts as failed, not sent.
      failed: r.failed_r + r.failed_m, sent: r.sent_r - r.failed_m, delivered: r.delivered, read: r.read,
    },
    spent: r2(Number(r.spent)), createdBy: r.created_by_name, createdAt: r.created_at, finishedAt: r.finished_at, mediaName: r.media_name,
  }))
}

export type CampaignRecipientRow = { name: string | null; role: string; phone: string; status: string; reason: string | null; delivery: string | null }

export async function campaignRecipients(schoolId: number, campaignId: number): Promise<CampaignRecipientRow[]> {
  const { rows } = await pool.query<CampaignRecipientRow>(
    `SELECT cr.name, cr.role, '••••' || right(cr.phone, 4) AS phone, cr.status, cr.skip_reason AS reason, m.status AS delivery
       FROM whatsapp_campaign_recipients cr JOIN whatsapp_campaigns c ON c.id = cr.campaign_id
       LEFT JOIN whatsapp_messages m ON m.id = cr.message_id
      WHERE c.id = $1 AND c.school_id = $2 ORDER BY cr.id LIMIT 2000`,
    [campaignId, schoolId])
  return rows
}

// ─── Opt-outs (from the Meta webhook) ───────────────────────────────────────

const STOP_WORDS = new Set(['STOP', 'UNSUBSCRIBE', 'STOP ALL', 'OPT OUT', 'OPTOUT'])
const START_WORDS = new Set(['START', 'SUBSCRIBE', 'UNSTOP'])

export const REPLY_TEXT = {
  stop: 'You will no longer receive school notices from WLYL on WhatsApp. Login and password messages may still be sent. Reply START to receive notices again.',
  start: 'You will receive school notices from WLYL on WhatsApp again. Reply STOP to stop them.',
  other: 'This WhatsApp number only sends messages from your school and cannot read replies. Please contact your school directly. Reply STOP to stop school notices.',
  // A school's own admin / principal / accountant / correspondent writing to us (e.g. replying to WLYL's pay
  // link or invoice): they are our customer, so the message is passed to the WLYL team.
  customer: 'Thank you — the WeLearnYouLearn team has received your message and will get back to you soon.',
}

// Is this number one of our customers — a school's admin, principal, vice principal (their profile mobile),
// the school's office number, or an accountant / correspondent / principal from onboarding?
async function customerContact(phone: string): Promise<{ schoolId: number; schoolName: string; name: string | null } | null> {
  const last10 = phone.slice(-10)
  const { rows: [c] } = await pool.query<{ school_id: number; school_name: string; name: string | null }>(
    `SELECT x.school_id, s.name AS school_name, x.name FROM (
       SELECT u.school_id, COALESCE(p.full_name, u.full_name) AS name, p.phone FROM users u JOIN user_profiles p ON p.user_id = u.id
        WHERE u.role IN ('school_admin', 'principal', 'vice_principal') AND u.school_id IS NOT NULL AND COALESCE(u.status, 'active') = 'active'
       UNION ALL
       SELECT school_id, name, mobile FROM school_contacts
       UNION ALL
       SELECT id, NULL, phone FROM schools WHERE deleted_at IS NULL
     ) x JOIN schools s ON s.id = x.school_id
     WHERE x.phone IS NOT NULL AND right(regexp_replace(x.phone, '\\D', '', 'g'), 10) = $1
     LIMIT 1`, [last10])
  return c ? { schoolId: c.school_id, schoolName: c.school_name, name: c.name } : null
}

async function forwardToSupport(phone: string, text: string, who: { schoolId: number; schoolName: string; name: string | null }): Promise<void> {
  const to = process.env.LEGAL_CONTACT_EMAIL?.trim()
  if (!to) { console.warn('[whatsapp] customer reply not forwarded: LEGAL_CONTACT_EMAIL is not set', who.schoolId); return }
  const html = `<p><strong>${escapeHtml(who.name ?? 'Someone')}</strong> from <strong>${escapeHtml(who.schoolName)}</strong> (+${escapeHtml(phone)}) wrote on WhatsApp:</p>
<blockquote style="border-left:3px solid #ccc;margin:0;padding:4px 12px">${escapeHtml(text.slice(0, 2000))}</blockquote>
<p>Reply to them on WhatsApp within 24 hours, or call them.</p>`
  await sendMail(to, `WhatsApp from ${who.schoolName}`, html, { schoolId: who.schoolId, source: 'whatsapp.customer_reply' })
}

// Someone wrote to our number. STOP / START change their opt-out and get a confirmation; anything else gets
// a short "we can't read replies, contact your school" note — at most once per number per 24 hours.
export async function handleIncomingText(fromRaw: string, text: string): Promise<'opted_out' | 'opted_in' | 'auto_replied' | 'forwarded' | null> {
  const phone = normalisePhone(fromRaw)
  if (!phone) return null
  const word = text.trim().toUpperCase().replace(/[.!]+$/, '')
  if (STOP_WORDS.has(word)) {
    await pool.query(`INSERT INTO whatsapp_optouts (phone, source) VALUES ($1, 'reply') ON CONFLICT (phone) DO NOTHING`, [phone])
    await sendWhatsappText(phone, REPLY_TEXT.stop)
    return 'opted_out'
  }
  if (START_WORDS.has(word)) {
    await pool.query(`DELETE FROM whatsapp_optouts WHERE phone = $1`, [phone])
    await sendWhatsappText(phone, REPLY_TEXT.start)
    return 'opted_in'
  }
  // A school's own staff: every message goes to the WLYL team; they get our reply once a day.
  // A failed lookup must never stop the normal reply: treat the sender as a parent.
  const customer = await customerContact(phone).catch(err => { console.error('[whatsapp] customer lookup failed', err); return null })
  if (customer) await forwardToSupport(phone, text, customer).catch(err => console.error('[whatsapp] forward failed', err))
  const { rowCount } = await pool.query(
    `INSERT INTO whatsapp_autoreplies (phone, last_at) VALUES ($1, NOW())
     ON CONFLICT (phone) DO UPDATE SET last_at = NOW() WHERE whatsapp_autoreplies.last_at < NOW() - INTERVAL '24 hours'`, [phone])
  if (!rowCount) return customer ? 'forwarded' : null
  await sendWhatsappText(phone, customer ? REPLY_TEXT.customer : REPLY_TEXT.other)
  return customer ? 'forwarded' : 'auto_replied'
}
