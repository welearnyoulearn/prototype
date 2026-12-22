import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { deskUpdateProblem, deskUpdateSchema, statusAfterDeskReply, ticketNo, type TicketStatus } from '@/lib/support/rules'
import { loadMessages, notifyOwner, type TicketOwner } from '@/lib/support/service'

type Ctx = { params: Promise<{ id: string }> }
const idSchema = z.coerce.number().int().positive().max(2147483647)

// Contact details come from the person's current record, so the team never calls an old number.
async function load(id: number) {
  const { rows: [t] } = await pool.query<{ id: number }>(
    `SELECT t.id, t.subject, t.description, t.asked, t.category, t.status, t.priority, t.role, t.raised_by, t.source, t.handled_by,
            t.created_at, t.updated_at, t.resolved_at, t.closed_at,
            s.id AS school_id, s.name AS school_name, s.phone AS school_phone, s.email AS school_email,
            COALESCE(t.phone, te.phone, pa.phone) AS phone, COALESCE(u.email, te.email, pa.email) AS email,
            st.grade, st.section, st.roll_number, st.parent_name, st.parent_phone, st.parent_email
       FROM support_tickets t JOIN schools s ON s.id = t.school_id
       LEFT JOIN users u ON u.id = t.user_id LEFT JOIN teachers te ON te.id = t.teacher_id
       LEFT JOIN parents pa ON pa.id = t.parent_id LEFT JOIN students st ON st.id = t.student_id
      WHERE t.id = $1`, [id])
  return t ? { ...t, no: ticketNo(t.id), messages: await loadMessages(id, true) } : null
}

// GET /api/platform/tickets/:id — a ticket with who to contact, what they asked the assistant, and all messages.
export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    if (!await requirePlatformAdmin()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = idSchema.safeParse((await ctx.params).id)
    if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    await ensureDB()
    const ticket = await load(id.data)
    return ticket ? NextResponse.json({ ticket }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
  } catch (err) {
    console.error('[platform/tickets/:id GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// PATCH /api/platform/tickets/:id { message?, internal?, status?, priority? } — answer, add a private note, change
// status. The person is notified of every public message and when the ticket is closed.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idSchema.safeParse((await ctx.params).id)
  const body = deskUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!id.success || !body.success) return NextResponse.json({ error: body.error?.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const u = body.data
  const who = (session.displayName ?? 'WLYL team').slice(0, 200)
  const db = await pool.connect().catch(() => null)
  if (!db) return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  let owner: TicketOwner, next: TicketStatus, before: TicketStatus
  try {
    await db.query('BEGIN')
    const { rows: [t] } = await db.query<TicketOwner & { status: TicketStatus }>(
      `SELECT id, school_id, role, user_id, teacher_id, parent_id, student_id, status FROM support_tickets WHERE id = $1 FOR UPDATE`, [id.data])
    const problem = t && deskUpdateProblem(t.status, u)
    if (!t || problem) {
      await db.query('ROLLBACK')
      return NextResponse.json({ error: problem || 'Not found' }, { status: t ? 400 : 404 })
    }
    owner = t; before = t.status; next = statusAfterDeskReply(t.status, u)
    if (u.message) await db.query(`INSERT INTO support_ticket_messages (ticket_id, author, author_name, body, internal) VALUES ($1, 'support', $2, $3, $4)`, [t.id, who, u.message, u.internal])
    await db.query(
      `UPDATE support_tickets SET status = $2::varchar, priority = COALESCE($3, priority), handled_by = $4, updated_at = NOW(),
              resolved_at = CASE WHEN $2::varchar = 'resolved' THEN COALESCE(resolved_at, NOW()) WHEN $2::varchar = 'closed' THEN resolved_at END,
              closed_at = CASE WHEN $2::varchar = 'closed' THEN COALESCE(closed_at, NOW()) END
        WHERE id = $1`, [t.id, next, u.priority ?? null, who])
    await db.query('COMMIT')
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {})
    console.error('[platform/tickets/:id PATCH]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  } finally {
    db.release()
  }
  // The change is saved; a failed notification must not report it as lost.
  const no = ticketNo(owner.id)
  const told = next === 'resolved' && before !== 'resolved' ? [`${no}: solved`, 'We think this is fixed. Please check and confirm.']
    : next === 'closed' && before !== 'closed' ? [`${no}: closed`, 'Your support ticket is closed.']
    : u.message && !u.internal ? [`${no}: WLYL replied`, 'Open WLYL Help to read the reply.'] : null
  if (told) await notifyOwner(owner, told[0], told[1]).catch(err => console.error('[support] notify failed', err))
  try {
    return NextResponse.json({ ticket: await load(owner.id) })
  } catch (err) {
    console.error('[platform/tickets/:id PATCH] reload', err)
    return NextResponse.json({ error: 'Saved, but the ticket could not be reloaded. Refresh the page.' }, { status: 500 })
  }
}
