// WhatsApp credits (#696): a school sending an approved template to parents or staff, paid for in credits.
//
// Creating a send ("campaign") works out the recipients, takes the credits for all of them at once (so two sends can
// never spend the same credits), and queues one whatsapp_messages row per recipient as 'pending'. The sender then
// works through the queue in small batches, right after the school presses Send and again from a cron for anything
// left. A message WhatsApp refuses gets its credits back, whether it fails when we send it or later in Meta's
// delivery report. Login and password messages (lib/whatsapp.ts) never use credits.
import type { PoolClient } from 'pg'
import pool from '../db'
import { CreditError, getCreditSettings, moveCredits, waTablesReady, walletBalance } from './store'
import { sendTemplateMessage, whatsappSendingReady } from './meta'
import {
  creditsPerMessage, paramsFor, renderBody, sendProblem, STUDENT_FILLS, waPhone,
  type Audience, type Recipient, type TemplateCategory, type TemplateKind, type TemplateVariable,
} from './rules'

const MAX_RECIPIENTS = 20_000
const BATCH = 25
const PARALLEL = 5
const STUCK_MINUTES = 15

// ── Templates a school can use ──────────────────────────────────────────────

export type SchoolTemplate = {
  id: number; name: string; label: string; kind: TemplateKind; category: TemplateCategory; language: string
  header: string | null; body: string; footer: string | null; variables: TemplateVariable[]; own: boolean
}
type TemplateRow = {
  id: number; school_id: number | null; name: string; label: string; kind: TemplateKind; category: TemplateCategory; language: string
  header: string | null; body: string; footer: string | null; variables: TemplateVariable[]
}
const toTemplate = (t: TemplateRow): SchoolTemplate => ({
  id: t.id, name: t.name, label: t.label, kind: t.kind, category: t.category, language: t.language, header: t.header, body: t.body,
  footer: t.footer, variables: Array.isArray(t.variables) ? t.variables : [], own: t.school_id !== null,
})

// Approved and switched on: WLYL's library plus the school's own approved requests.
export async function schoolTemplates(schoolId: number): Promise<SchoolTemplate[]> {
  await waTablesReady()
  const { rows } = await pool.query<TemplateRow>(
    `SELECT id, school_id, name, label, kind, category, language, header, body, footer, variables FROM wa_templates
     WHERE status = 'approved' AND active AND (school_id IS NULL OR school_id = $1) ORDER BY kind, label`, [schoolId])
  return rows.map(toTemplate)
}

async function usableTemplate(schoolId: number, templateId: number, db: Pick<PoolClient, 'query'> = pool): Promise<SchoolTemplate> {
  const { rows: [t] } = await db.query<TemplateRow>(
    `SELECT id, school_id, name, label, kind, category, language, header, body, footer, variables FROM wa_templates
     WHERE id = $1 AND status = 'approved' AND active AND (school_id IS NULL OR school_id = $2)`, [templateId, schoolId])
  if (!t) throw new CreditError('That message is not available any more. Pick another one.', 404)
  return toTemplate(t)
}

// ── Who it goes to ──────────────────────────────────────────────────────────

type AudienceOut = { recipients: (Recipient & { studentId: number | null; recipientType: 'parent' | 'staff' })[]; skipped: number; label: string }

// Parents of active students (from the parent accounts, then the phone on the student's record), or active staff.
// When the message names a student, a parent with two children gets one message for each; otherwise one per number.
export async function resolveAudience(schoolId: number, audience: Audience, perStudent: boolean): Promise<AudienceOut> {
  if (audience.kind === 'staff') {
    const { rows } = await pool.query<{ name: string; phone: string | null }>(
      `SELECT name, phone FROM teachers WHERE school_id = $1 AND COALESCE(status, 'active') = 'active' ORDER BY name`, [schoolId])
    const seen = new Set<string>()
    const out: AudienceOut['recipients'] = []
    let skipped = 0
    for (const t of rows) {
      const phone = waPhone(t.phone)
      if (!phone) { skipped++; continue }
      if (seen.has(phone)) continue
      seen.add(phone)
      out.push({ phone, name: t.name, studentId: null, recipientType: 'staff' })
    }
    return { recipients: out, skipped, label: 'All staff' }
  }

  const params: unknown[] = [schoolId]
  let where = ''
  let label = 'All parents'
  if (audience.scope === 'classes') {
    params.push(audience.classIds)
    where = `AND EXISTS (SELECT 1 FROM classes c WHERE c.id = ANY($2::int[]) AND c.school_id = s.school_id AND c.grade = s.grade AND c.section = s.section)`
    const { rows: cls } = await pool.query<{ grade: string; section: string }>(
      `SELECT grade, section FROM classes WHERE school_id = $1 AND id = ANY($2::int[]) ORDER BY grade, section`, [schoolId, audience.classIds])
    label = `Parents of ${cls.map(c => `${c.grade} ${c.section}`).join(', ') || 'no class'}`
  } else if (audience.scope === 'students') {
    params.push(audience.studentIds)
    where = `AND s.id = ANY($2::int[])`
    label = `Parents of ${audience.studentIds.length} chosen student${audience.studentIds.length === 1 ? '' : 's'}`
  }
  const { rows } = await pool.query<{ student_id: number; student_name: string; grade: string | null; section: string | null; parent_name: string | null; phone: string | null; fallback_name: string | null; fallback_phone: string | null }>(
    `SELECT s.id AS student_id, s.name AS student_name, s.grade, s.section, p.name AS parent_name, p.phone,
            s.parent_name AS fallback_name, s.parent_phone AS fallback_phone
     FROM students s
     LEFT JOIN student_parents sp ON sp.student_id = s.id
     LEFT JOIN parents p ON p.id = sp.parent_id AND p.school_id = s.school_id
     WHERE s.school_id = $1 AND COALESCE(s.status, 'active') = 'active' ${where}
     ORDER BY s.grade, s.section, s.name, p.id`, params)
  const seen = new Set<string>()
  const studentsReached = new Set<number>()
  const studentsSeen = new Set<number>()
  const out: AudienceOut['recipients'] = []
  const add = (phone: string, name: string, r: (typeof rows)[number]) => {
    const key = perStudent ? `${phone}:${r.student_id}` : phone
    studentsReached.add(r.student_id)
    if (seen.has(key)) return
    seen.add(key)
    out.push({
      phone, name, studentId: r.student_id, recipientType: 'parent', studentName: r.student_name, parentName: name,
      className: r.grade ? `Class ${r.grade}${r.section ? ` ${r.section}` : ''}` : null,
    })
  }
  for (const r of rows) {
    studentsSeen.add(r.student_id)
    const phone = waPhone(r.phone)
    if (phone) add(phone, r.parent_name || r.fallback_name || 'Parent', r)
  }
  // Students with no parent account number: use the parent phone on the student's own record.
  for (const r of rows) {
    if (studentsReached.has(r.student_id)) continue
    const phone = waPhone(r.fallback_phone)
    if (phone) add(phone, r.fallback_name || 'Parent', r)
  }
  const skipped = [...studentsSeen].filter(id => !studentsReached.has(id)).length
  return { recipients: out, skipped, label }
}

// ── Estimate and send ───────────────────────────────────────────────────────

export type SendInput = { templateId: number; typed: string[]; audience: Audience }
export type Estimate = {
  recipients: number; skipped: number; audienceLabel: string; creditsPerMessage: number; credits: number; balance: number
  enough: boolean; preview: string; category: TemplateCategory; ready: boolean
}

async function prepare(schoolId: number, input: SendInput) {
  await waTablesReady()
  const t = await usableTemplate(schoolId, input.templateId)
  const problem = sendProblem(t.variables, input.typed, input.audience)
  if (problem) throw new CreditError(problem)
  const perStudent = t.variables.some(v => STUDENT_FILLS.includes(v.fill))
  const aud = await resolveAudience(schoolId, input.audience, perStudent)
  if (aud.recipients.length > MAX_RECIPIENTS) throw new CreditError(`That is more than ${MAX_RECIPIENTS.toLocaleString('en-IN')} people. Send to fewer classes at a time.`)
  const settings = await getCreditSettings()
  const per = creditsPerMessage(t.category, settings)
  const { rows: [school] } = await pool.query<{ name: string }>(`SELECT name FROM schools WHERE id = $1`, [schoolId])
  const schoolName = school?.name ?? 'Your school'
  const sample = aud.recipients[0] ?? { phone: '', name: 'Parent', studentName: 'your child', parentName: 'Parent', className: 'your child’s class' }
  const preview = renderBody(t.body, paramsFor(t.variables, input.typed, sample, schoolName))
  return { t, aud, per, schoolName, preview }
}

export async function estimateSend(schoolId: number, input: SendInput): Promise<Estimate> {
  const { t, aud, per, preview } = await prepare(schoolId, input)
  const balance = await walletBalance(schoolId)
  const credits = per * aud.recipients.length
  return {
    recipients: aud.recipients.length, skipped: aud.skipped, audienceLabel: aud.label, creditsPerMessage: per, credits, balance,
    enough: balance >= credits, preview, category: t.category, ready: whatsappSendingReady(),
  }
}

// Takes the credits and queues the messages. The caller starts processCampaigns() right after.
export async function createCampaign(schoolId: number, input: SendInput, by: { userId: number | null; name: string }): Promise<{ campaignId: number; recipients: number; credits: number; balance: number }> {
  if (!whatsappSendingReady()) throw new CreditError('WhatsApp is not connected for WLYL yet, so nothing can be sent. No credits were used.', 503)
  const { t, aud, per, schoolName, preview } = await prepare(schoolId, input)
  if (!aud.recipients.length) throw new CreditError('Nobody in that group has a mobile number on file.')
  const credits = per * aud.recipients.length
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const { rows: [camp] } = await c.query<{ id: number }>(
      `INSERT INTO wa_campaigns (school_id, template_id, template_name, template_label, category, language, typed_values, audience, audience_label, preview,
         recipient_count, skipped_count, credits_per_message, credits_held, created_by_user_id, created_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
      [schoolId, t.id, t.name, t.label, t.category, t.language, JSON.stringify(input.typed), JSON.stringify(input.audience), aud.label, preview,
       aud.recipients.length, aud.skipped, per, credits, by.userId, by.name])
    const balance = await moveCredits(c, schoolId, -credits, 'send', { campaignId: camp.id, note: `${t.label} to ${aud.label} (${aud.recipients.length})`, by: by.name })
    const params = aud.recipients.map(r => {
      const values = paramsFor(t.variables, input.typed, r, schoolName)
      return JSON.stringify(Object.fromEntries(values.map((v, i) => [String(i + 1), v])))
    })
    // One row per recipient, in chunks so a big school stays within one statement's size.
    for (let i = 0; i < aud.recipients.length; i += 1000) {
      const part = aud.recipients.slice(i, i + 1000)
      await c.query(
        `INSERT INTO whatsapp_messages (school_id, sent_by_user_id, sent_by_name, recipient_phone, recipient_name, message_type, template_name,
           template_params, provider, status, campaign_id, credits)
         SELECT $1, $2, $3, u.phone, u.name, u.rtype, $4, u.params::jsonb, 'meta', 'pending', $5, $6
         FROM unnest($7::text[], $8::text[], $9::text[], $10::text[]) AS u(phone, name, rtype, params)`,
        [schoolId, by.userId, by.name, t.name, camp.id, per,
         part.map(r => r.phone), part.map(r => r.name.slice(0, 255)), part.map(r => r.recipientType === 'staff' ? 'campaign_staff' : 'campaign_parent'),
         params.slice(i, i + 1000)])
    }
    await c.query('COMMIT')
    return { campaignId: camp.id, recipients: aud.recipients.length, credits, balance }
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

// ── Refunds ─────────────────────────────────────────────────────────────────

// Gives back the credits of messages that were not sent or that WhatsApp reported failed. Each message is refunded once.
export async function refundMessages(messageIds: number[], reason: string): Promise<number> {
  if (!messageIds.length) return 0
  await waTablesReady()
  const c = await pool.connect()
  let total = 0
  try {
    await c.query('BEGIN')
    const { rows } = await c.query<{ school_id: number; campaign_id: number | null; credits: string; n: string }>(
      `WITH r AS (
         UPDATE whatsapp_messages SET credits_refunded_at = NOW()
         WHERE id = ANY($1::int[]) AND credits > 0 AND credits_refunded_at IS NULL
         RETURNING school_id, campaign_id, credits
       ) SELECT school_id, campaign_id, SUM(credits)::text AS credits, COUNT(*)::text AS n FROM r GROUP BY school_id, campaign_id`, [messageIds])
    for (const g of rows) {
      const credits = Number(g.credits)
      await moveCredits(c, g.school_id, credits, 'refund', { campaignId: g.campaign_id, note: `${g.n} message${g.n === '1' ? '' : 's'} not sent: ${reason}`.slice(0, 300), by: 'WLYL' })
      if (g.campaign_id) await c.query(`UPDATE wa_campaigns SET credits_refunded = credits_refunded + $2 WHERE id = $1`, [g.campaign_id, credits])
      total += credits
    }
    await c.query('COMMIT')
    return total
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally { c.release() }
}

// For the WhatsApp delivery webhook: refund campaign messages Meta reports as failed.
export async function refundFailedByProviderIds(providerIds: string[]): Promise<number> {
  if (!providerIds.length) return 0
  await waTablesReady()
  const { rows } = await pool.query<{ id: number }>(
    `SELECT id FROM whatsapp_messages WHERE provider_message_id = ANY($1::text[]) AND status = 'failed' AND campaign_id IS NOT NULL
       AND credits > 0 AND credits_refunded_at IS NULL`, [providerIds])
  return refundMessages(rows.map(r => r.id), 'WhatsApp could not deliver them')
}

// ── The sender ──────────────────────────────────────────────────────────────

type Claimed = { id: number; recipient_phone: string; template_params: Record<string, string>; template_name: string; language: string }

// Sends queued campaign messages until the time budget runs out. Safe to run in several places at once: each batch is
// claimed with SKIP LOCKED and moved to 'sending' before any message goes out.
export async function processCampaigns(budgetMs: number, campaignId?: number): Promise<{ sent: number; failed: number; left: number }> {
  if (!whatsappSendingReady()) return { sent: 0, failed: 0, left: 0 }
  await waTablesReady()
  const stop = Date.now() + budgetMs
  let sent = 0, failed = 0
  await rescueStuck()
  while (Date.now() < stop) {
    const { rows } = await pool.query<Claimed>(
      `UPDATE whatsapp_messages m SET status = 'sending', claimed_at = NOW()
       FROM wa_campaigns c
       WHERE m.id IN (
         SELECT id FROM whatsapp_messages WHERE status = 'pending' AND campaign_id IS NOT NULL AND ($2::int IS NULL OR campaign_id = $2)
         ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED
       ) AND c.id = m.campaign_id
       RETURNING m.id, m.recipient_phone, m.template_params, m.template_name, c.language`, [BATCH, campaignId ?? null])
    if (!rows.length) break
    const failedIds: number[] = []
    let slowDown = false
    for (let i = 0; i < rows.length; i += PARALLEL) {
      await Promise.all(rows.slice(i, i + PARALLEL).map(async m => {
        const values = Object.keys(m.template_params ?? {}).sort((a, b) => Number(a) - Number(b)).map(k => m.template_params[k])
        const out = await sendTemplateMessage(m.recipient_phone, m.template_name, m.language, values)
        if (out.ok) {
          await pool.query(`UPDATE whatsapp_messages SET status = 'sent', provider_message_id = $2, sent_at = NOW() WHERE id = $1 AND status = 'sending'`, [m.id, out.providerMessageId])
          sent++
        } else if (out.retry) {
          // Meta is busy or unreachable: put it back for the next round.
          slowDown = true
          await pool.query(`UPDATE whatsapp_messages SET status = 'pending', claimed_at = NULL, retry_count = COALESCE(retry_count, 0) + 1, failure_reason = $2 WHERE id = $1 AND status = 'sending'`, [m.id, out.reason])
        } else {
          await pool.query(`UPDATE whatsapp_messages SET status = 'failed', failure_reason = $2 WHERE id = $1 AND status = 'sending'`, [m.id, out.reason])
          failedIds.push(m.id)
          failed++
        }
      }))
    }
    await refundMessages(failedIds, 'WhatsApp refused them')
    // A message that keeps hitting Meta's limits gives up after a few rounds and gets its credits back.
    const { rows: gaveUp } = await pool.query<{ id: number }>(
      `UPDATE whatsapp_messages SET status = 'failed' WHERE status = 'pending' AND campaign_id IS NOT NULL AND COALESCE(retry_count, 0) >= 5 RETURNING id`)
    failed += gaveUp.length
    await refundMessages(gaveUp.map(r => r.id), 'WhatsApp was busy for too long')
    if (slowDown) { if (Date.now() + 5000 >= stop) break; await new Promise(r => setTimeout(r, 5000)) }
  }
  await finishCampaigns()
  const { rows: [left] } = await pool.query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM whatsapp_messages WHERE status = 'pending' AND campaign_id IS NOT NULL`)
  return { sent, failed, left: Number(left?.n ?? 0) }
}

// Vercel runs our crons once a day at most, so a send too big for one run carries itself on: it calls the sender
// route again (with the cron secret) and that run does the same until nothing is left. A failed call is fine: the
// daily cron and the next look at the school's WhatsApp screen pick up what's left.
export async function continueSending(left: number): Promise<void> {
  const base = (process.env.APP_URL || '').replace(/\/+$/, '')
  const secret = process.env.CRON_SECRET
  if (!(left > 0) || !base.startsWith('https://') || !secret) return
  try {
    await fetch(`${base}/api/cron/whatsapp-campaigns`, { method: 'POST', headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(4000) })
  } catch { /* the called run carries on after we stop waiting; if it never started, the next run picks it up */ }
}

// True when a school has messages waiting that no run is sending now.
export async function hasWaitingMessages(schoolId: number): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM whatsapp_messages m JOIN wa_campaigns c ON c.id = m.campaign_id
     WHERE c.school_id = $1 AND m.status = 'pending' AND m.created_at < NOW() - INTERVAL '2 minutes' LIMIT 1`, [schoolId])
  return rows.length > 0
}

// A batch claimed by a run that then died: we can't know whether those went out, so mark them failed and refund them
// rather than risk sending twice.
async function rescueStuck(): Promise<void> {
  const { rows } = await pool.query<{ id: number }>(
    `UPDATE whatsapp_messages SET status = 'failed', failure_reason = 'Sending was interrupted'
     WHERE id IN (SELECT id FROM whatsapp_messages WHERE status = 'sending' AND campaign_id IS NOT NULL
                  AND COALESCE(claimed_at, created_at) < NOW() - make_interval(mins => $1) LIMIT 500)
     RETURNING id`, [STUCK_MINUTES])
  await refundMessages(rows.map(r => r.id), 'sending was interrupted')
}

async function finishCampaigns(): Promise<void> {
  await pool.query(
    `UPDATE wa_campaigns c SET status = 'done', finished_at = NOW()
     WHERE c.status = 'sending' AND NOT EXISTS (
       SELECT 1 FROM whatsapp_messages m WHERE m.campaign_id = c.id AND m.status IN ('pending', 'sending'))`)
}

// The school stops a send part-way: messages not yet sent are dropped and their credits come back.
export async function cancelCampaign(schoolId: number, campaignId: number, by: string): Promise<{ cancelled: number; refunded: number }> {
  await waTablesReady()
  const { rows: [camp] } = await pool.query<{ status: string }>(`SELECT status FROM wa_campaigns WHERE id = $1 AND school_id = $2`, [campaignId, schoolId])
  if (!camp) throw new CreditError('Send not found', 404)
  if (camp.status !== 'sending') throw new CreditError('This send has already finished.', 409)
  const { rows } = await pool.query<{ id: number }>(
    `UPDATE whatsapp_messages SET status = 'cancelled', failure_reason = $3 WHERE campaign_id = $1 AND school_id = $2 AND status = 'pending' RETURNING id`,
    [campaignId, schoolId, `Stopped by ${by}`.slice(0, 500)])
  const refunded = await refundMessages(rows.map(r => r.id), `stopped by ${by}`)
  await pool.query(
    `UPDATE wa_campaigns SET status = CASE WHEN EXISTS (SELECT 1 FROM whatsapp_messages WHERE campaign_id = $1 AND status = 'sending') THEN status ELSE 'cancelled' END,
       finished_at = NOW() WHERE id = $1`, [campaignId])
  return { cancelled: rows.length, refunded }
}

// ── What a school sees ──────────────────────────────────────────────────────

export type CampaignSummary = {
  id: number; label: string; audience: string; preview: string; category: TemplateCategory; recipients: number; skipped: number
  creditsHeld: number; creditsRefunded: number; status: 'sending' | 'done' | 'cancelled'; by: string | null; at: string
  counts: { pending: number; sent: number; delivered: number; read: number; failed: number; cancelled: number }
}

export async function schoolCampaigns(schoolId: number, limit = 30): Promise<CampaignSummary[]> {
  await waTablesReady()
  const { rows } = await pool.query<{
    id: number; template_label: string; audience_label: string; preview: string; category: TemplateCategory; recipient_count: number; skipped_count: number
    credits_held: number; credits_refunded: number; status: 'sending' | 'done' | 'cancelled'; created_by_name: string | null; created_at: Date
    pending: string; sent: string; delivered: string; read: string; failed: string; cancelled: string
  }>(
    `SELECT c.id, c.template_label, c.audience_label, c.preview, c.category, c.recipient_count, c.skipped_count, c.credits_held, c.credits_refunded,
            c.status, c.created_by_name, c.created_at,
            COUNT(*) FILTER (WHERE m.status IN ('pending', 'sending'))::text AS pending,
            COUNT(*) FILTER (WHERE m.status = 'sent')::text AS sent,
            COUNT(*) FILTER (WHERE m.status = 'delivered')::text AS delivered,
            COUNT(*) FILTER (WHERE m.status = 'read')::text AS read,
            COUNT(*) FILTER (WHERE m.status = 'failed')::text AS failed,
            COUNT(*) FILTER (WHERE m.status = 'cancelled')::text AS cancelled
     FROM wa_campaigns c LEFT JOIN whatsapp_messages m ON m.campaign_id = c.id
     WHERE c.school_id = $1 GROUP BY c.id ORDER BY c.id DESC LIMIT $2`, [schoolId, limit])
  return rows.map(r => ({
    id: r.id, label: r.template_label, audience: r.audience_label, preview: r.preview, category: r.category, recipients: r.recipient_count,
    skipped: r.skipped_count, creditsHeld: r.credits_held, creditsRefunded: r.credits_refunded, status: r.status, by: r.created_by_name,
    at: r.created_at.toISOString(),
    counts: { pending: Number(r.pending), sent: Number(r.sent), delivered: Number(r.delivered), read: Number(r.read), failed: Number(r.failed), cancelled: Number(r.cancelled) },
  }))
}

// The people a send could not reach, for the school to fix their numbers.
export async function campaignFailures(schoolId: number, campaignId: number): Promise<{ name: string | null; phone: string; reason: string | null }[]> {
  await waTablesReady()
  const { rows } = await pool.query<{ recipient_name: string | null; recipient_phone: string; failure_reason: string | null }>(
    `SELECT recipient_name, recipient_phone, failure_reason FROM whatsapp_messages
     WHERE campaign_id = $1 AND school_id = $2 AND status = 'failed' ORDER BY id LIMIT 500`, [campaignId, schoolId])
  return rows.map(r => ({ name: r.recipient_name, phone: r.recipient_phone, reason: r.failure_reason }))
}
