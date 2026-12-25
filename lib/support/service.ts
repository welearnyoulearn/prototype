// Support tickets (#590): who is asking, and reading and writing their tickets.
import { after } from 'next/server'
import pool from '@/lib/db'
import { getParentSession, getSession, getStudentSession, getTeacherSession } from '@/lib/auth'
import { dispatchPendingPushes } from '@/lib/push'
import { escapeHtml, sendMail } from '@/lib/email'
import { legalInfo } from '@/lib/legalInfo'
import { can, type StaffRole } from '@/lib/staff/roles'
import { AUTO_CLOSE_DAYS, ESCALATION_LEVELS, TICKET_CATEGORY_LABEL, teamForCategory, ticketNo, type EscalationLevel, type NewTicket, type SupportRole, type TicketMessage, type TicketStatus, type TicketSummary, type TicketView } from './rules'

export type SupportActor = { role: SupportRole; id: number; schoolId: number; name: string }

const COLUMN = { 'school-admin': 'user_id', teacher: 'teacher_id', parent: 'parent_id', student: 'student_id' } as const

/** The signed-in person for the portal that is asking. The browser may hold several portals' cookies, so the portal names itself. */
export async function supportActor(role: SupportRole): Promise<SupportActor | null> {
  if (role === 'school-admin') {
    const s = await getSession()
    return s?.schoolId ? { role, id: s.userId, schoolId: s.schoolId, name: s.displayName ?? 'School office' } : null
  }
  if (role === 'teacher') {
    const s = await getTeacherSession()
    return s && { role, id: s.teacherId, schoolId: s.schoolId, name: s.name }
  }
  if (role === 'parent') {
    const s = await getParentSession()
    return s && { role, id: s.parentId, schoolId: s.schoolId, name: s.name || 'Parent' }
  }
  const s = await getStudentSession()
  return s && { role, id: s.studentId, schoolId: s.schoolId, name: s.name }
}

// The school is one client: its office staff share its tickets. Everyone else sees only their own.
function mine(a: SupportActor): { where: string; args: number[] } {
  return a.role === 'school-admin'
    ? { where: `t.role = 'school-admin' AND t.school_id = $1`, args: [a.schoolId] }
    : { where: `t.role = '${a.role}' AND t.school_id = $1 AND t.${COLUMN[a.role]} = $2`, args: [a.schoolId, a.id] }
}

type Row = Omit<TicketSummary, 'no'>
const summary = ({ id, ...r }: Row): TicketSummary => ({ id, no: ticketNo(id), ...r })
const SUMMARY = `t.id, t.subject, t.category, t.status, t.priority, t.raised_by, t.created_at, t.updated_at`

/** Resolved tickets nobody answered are closed when anyone next looks; there is no job to run. */
export async function closeStaleTickets(): Promise<void> {
  await pool.query(
    `UPDATE support_tickets SET status = 'closed', closed_at = NOW(), updated_at = NOW()
      WHERE status = 'resolved' AND resolved_at < NOW() - make_interval(days => $1)`, [AUTO_CLOSE_DAYS])
}

export async function listMyTickets(a: SupportActor): Promise<TicketSummary[]> {
  await closeStaleTickets()
  const m = mine(a)
  const { rows } = await pool.query<Row>(`SELECT ${SUMMARY} FROM support_tickets t WHERE ${m.where} ORDER BY (t.status = 'closed'), t.updated_at DESC LIMIT 100`, m.args)
  return rows.map(summary)
}

export async function loadMessages(ticketId: number, withInternal: boolean): Promise<TicketMessage[]> {
  const { rows } = await pool.query<TicketMessage>(
    `SELECT id, author AS "from", author_name AS name, body, internal, created_at FROM support_ticket_messages
      WHERE ticket_id = $1 AND ($2 OR NOT internal) ORDER BY id`, [ticketId, withInternal])
  return rows
}

export async function getMyTicket(a: SupportActor, id: number): Promise<TicketView | null> {
  const m = mine(a)
  const { rows: [t] } = await pool.query<Row & { description: string }>(
    `SELECT ${SUMMARY}, t.description FROM support_tickets t WHERE ${m.where} AND t.id = $${m.args.length + 1}`, [...m.args, id])
  if (!t) return null
  const messages = (await loadMessages(id, false)).map(({ id, from, name, body, created_at }) => ({ id, from, name: from === 'support' ? 'WLYL team' : name, body, created_at }))
  return { ...summary(t), description: t.description, messages }
}

export async function createTicket(a: SupportActor, t: NewTicket): Promise<TicketSummary> {
  // A child is never asked for a phone number: the team uses the contact the school already has.
  const phone = a.role === 'student' ? null : t.phone || null
  const category = t.category === 'billing' && a.role !== 'school-admin' ? 'other' : t.category
  const { rows: [row] } = await pool.query<Row>(
    `INSERT INTO support_tickets AS t (school_id, role, ${COLUMN[a.role]}, raised_by, phone, source, category, priority, subject, description, asked, team)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING ${SUMMARY}`,
    [a.schoolId, a.role, a.id, a.name.slice(0, 200), phone, t.source, category,
      t.urgent && a.role === 'school-admin' ? 'urgent' : 'normal', t.subject, t.description, t.asked?.length ? JSON.stringify(t.asked) : null, teamForCategory(category)])
  const made = summary(row)
  after(() => mailTeam(a, made).catch(err => console.error('[support] team email failed', err)))
  return made
}

// Names and the problem itself stay out of the email; the team reads them in Platform Admin.
async function mailTeam(a: SupportActor, t: TicketSummary): Promise<void> {
  const { rows: [school] } = await pool.query<{ name: string }>(`SELECT name FROM schools WHERE id = $1`, [a.schoolId])
  await sendMail(legalInfo().email, `${t.priority === 'urgent' ? 'URGENT ' : ''}New support ticket ${t.no}`,
    `<p>${escapeHtml(school?.name ?? 'A school')} (${a.role}) raised ticket <b>${t.no}</b>: ${TICKET_CATEGORY_LABEL[t.category]}.</p><p>Open Platform Admin → Support Tickets to answer it.</p>`,
    { schoolId: null, source: 'email.support_ticket' })
}

/** Runs `change` on one of the person's own tickets with the row locked. Null when it is not theirs. */
async function withMine<T>(a: SupportActor, id: number, change: (db: { query: typeof pool.query }, status: TicketStatus) => Promise<T>): Promise<T | null> {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const m = mine(a)
    const { rows: [t] } = await db.query<{ status: TicketStatus }>(`SELECT t.status FROM support_tickets t WHERE ${m.where} AND t.id = $${m.args.length + 1} FOR UPDATE`, [...m.args, id])
    const out = t ? await change(db as unknown as { query: typeof pool.query }, t.status) : null
    await db.query('COMMIT')
    return out
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    db.release()
  }
}

export function replyToMyTicket(a: SupportActor, id: number, message: string, next: (s: TicketStatus) => TicketStatus): Promise<'ok' | 'closed' | null> {
  return withMine(a, id, async (db, status) => {
    if (status === 'closed') return 'closed' as const
    await db.query(`INSERT INTO support_ticket_messages (ticket_id, author, author_name, body) VALUES ($1, 'user', $2, $3)`, [id, a.name.slice(0, 200), message])
    await db.query(`UPDATE support_tickets SET status = $2, resolved_at = NULL, updated_at = NOW() WHERE id = $1`, [id, next(status)])
    return 'ok' as const
  })
}

export function closeMyTicket(a: SupportActor, id: number): Promise<'ok' | null> {
  return withMine(a, id, async (db, status) => {
    if (status !== 'closed') await db.query(`UPDATE support_tickets SET status = 'closed', closed_at = NOW(), updated_at = NOW() WHERE id = $1`, [id])
    return 'ok' as const
  })
}

/** Which tickets a staff member may open: all of them, or their team's and the ones given to them. `$1` is null for
 *  everything, else their role (the team has the same name); `$2` is their user id. */
export const DESK_SCOPE = `($1::text IS NULL OR t.team = $1 OR t.assigned_to = $2)`
export const deskScope = (s: { userId: number; platformRole?: StaffRole }): [string | null, number] => [can(s.platformRole, 'tickets.all') ? null : s.platformRole ?? '', s.userId]

/** Tells a staff member a ticket is now theirs. The problem itself stays out of the email. */
export async function mailAssignee(userId: number, id: number, from: string): Promise<void> {
  const { rows: [u] } = await pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [userId])
  if (u?.email) await sendMail(u.email, `Ticket ${ticketNo(id)} is yours`, `<p>${escapeHtml(from)} gave you ticket <b>${ticketNo(id)}</b>.</p><p>Open Platform Admin → Support Tickets → Mine.</p>`, { schoolId: null, source: 'email.support_ticket' })
}

/** The first level from `from` upwards where somebody works: a ticket must never be passed up to nobody. */
export async function staffedLevel(db: Pick<typeof pool, 'query'>, from: EscalationLevel): Promise<EscalationLevel | null> {
  const { rows } = await db.query<{ r: string }>(`SELECT DISTINCT platform_role AS r FROM users WHERE role = 'platform_admin' AND COALESCE(status, 'active') = 'active' AND platform_role = ANY($1)`, [[...ESCALATION_LEVELS]])
  return ESCALATION_LEVELS.slice(ESCALATION_LEVELS.indexOf(from)).find(l => rows.some(x => x.r === l)) ?? null
}

/** Tells everyone at that level that a ticket waits for their decision. The problem itself stays out of the email. */
export async function mailLevel(level: EscalationLevel, id: number, from: string): Promise<void> {
  const { rows } = await pool.query<{ email: string }>(`SELECT email FROM users WHERE role = 'platform_admin' AND COALESCE(status, 'active') = 'active' AND platform_role = $1`, [level])
  await Promise.allSettled(rows.map(u => sendMail(u.email, `Ticket ${ticketNo(id)} needs your decision`,
    `<p>${escapeHtml(from)} passed ticket <b>${ticketNo(id)}</b> up to you.</p><p>Open Platform Admin → Home. It is under “Waiting for your decision”.</p>`, { schoolId: null, source: 'email.support_ticket' })))
}

export type TicketOwner = { id: number; school_id: number; role: SupportRole; user_id: number | null; teacher_id: number | null; parent_id: number | null; student_id: number | null }

/** Tells the person who raised it, in their portal's bell and as a push on their phone. */
export async function notifyOwner(t: TicketOwner, title: string, message: string): Promise<void> {
  const [column, id] = t.role === 'school-admin' ? ['recipient_school_id', t.school_id]
    : t.role === 'teacher' ? ['recipient_teacher_id', t.teacher_id]
    : t.role === 'parent' ? ['recipient_parent_id', t.parent_id] : ['recipient_student_id', t.student_id]
  await pool.query(
    `INSERT INTO notifications (school_id, ${column}, type, title, message, data) VALUES ($1, $2, 'support_ticket', $3, $4, $5)`,
    [t.school_id, id, title, message, JSON.stringify({ ticket_id: t.id })])
  after(() => dispatchPendingPushes())
}
