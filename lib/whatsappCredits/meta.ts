// WhatsApp credits (#696): the calls to Meta's WhatsApp Cloud API that credits need: sending a library template,
// sending a template for approval, and reading back whether Meta approved it. Uses the same WLYL WhatsApp number as
// lib/whatsapp.ts (WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID) plus the business account id (WHATSAPP_WABA_ID).
import type { TemplateCategory, TemplateVariable } from './rules'

const version = () => process.env.WHATSAPP_API_VERSION || 'v21.0'

/** Can messages go out at all? Without this, nothing is sent and no credits are taken. */
export function whatsappSendingReady(): boolean {
  return !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID)
}

/** Can templates be sent to Meta for approval from Platform Admin? */
export function whatsappTemplatesReady(): boolean {
  return !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_WABA_ID)
}

type MetaError = { error?: { message?: string; error_user_msg?: string; code?: number } }
const metaMessage = (body: MetaError | null, status: number) =>
  (body?.error?.error_user_msg || body?.error?.message || `Meta answered ${status}`).slice(0, 500)

export type SendOutcome = { ok: true; providerMessageId: string } | { ok: false; reason: string; retry: boolean }

// One template message. Never throws. `retry` is true when Meta asks us to slow down or could not be reached.
export async function sendTemplateMessage(to: string, name: string, language: string, params: readonly string[]): Promise<SendOutcome> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !phoneNumberId) return { ok: false, reason: 'WhatsApp is not connected', retry: false }
  try {
    const res = await fetch(`https://graph.facebook.com/${version()}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name,
          language: { code: language },
          components: params.length ? [{ type: 'body', parameters: params.map(text => ({ type: 'text', text })) }] : [],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    })
    const body = await res.json().catch(() => null) as ({ messages?: { id?: string }[] } & MetaError) | null
    const id = body?.messages?.[0]?.id
    if (res.ok && id) return { ok: true, providerMessageId: id }
    // 429, 5xx and Meta's throughput codes (130429, 131048, 131056, 80007) are worth trying again later.
    const code = body?.error?.code ?? 0
    const retry = res.status === 429 || res.status >= 500 || [130429, 131048, 131056, 80007].includes(code)
    return { ok: false, reason: metaMessage(body, res.status), retry }
  } catch (err) {
    return { ok: false, reason: (err instanceof Error ? err.message : String(err)).slice(0, 500), retry: true }
  }
}

export type TemplateForMeta = {
  name: string; language: string; category: TemplateCategory
  header: string | null; body: string; footer: string | null; variables: TemplateVariable[]
}

// Sends a template to Meta for approval. Returns Meta's id and its first status (usually PENDING).
export async function submitTemplate(t: TemplateForMeta): Promise<{ id: string; status: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const waba = process.env.WHATSAPP_WABA_ID
  if (!token || !waba) throw new Error('Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_WABA_ID to send templates to Meta.')
  const components: Record<string, unknown>[] = []
  if (t.header) components.push({ type: 'HEADER', format: 'TEXT', text: t.header })
  components.push({
    type: 'BODY', text: t.body,
    ...(t.variables.length ? { example: { body_text: [t.variables.map(v => v.example)] } } : {}),
  })
  if (t.footer) components.push({ type: 'FOOTER', text: t.footer })
  const res = await fetch(`https://graph.facebook.com/${version()}/${waba}/message_templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: t.name, language: t.language, category: t.category, components }),
    signal: AbortSignal.timeout(15_000),
  })
  const body = await res.json().catch(() => null) as ({ id?: string; status?: string } & MetaError) | null
  if (!res.ok || !body?.id) throw new Error(metaMessage(body, res.status))
  return { id: body.id, status: body.status ?? 'PENDING' }
}

export type MetaTemplateStatus = { id: string; status: string; category: string | null; reason: string | null }

// What Meta says about a template now, by name and language. null when Meta has no such template.
export async function fetchTemplateStatus(name: string, language: string): Promise<MetaTemplateStatus | null> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const waba = process.env.WHATSAPP_WABA_ID
  if (!token || !waba) throw new Error('Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_WABA_ID to read templates from Meta.')
  const url = `https://graph.facebook.com/${version()}/${waba}/message_templates?name=${encodeURIComponent(name)}&fields=id,name,language,status,category,rejected_reason&limit=20`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
  const body = await res.json().catch(() => null) as ({ data?: { id: string; name: string; language: string; status: string; category?: string; rejected_reason?: string }[] } & MetaError) | null
  if (!res.ok) throw new Error(metaMessage(body, res.status))
  const hit = body?.data?.find(d => d.name === name && d.language === language)
  if (!hit) return null
  return { id: hit.id, status: hit.status, category: hit.category ?? null, reason: hit.rejected_reason && hit.rejected_reason !== 'NONE' ? hit.rejected_reason : null }
}
