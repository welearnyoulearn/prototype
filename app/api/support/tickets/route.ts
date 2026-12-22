import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ensureDB } from '@/lib/db'
import { reserveCount } from '@/lib/authRateLimit'
import { newTicketSchema, SUPPORT_ROLES, TICKETS_PER_DAY } from '@/lib/support/rules'
import { createTicket, listMyTickets, supportActor } from '@/lib/support/service'

const roleSchema = z.enum(SUPPORT_ROLES)

// GET /api/support/tickets?role=parent — the signed-in person's own tickets (school office staff share the school's).
export async function GET(req: NextRequest) {
  try {
    const role = roleSchema.safeParse(req.nextUrl.searchParams.get('role'))
    if (!role.success) return NextResponse.json({ error: 'role is required' }, { status: 400 })
    await ensureDB()
    const actor = await supportActor(role.data)
    if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    return NextResponse.json({ tickets: await listMyTickets(actor) })
  } catch (err) {
    console.error('[support/tickets GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/support/tickets — raise a ticket to the WLYL team. Identity and school come from the session.
export async function POST(req: NextRequest) {
  try {
    const body = newTicketSchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid ticket' }, { status: 400 })
    await ensureDB()
    const actor = await supportActor(body.data.role)
    if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await reserveCount(`support-ticket:${actor.role}:${actor.id}:${new Date().toISOString().slice(0, 10)}`, TICKETS_PER_DAY)) {
      return NextResponse.json({ error: 'You have raised many tickets today. Add a message to one of your open tickets instead.' }, { status: 429 })
    }
    return NextResponse.json({ ticket: await createTicket(actor, body.data) }, { status: 201 })
  } catch (err) {
    console.error('[support/tickets POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
