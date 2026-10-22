import { createHmac, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { refundMessage } from '@/lib/whatsappWallet'
import { handleIncomingText } from '@/lib/whatsappCampaigns'

// Meta WhatsApp delivery-status webhook. Public route; auth = verify token (GET)
// and HMAC signature (POST). Usage is counted at send time, never here.

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN
  if (verifyToken && q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === verifyToken) {
    return new NextResponse(q.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return new NextResponse('Forbidden', { status: 403 })
}

function signatureValid(raw: string, header: string | null, secret: string): boolean {
  if (!header) return false
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(raw).digest('hex'))
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const statusSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  timestamp: z.string().regex(/^\d+$/),
  errors: z.array(z.object({ title: z.string().optional() })).optional(),
})

// A reply from a recipient: only text is acted on ("STOP" / "START").
const messageSchema = z.object({ from: z.string(), type: z.string(), text: z.object({ body: z.string() }).optional() })

const payloadSchema = z.object({
  entry: z.array(z.object({
    changes: z.array(z.object({
      field: z.string().optional(),
      value: z.object({
        statuses: z.array(statusSchema).optional(),
        messages: z.array(messageSchema).optional(),
        // field = 'message_template_status_update'
        event: z.string().optional(),
        message_template_name: z.string().optional(),
        reason: z.string().nullable().optional(),
      }).passthrough(),
    })).default([]),
  })).default([]),
})

// Meta's template review result → our library status.
const TEMPLATE_EVENT: Record<string, 'approved' | 'rejected' | 'pending' | 'disabled'> = {
  APPROVED: 'approved', REJECTED: 'rejected', PENDING: 'pending', PAUSED: 'disabled', DISABLED: 'disabled', FLAGGED: 'approved',
}

export async function POST(request: NextRequest) {
  const secret = process.env.WHATSAPP_APP_SECRET
  const raw = await request.text()
  if (!secret || !signatureValid(raw, request.headers.get('x-hub-signature-256'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let json: unknown
  try { json = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
  const parsed = payloadSchema.safeParse(json)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })

  const changes = parsed.data.entry.flatMap(e => e.changes)
  const statuses = changes.flatMap(c => c.value.statuses ?? [])
  try {
    for (const c of changes) {
      for (const m of c.value.messages ?? []) {
        if (m.type === 'text' && m.text) await handleIncomingText(m.from, m.text.body)
      }
      const next = c.value.event ? TEMPLATE_EVENT[c.value.event] : undefined
      if (c.field === 'message_template_status_update' && next && c.value.message_template_name) {
        await pool.query(
          `UPDATE whatsapp_templates SET status = $2, rejected_reason = $3, updated_by = 'meta', updated_at = NOW() WHERE meta_name = $1`,
          [c.value.message_template_name, next, next === 'rejected' ? (c.value.reason ?? 'Rejected by Meta').slice(0, 300) : null])
      }
    }
    for (const s of statuses) {
      const at = new Date(Number(s.timestamp) * 1000)
      // Only move forward: sent → delivered → read; failed may replace sent.
      if (s.status === 'delivered') {
        await pool.query(
          `UPDATE whatsapp_messages SET status='delivered', delivered_at=$2
            WHERE provider_message_id=$1 AND status='sent'`, [s.id, at])
      } else if (s.status === 'read') {
        await pool.query(
          `UPDATE whatsapp_messages SET status='read', read_at=$2, delivered_at=COALESCE(delivered_at,$2)
            WHERE provider_message_id=$1 AND status IN ('sent','delivered')`, [s.id, at])
      } else if (s.status === 'failed') {
        const { rows } = await pool.query<{ id: number }>(
          `UPDATE whatsapp_messages SET status='failed', failure_reason=$2
            WHERE provider_message_id=$1 AND status='sent' RETURNING id`,
          [s.id, (s.errors?.[0]?.title ?? 'failed').slice(0, 500)])
        // Meta accepted it, then failed to deliver: give the credit back.
        for (const r of rows) await refundMessage(r.id)
      }
    }
  } catch (err) {
    // A 5xx makes Meta send the event again later. Safe: every step can run twice — statuses only move
    // forward, a failed message is refunded once, opt-outs are upserts, the auto-reply is once a day.
    console.error('[whatsapp-webhook] processing failed, Meta will retry:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Temporary failure' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
