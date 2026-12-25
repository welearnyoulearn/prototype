import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ensureDB } from '@/lib/db'
import { reserveCount } from '@/lib/authRateLimit'
import { statusAfterCustomerReply, SUPPORT_ROLES, ticketActionSchema } from '@/lib/support/rules'
import { closeMyTicket, getMyTicket, replyToMyTicket, supportActor } from '@/lib/support/service'

type Ctx = { params: Promise<{ id: string }> }
const idSchema = z.coerce.number().int().positive().max(2147483647)
const roleSchema = z.enum(SUPPORT_ROLES)

// GET /api/support/tickets/:id?role= — one of the person's own tickets with its messages. Team notes are never included.
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const id = idSchema.safeParse((await ctx.params).id)
    const role = roleSchema.safeParse(req.nextUrl.searchParams.get('role'))
    if (!id.success || !role.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    await ensureDB()
    const actor = await supportActor(role.data)
    if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const ticket = await getMyTicket(actor, id.data)
    return ticket ? NextResponse.json({ ticket }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
  } catch (err) {
    console.error('[support/tickets/:id GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/support/tickets/:id { role, action: 'reply', message } | { role, action: 'close' }
// A reply on a resolved ticket reopens it; a closed ticket takes no more messages.
export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const id = idSchema.safeParse((await ctx.params).id)
    const body = ticketActionSchema.safeParse(await req.json().catch(() => null))
    if (!id.success || !body.success) return NextResponse.json({ error: body.error?.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
    await ensureDB()
    const actor = await supportActor(body.data.role)
    if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (body.data.action === 'reply' && !await reserveCount(`support-reply:${actor.role}:${actor.id}:${new Date().toISOString().slice(0, 13)}`, 30)) {
      return NextResponse.json({ error: 'Too many messages. Please try again later.' }, { status: 429 })
    }
    const done = body.data.action === 'close' ? await closeMyTicket(actor, id.data)
      : await replyToMyTicket(actor, id.data, body.data.message, statusAfterCustomerReply)
    if (!done) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (done === 'closed') return NextResponse.json({ error: 'This ticket is closed. Please raise a new one.' }, { status: 409 })
    return NextResponse.json({ ticket: await getMyTicket(actor, id.data) })
  } catch (err) {
    console.error('[support/tickets/:id POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
