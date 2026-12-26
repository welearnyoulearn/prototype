import { after, NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { can, type StaffRole } from '@/lib/staff/roles'
import { deskUpdateProblem, deskUpdateSchema, statusAfterDeskReply, ticketNo, type EscalationLevel, type TicketStatus } from '@/lib/support/rules'
import { DESK_SCOPE, deskScope, loadMessages, mailAssignee, mailLevel, notifyOwner, staffedLevel, type TicketOwner } from '@/lib/support/service'
import { audited } from '@/lib/staff/auditedRoute'

type Ctx = { params: Promise<{ id: string }> }
const idSchema = z.coerce.number().int().positive().max(2147483647)

// Contact details come from the person's current record, so the team never calls an old number.
async function load(id: number, scope: [string | null, number]) {
  const { rows: [t] } = await pool.query<{ id: number }>(
    `SELECT t.id, t.subject, t.description, t.asked, t.category, t.status, t.priority, t.role, t.raised_by, t.source, t.handled_by,
            t.created_at, t.updated_at, t.resolved_at, t.closed_at,
            t.team, t.escalated_to, t.assigned_to, COALESCE(au.full_name, au.email) AS assigned_name,
            s.id AS school_id, s.name AS school_name, s.phone AS school_phone, s.email AS school_email,
            COALESCE(t.phone, te.phone, pa.phone) AS phone, COALESCE(u.email, te.email, pa.email) AS email,
            st.grade, st.section, st.roll_number, st.parent_name, st.parent_phone, st.parent_email
       FROM support_tickets t JOIN schools s ON s.id = t.school_id
       LEFT JOIN users au ON au.id = t.assigned_to LEFT JOIN users u ON u.id = t.user_id LEFT JOIN teachers te ON te.id = t.teacher_id
       LEFT JOIN parents pa ON pa.id = t.parent_id LEFT JOIN students st ON st.id = t.student_id
      WHERE ${DESK_SCOPE} AND t.id = $3`, [...scope, id])
  return t ? { ...t, no: ticketNo(t.id), messages: await loadMessages(id, true) } : null
}

// GET /api/platform/tickets/:id — a ticket with who to contact, what they asked the assistant, and all messages.
export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const session = await requirePlatformAdmin('tickets')
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = idSchema.safeParse((await ctx.params).id)
    if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
    await ensureDB()
    const ticket = await load(id.data, deskScope(session))
    return ticket ? NextResponse.json({ ticket }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
  } catch (err) {
    console.error('[platform/tickets/:id GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// PATCH /api/platform/tickets/:id { message?, internal?, status?, priority?, team?, assigned_to?, escalated_to? } — answer,
// add a private note, change status, hand it to a team or person, or pass it up. The person who raised it is notified of
// every public message and when the ticket is closed. `ticket` is null when it is no longer one the caller may see.
async function handlePATCH(req: NextRequest, ctx: Ctx) {
  const session = await requirePlatformAdmin('tickets')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idSchema.safeParse((await ctx.params).id)
  const body = deskUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!id.success || !body.success) return NextResponse.json({ error: body.error?.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const u = body.data
  const who = (session.displayName ?? 'WLYL team').slice(0, 200)
  const scope = deskScope(session)
  const db = await pool.connect().catch(() => null)
  if (!db) return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  let owner: TicketOwner, next: TicketStatus, before: TicketStatus, newAssignee: number | null = null, level: EscalationLevel | null = null
  try {
    await db.query('BEGIN')
    const { rows: [t] } = await db.query<TicketOwner & { status: TicketStatus; team: string; assigned_to: number | null }>(
      `SELECT t.id, t.school_id, t.role, t.user_id, t.teacher_id, t.parent_id, t.student_id, t.status, t.team, t.assigned_to
         FROM support_tickets t WHERE ${DESK_SCOPE} AND t.id = $3 FOR UPDATE`, [...scope, id.data])
    const problem = t && deskUpdateProblem(t.status, u)
    if (!t || problem) {
      await db.query('ROLLBACK')
      return NextResponse.json({ error: problem || 'Not found' }, { status: t ? 400 : 404 })
    }
    if (u.escalated_to === null && !can(session.platformRole, 'tickets.all')) {
      await db.query('ROLLBACK')
      return NextResponse.json({ error: 'Only a manager can give an escalated ticket back' }, { status: 403 })
    }
    if (u.assigned_to) {
      const { rows: [p] } = await db.query<{ platform_role: StaffRole | null }>(`SELECT platform_role FROM users WHERE id = $1 AND role = 'platform_admin' AND COALESCE(status, 'active') = 'active'`, [u.assigned_to])
      if (!can(p?.platform_role, 'tickets')) {
        await db.query('ROLLBACK')
        return NextResponse.json({ error: 'Choose an active team member' }, { status: 400 })
      }
    }
    if (u.escalated_to) level = await staffedLevel(db, u.escalated_to)
    if (u.escalated_to && !level) {
      await db.query('ROLLBACK')
      return NextResponse.json({ error: 'Nobody works at that level yet. Ask a founder to add someone in Team.' }, { status: 400 })
    }
    // A new team means a new owner, unless one was named. Whoever first answers an unowned ticket takes it.
    const assignee = u.assigned_to !== undefined ? u.assigned_to
      : u.team && u.team !== t.team ? null
      : t.assigned_to ?? (u.message && !u.internal ? session.userId : null)
    if (assignee && assignee !== t.assigned_to && assignee !== session.userId) newAssignee = assignee
    owner = t; before = t.status; next = statusAfterDeskReply(t.status, u)
    if (u.message) await db.query(`INSERT INTO support_ticket_messages (ticket_id, author, author_name, body, internal) VALUES ($1, 'support', $2, $3, $4)`, [t.id, who, u.message, u.internal])
    await db.query(
      `UPDATE support_tickets SET status = $2::varchar, priority = COALESCE($3, priority), handled_by = $4, updated_at = NOW(),
              team = COALESCE($5, team), assigned_to = $6, escalated_to = CASE WHEN $7::boolean THEN $8 WHEN $2::varchar = 'closed' THEN NULL ELSE escalated_to END,
              resolved_at = CASE WHEN $2::varchar = 'resolved' THEN COALESCE(resolved_at, NOW()) WHEN $2::varchar = 'closed' THEN resolved_at END,
              closed_at = CASE WHEN $2::varchar = 'closed' THEN COALESCE(closed_at, NOW()) END
        WHERE id = $1`, [t.id, next, u.priority ?? null, who, u.team ?? null, assignee, u.escalated_to !== undefined, level])
    await db.query('COMMIT')
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {})
    console.error('[platform/tickets/:id PATCH]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  } finally {
    db.release()
  }
  if (newAssignee) after(() => mailAssignee(newAssignee!, owner.id, who).catch(err => console.error('[support] assignee email failed', err)))
  if (level) after(() => mailLevel(level!, owner.id, who).catch(err => console.error('[support] pass-up email failed', err)))
  // The change is saved; a failed notification must not report it as lost.
  const no = ticketNo(owner.id)
  const told = next === 'resolved' && before !== 'resolved' ? [`${no}: solved`, 'We think this is fixed. Please check and confirm.']
    : next === 'closed' && before !== 'closed' ? [`${no}: closed`, 'Your support ticket is closed.']
    : u.message && !u.internal ? [`${no}: WLYL replied`, 'Open WLYL Help to read the reply.'] : null
  if (told) await notifyOwner(owner, told[0], told[1]).catch(err => console.error('[support] notify failed', err))
  try {
    return NextResponse.json({ ticket: await load(owner.id, scope) })
  } catch (err) {
    console.error('[platform/tickets/:id PATCH] reload', err)
    return NextResponse.json({ error: 'Saved, but the ticket could not be reloaded. Refresh the page.' }, { status: 500 })
  }
}

// Each successful change writes one line to Platform Admin → Audit Log (#618).
export const PATCH = audited(handlePATCH)
