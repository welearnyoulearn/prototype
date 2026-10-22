import pool from './db'
import { recordUsage } from './usage'
import { categoryForTemplate, chargeMessage, ensureMonthlyGrant, isWhatsappInPlan, type WhatsappCategory } from './whatsappWallet'

// ─── WhatsApp messaging via Meta Cloud API ───────────────────────────────────
//
// One platform-owned number (WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID,
// optional WHATSAPP_API_VERSION / WHATSAPP_TEMPLATE_LANG) sends approved
// templates for every school. Each call: validates the template, normalises the
// phone, checks the school's 'whatsapp.message' allowance (login/password
// templates are exempt from the cap), sends, and writes one whatsapp_messages
// row with the final status (blocked / queued / sent / failed). Usage is
// recorded and the school's credit wallet debited only when Meta accepts the message (a
// later "failed" status from the webhook refunds it). System messages are never blocked
// for a low balance — it simply goes negative and the next recharge pays it off. If the env vars are unset the
// message is logged as 'queued' and not sent (local dev). Delivery/read updates
// arrive via app/api/whatsapp/webhook.

export type WhatsappTemplateName =
  | 'student_credentials'
  | 'parent_credentials'
  | 'staff_credentials'
  | 'staff_reactivated'
  | 'student_removed'
  | 'staff_removed'
  | 'contact_info_changed'
  | 'password_reset'
  | 'staff_invite'

// Every template this scaffold knows about, with the exact params it expects.
// Keeping the param shape typed here means a future real-send implementation
// can validate params match Meta's approved template variables before sending.
export const WHATSAPP_TEMPLATES: Record<WhatsappTemplateName, { params: string[]; sampleBody: string }> = {
  student_credentials: {
    params: ['student_name', 'school_name', 'login', 'temp_password', 'login_url'],
    sampleBody: 'Hi {{student_name}}, your WLYL student account at {{school_name}} is ready.\nLogin: {{login}}\nPassword: {{temp_password}}\n{{login_url}}\nPlease change your password after first login.',
  },
  parent_credentials: {
    params: ['parent_name', 'student_name', 'school_name', 'login', 'temp_password', 'login_url'],
    sampleBody: 'Hi {{parent_name}}, {{student_name}}\'s WLYL student login at {{school_name}} is ready.\nLogin: {{login}}\nPassword: {{temp_password}}\n{{login_url}}',
  },
  staff_credentials: {
    params: ['staff_name', 'school_name', 'login', 'temp_password', 'login_url'],
    sampleBody: 'Hi {{staff_name}}, your WLYL staff account at {{school_name}} is ready.\nLogin: {{login}}\nPassword: {{temp_password}}\n{{login_url}}',
  },
  staff_reactivated: {
    params: ['staff_name', 'school_name', 'login', 'temp_password', 'login_url'],
    sampleBody: 'Hi {{staff_name}}, your WLYL staff account at {{school_name}} has been reactivated with a new password.\nLogin: {{login}}\nPassword: {{temp_password}}\n{{login_url}}',
  },
  student_removed: {
    params: ['student_name', 'school_name'],
    sampleBody: '{{student_name}}\'s WLYL student account at {{school_name}} has been deactivated.',
  },
  staff_removed: {
    params: ['staff_name', 'school_name'],
    sampleBody: '{{staff_name}}\'s WLYL staff account at {{school_name}} has been deactivated.',
  },
  contact_info_changed: {
    params: ['name', 'school_name', 'field', 'new_value'],
    sampleBody: 'Hi {{name}}, your login {{field}} at {{school_name}} was changed to {{new_value}} by your school. Your password is unchanged.',
  },
  staff_invite: {
    params: ['staff_name', 'role', 'school_name', 'invite_url', 'hours'],
    sampleBody: 'Hi {{staff_name}}, you have been added as {{role}} at {{school_name}} on WeLearnYouLearn. Set your password here: {{invite_url}}\nThis link works for {{hours}} hours. Your login is your email address.',
  },
  password_reset: {
    params: ['name', 'reset_url'],
    sampleBody: 'Hi {{name}}, here\'s your WLYL password reset link: {{reset_url}}\nThis link expires in 1 hour. If you didn\'t request this, ignore this message.',
  },
}

export type WhatsappSendParams = {
  schoolId: number
  to: string
  templateName: WhatsappTemplateName
  templateParams: Record<string, string>
  recipientName?: string
  source?: string
}

// The audit row must never hold a usable password or reset link.
const SECRET_PARAMS = new Set(['temp_password', 'reset_url', 'invite_url'])
function redact(params: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(params).map(([k, v]) => [k, SECRET_PARAMS.has(k) ? '[redacted]' : v]))
}

// Digits only, with country code; bare 10-digit numbers are Indian.
export function normalisePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return `91${digits}`
  return digits.length > 10 ? digits : null
}

type SendResult = { status: 'blocked' | 'queued' | 'sent' | 'failed'; providerMessageId: string | null; failureReason: string | null }

type MetaComponent =
  | { type: 'body'; parameters: { type: 'text'; text: string }[] }
  | { type: 'header'; parameters: ({ type: 'image'; image: { id: string } } | { type: 'document'; document: { id?: string; link?: string; filename?: string } })[] }
  | { type: 'button'; sub_type: 'url'; index: string; parameters: { type: 'text'; text: string }[] }

export function isWhatsappConfigured(): boolean {
  return !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID)
}

async function callMeta(to: string, templateName: string, language: string, components: MetaComponent[]): Promise<SendResult> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !phoneNumberId) {
    console.warn(`[whatsapp] (not configured — not sent) template=${templateName}`)
    return { status: 'queued', providerMessageId: null, failureReason: null }
  }
  const version = process.env.WHATSAPP_API_VERSION || 'v21.0'
  const fail = (reason: string): SendResult => ({ status: 'failed', providerMessageId: null, failureReason: reason.slice(0, 500) })
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: { name: templateName, language: { code: language }, components },
      }),
      signal: AbortSignal.timeout(10_000),
    })
    const body = await res.json().catch(() => null) as { messages?: { id?: string }[]; error?: { message?: string } } | null
    const id = body?.messages?.[0]?.id
    if (res.ok && id) return { status: 'sent', providerMessageId: id, failureReason: null }
    return fail(body?.error?.message || `HTTP ${res.status}`)
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err))
  }
}

// Fire-and-forget, matching lib/email.ts's sendMail() shape — callers should
// .catch(console.error) the same way they already do for email. Never throws.
export async function sendWhatsappMessage(params: WhatsappSendParams): Promise<void> {
  const { schoolId, to, templateName, templateParams, recipientName } = params

  if (!WHATSAPP_TEMPLATES[templateName]) {
    console.error(`[whatsapp] Unknown template: ${templateName}`)
    return
  }

  try {
    const phone = normalisePhone(to)
    let result: SendResult
    if (!phone) {
      result = { status: 'failed', providerMessageId: null, failureReason: 'invalid_phone' }
    } else {
      await ensureMonthlyGrant(schoolId)
      result = await isWhatsappInPlan(schoolId)
        ? await callMeta(phone, templateName, process.env.WHATSAPP_TEMPLATE_LANG || 'en', [{
            type: 'body',
            parameters: WHATSAPP_TEMPLATES[templateName].params.map(p => ({ type: 'text' as const, text: templateParams[p] ?? '' })),
          }])
        : { status: 'blocked', providerMessageId: null, failureReason: 'not_in_plan' }
    }

    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO whatsapp_messages
         (school_id, recipient_phone, recipient_name, message_type, template_name,
          template_params, provider, provider_message_id, status, failure_reason, sent_at)
       VALUES ($1,$2,$3,$4,$5,$6,'meta',$7,$8,$9,$10)
       RETURNING id`,
      [schoolId, (phone ?? to).slice(0, 20), recipientName || null, templateName, templateName,
       JSON.stringify(redact(templateParams)), result.providerMessageId, result.status, result.failureReason,
       result.status === 'sent' ? new Date() : null]
    )

    if (result.status === 'sent' && result.providerMessageId) {
      await recordUsage({
        schoolId,
        meterKey: 'whatsapp.message',
        quantity: 1,
        source: params.source ?? `whatsapp.${templateName}`,
        ref: { type: 'whatsapp_message', id: rows[0].id },
        idempotencyKey: `wa:${result.providerMessageId}`,
      })
      await chargeMessage(schoolId, rows[0].id, categoryForTemplate(templateName))
    } else if (result.status !== 'queued') {
      console.error(`[whatsapp] ${result.status} template=${templateName} school=${schoolId} reason=${result.failureReason}`)
    }
  } catch (err) {
    console.error('[whatsapp] send failed:', err instanceof Error ? err.message : err)
  }
}

// ─── WLYL's own messages to a school (plan payment link, payment received) ───────────────────────────
//
// Sent from WLYL's number and paid by WLYL: never charged to the school's credit, never blocked by its
// plan or balance (DOCS/PAYMENTS-WORKFLOW.md §2.5). Meta templates (utility):
//   plan_payment_link     body: school, plan, amount, due · URL button: <APP_URL>/{{1}} → pay/<token>
//   plan_payment_received header: invoice PDF · body: school, amount, plan, valid until, invoice no.
//   school_welcome        body: school, login id, WLYL contact, support · URL button: <APP_URL>/{{1}} → set-password
// Returns the whatsapp_messages id (its delivered / read status comes from the webhook) or null.
export type PlatformTemplate = 'plan_payment_link' | 'plan_payment_received' | 'school_welcome'
export const PLATFORM_TEMPLATES: Record<PlatformTemplate, { params: string[]; sampleBody: string }> = {
  plan_payment_link: {
    params: ['school_name', 'plan', 'amount', 'due'],
    sampleBody: 'Hello {{school_name}}, your WeLearnYouLearn bill for {{plan}} is ready. Please pay {{amount}} {{due}}. Tap Pay now — UPI, cards or net banking.',
  },
  plan_payment_received: {
    params: ['school_name', 'amount', 'plan', 'valid_until', 'invoice_number'],
    sampleBody: 'Thank you, {{school_name}}. We received {{amount}} for {{plan}}, active until {{valid_until}}. Your tax invoice {{invoice_number}} is attached.',
  },
  school_welcome: {
    params: ['school_name', 'login_id', 'contact_name', 'support'],
    sampleBody: 'Welcome to WeLearnYouLearn, {{school_name}}! Your school account is ready. Sign in as {{login_id}} with the button below (the link works for 3 days), then follow your setup checklist: logo, classes, staff, students and fees. Your WLYL contact: {{contact_name}}. Help: {{support}}.',
  },
}

export async function sendPlatformTemplate(input: {
  schoolId: number; to: string; recipientName?: string | null; template: PlatformTemplate
  params: Record<string, string>; buttonPath?: string; document?: { link: string; filename: string }
}): Promise<{ messageId: number | null; status: SendResult['status'] }> {
  try {
    const phone = normalisePhone(input.to)
    const components: MetaComponent[] = []
    if (input.document) components.push({ type: 'header', parameters: [{ type: 'document', document: { link: input.document.link, filename: input.document.filename } }] })
    components.push({ type: 'body', parameters: PLATFORM_TEMPLATES[input.template].params.map(p => ({ type: 'text' as const, text: (input.params[p] ?? '').slice(0, 200) })) })
    if (input.buttonPath) components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: input.buttonPath.replace(/^\//, '') }] })
    const result: SendResult = phone
      ? await callMeta(phone, input.template, process.env.WHATSAPP_TEMPLATE_LANG || 'en', components)
      : { status: 'failed', providerMessageId: null, failureReason: 'invalid_phone' }
    // The button path can carry a set-password token: never stored.
    const { rows: [m] } = await pool.query<{ id: number }>(
      `INSERT INTO whatsapp_messages
         (school_id, recipient_phone, recipient_name, message_type, template_name, template_params, provider,
          provider_message_id, status, failure_reason, sent_at, category, charge)
       VALUES ($1,$2,$3,$4,$5,$6,'meta',$7,$8,$9,$10,'utility',0) RETURNING id`,
      [input.schoolId, (phone ?? input.to).slice(0, 20), input.recipientName ?? null, `platform.${input.template}`, input.template,
       JSON.stringify(input.params), result.providerMessageId, result.status, result.failureReason, result.status === 'sent' ? new Date() : null])
    if (result.status === 'failed') console.error(`[whatsapp] platform ${input.template} failed school=${input.schoolId} reason=${result.failureReason}`)
    return { messageId: m.id, status: result.status }
  } catch (err) {
    console.error('[whatsapp] platform send failed:', err instanceof Error ? err.message : err)
    return { messageId: null, status: 'failed' }
  }
}

// A plain-text reply to someone who has just written to our number (allowed without a template inside
// WhatsApp's 24-hour window). Platform cost, not charged to any school. Returns whether Meta accepted it.
export async function sendWhatsappText(to: string, body: string): Promise<boolean> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !phoneNumberId) return false
  try {
    const res = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v21.0'}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } }),
      signal: AbortSignal.timeout(10_000),
    })
    return res.ok
  } catch (err) {
    console.error('[whatsapp] text reply failed', err instanceof Error ? err.message : err)
    return false
  }
}

// ─── Composer messages (campaigns) ───────────────────────────────────────────
//
// One message from the template library to one recipient. Unlike sendWhatsappMessage this returns the
// outcome (the campaign worker records it per recipient). Same audit row, usage and wallet charge.
// The caller has already checked plan, balance and opt-out.
export async function sendTemplateMessage(input: {
  schoolId: number
  campaignId: number
  to: string                       // already normalised (country code + number)
  recipientName: string | null
  metaName: string
  language: string
  category: WhatsappCategory
  messageType: string              // 'campaign:<template key>'
  bodyParams: string[]
  header?: { type: 'image' | 'document'; mediaId: string; filename?: string | null }
}): Promise<{ status: SendResult['status']; messageId: number; failureReason: string | null }> {
  const components: MetaComponent[] = []
  if (input.header) {
    components.push({
      type: 'header',
      parameters: [input.header.type === 'image'
        ? { type: 'image', image: { id: input.header.mediaId } }
        : { type: 'document', document: { id: input.header.mediaId, ...(input.header.filename ? { filename: input.header.filename } : {}) } }],
    })
  }
  components.push({ type: 'body', parameters: input.bodyParams.map(text => ({ type: 'text' as const, text })) })
  const result = await callMeta(input.to, input.metaName, input.language, components)

  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO whatsapp_messages
       (school_id, recipient_phone, recipient_name, message_type, template_name, template_params,
        provider, provider_message_id, status, failure_reason, sent_at, campaign_id, category)
     VALUES ($1,$2,$3,$4,$5,$6,'meta',$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [input.schoolId, input.to.slice(0, 20), input.recipientName, input.messageType, input.metaName,
     JSON.stringify({ params: input.bodyParams }), result.providerMessageId, result.status, result.failureReason,
     result.status === 'sent' ? new Date() : null, input.campaignId, input.category]
  )
  const messageId = rows[0].id
  if (result.status === 'sent' && result.providerMessageId) {
    await recordUsage({
      schoolId: input.schoolId, meterKey: 'whatsapp.message', quantity: 1, source: input.messageType,
      ref: { type: 'whatsapp_message', id: messageId }, idempotencyKey: `wa:${result.providerMessageId}`,
    })
    await chargeMessage(input.schoolId, messageId, input.category)
  }
  return { status: result.status, messageId, failureReason: result.failureReason }
}

// Uploads a picture or PDF to Meta for use as a template header (Meta keeps it 30 days).
// Without WhatsApp configured (local dev) it returns a placeholder id and nothing is uploaded.
export async function uploadWhatsappMedia(file: Blob, filename: string, mimeType: string): Promise<string> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !phoneNumberId) return `dev-media-${Date.now()}`
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', mimeType)
  form.append('file', file, filename)
  const res = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v21.0'}/${phoneNumberId}/media`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form, signal: AbortSignal.timeout(30_000),
  })
  const body = await res.json().catch(() => null) as { id?: string; error?: { message?: string } } | null
  if (!res.ok || !body?.id) throw new Error(body?.error?.message || `Upload failed (HTTP ${res.status})`)
  return body.id
}

// ─── One-time codes (LIVE) ───────────────────────────────────────────────────
//
// Unlike the scaffold above, this really sends via Meta's WhatsApp Cloud API. It uses
// ONE platform-level sender (WLYL's own WhatsApp Business number, paid by WLYL) rather
// than each school's own account, because a verification code is a platform concern.
//
// Template: an Authentication-category template (default name `wlyl_parent_otp`, body
// "{{1}} is your verification code.", copy-code button). Meta fixes that body text, so
// the code is passed as the single body parameter AND the copy-code button parameter.
//
// Env: WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN (required to send)
//      WHATSAPP_OTP_TEMPLATE (default wlyl_parent_otp), WHATSAPP_OTP_LANG (default en),
//      WHATSAPP_API_VERSION (default v21.0, shared with sendWhatsappMessage)
// A delivered code counts as one 'whatsapp.message' of usage and is charged to the school's
// credit wallet at the authentication rate; it is never blocked for a low balance (a parent
// locked out of their account must always get the code).
// See DOCS/WHATSAPP-SETUP.md.

export type WhatsappOtpResult =
  | { ok: true; mode: 'meta' | 'dev-console'; providerMessageId: string | null }
  | { ok: false; reason: string }

export function isWhatsappOtpConfigured(): boolean {
  return !!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN)
}

// The audit row must NEVER hold the code itself — it is a live credential for 5 minutes.
async function logOtpMessage(params: {
  schoolId: number | null; to: string; recipientName?: string | null; template: string; purpose: string
  status: 'queued' | 'sent' | 'failed'; providerMessageId: string | null; failureReason?: string
}): Promise<void> {
  if (params.schoolId == null) return // whatsapp_messages.school_id is NOT NULL
  try {
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO whatsapp_messages
         (school_id, recipient_phone, recipient_name, message_type, template_name,
          template_params, provider, provider_message_id, status, failure_reason, sent_at)
       VALUES ($1,$2,$3,$10,$4,$5,'meta',$6,$7,$8,$9)
       RETURNING id`,
      [params.schoolId, params.to, params.recipientName || null, params.template,
       JSON.stringify({ code: '[redacted]' }), params.providerMessageId, params.status,
       params.failureReason ? params.failureReason.slice(0, 300) : null,
       params.status === 'sent' ? new Date() : null, params.purpose]
    )
    if (params.status === 'sent' && params.providerMessageId) {
      await recordUsage({
        schoolId: params.schoolId,
        meterKey: 'whatsapp.message',
        quantity: 1,
        source: `whatsapp.${params.purpose}`,
        ref: { type: 'whatsapp_message', id: rows[0].id },
        idempotencyKey: `wa:${params.providerMessageId}`,
      })
      await chargeMessage(params.schoolId, rows[0].id, 'authentication')
    }
  } catch (err) {
    console.error('[whatsapp] Failed to log OTP audit row:', err)
  }
}

export async function sendWhatsappOtp(params: {
  to: string            // canonical digits, e.g. 919876543210
  code: string
  schoolId: number | null
  recipientName?: string | null
  purpose?: string      // what the code is for, in the audit row and usage: parent_otp (default), student_otp, …
}): Promise<WhatsappOtpResult> {
  const { to, code, schoolId, recipientName } = params
  const purpose = params.purpose ?? 'parent_otp'
  const template = process.env.WHATSAPP_OTP_TEMPLATE || 'wlyl_parent_otp'
  // Same rule as every system message: a school whose WhatsApp is off (or that is closed) sends nothing —
  // the person uses the email link instead.
  if (schoolId != null && !(await isWhatsappInPlan(schoolId))) return { ok: false, reason: 'not_in_plan' }

  if (!isWhatsappOtpConfigured()) {
    // Never print codes in production. In development this is the "no WhatsApp yet"
    // path: read the code from the server console.
    if (process.env.NODE_ENV === 'production') return { ok: false, reason: 'whatsapp_not_configured' }
    console.log(`[whatsapp:dev] OTP for +${to} is ${code} (WhatsApp not configured — not actually sent)`)
    await logOtpMessage({ schoolId, to, recipientName, template, purpose, status: 'queued', providerMessageId: null })
    return { ok: true, mode: 'dev-console', providerMessageId: null }
  }

  const url = `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v21.0'}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_OTP_LANG || 'en' },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: code }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
          ],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    })
    const data = await res.json().catch(() => ({})) as {
      messages?: { id?: string }[]; error?: { message?: string; code?: number }
    }
    if (!res.ok) {
      const reason = data.error?.message || `HTTP ${res.status}`
      await logOtpMessage({ schoolId, to, recipientName, template, purpose, status: 'failed', providerMessageId: null, failureReason: reason })
      return { ok: false, reason }
    }
    const providerMessageId = data.messages?.[0]?.id ?? null
    await logOtpMessage({ schoolId, to, recipientName, template, purpose, status: 'sent', providerMessageId })
    return { ok: true, mode: 'meta', providerMessageId }
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'send_failed'
    await logOtpMessage({ schoolId, to, recipientName, template, purpose, status: 'failed', providerMessageId: null, failureReason: reason })
    return { ok: false, reason }
  }
}
