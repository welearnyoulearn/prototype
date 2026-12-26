import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { SUPPORT_ROLES, TICKET_STATUSES, TICKET_TEAMS, ticketIdFrom, ticketNo } from '@/lib/support/rules'
import { DESK_SCOPE, closeStaleTickets, deskScope } from '@/lib/support/service'

const query = z.object({
  status: z.enum(['active', 'all', ...TICKET_STATUSES]).default('active'),
  role: z.enum(SUPPORT_ROLES).optional(),
  team: z.enum(TICKET_TEAMS).optional(),
  view: z.enum(['mine', 'unassigned', 'escalated', 'for_me']).optional(),
  q: z.string().trim().max(100).default(''),
})

// GET /api/platform/tickets?status=active&view=&team=&role=&q= — the ticket queue. Staff see their own team's tickets and
// the ones given to them; support and managers see all.
// "active" is everything not resolved or closed. q finds a ticket number, a school or words in the title.
export async function GET(req: NextRequest) {
  try {
    const session = await requirePlatformAdmin('tickets')
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const sp = req.nextUrl.searchParams
    const p = query.safeParse({ status: sp.get('status') ?? undefined, role: sp.get('role') || undefined, team: sp.get('team') || undefined, view: sp.get('view') || undefined, q: sp.get('q') ?? undefined })
    if (!p.success) return NextResponse.json({ error: 'Invalid filter' }, { status: 400 })
    await ensureDB()
    await closeStaleTickets()
    const { status, role, team, view, q } = p.data
    const scope = deskScope(session)
    const id = ticketIdFrom(q)
    const [{ rows }, { rows: counts }] = await Promise.all([
      pool.query<{ id: number }>(
        `SELECT t.id, t.subject, t.category, t.status, t.priority, t.role, t.raised_by, t.source, t.handled_by, t.created_at, t.updated_at, s.name AS school_name,
                t.team, t.escalated_to, t.assigned_to, COALESCE(au.full_name, au.email) AS assigned_name
           FROM support_tickets t JOIN schools s ON s.id = t.school_id LEFT JOIN users au ON au.id = t.assigned_to
          WHERE ${DESK_SCOPE} AND (($3::int IS NOT NULL AND t.id = $3)
             OR ($3::int IS NULL AND ($4 = 'all' OR ($4 = 'active' AND t.status IN ('open', 'in_progress', 'waiting')) OR t.status = $4)
                 AND ($5::text IS NULL OR t.role = $5)
                 AND ($6 = '' OR t.subject ILIKE '%' || $6 || '%' OR s.name ILIKE '%' || $6 || '%' OR t.raised_by ILIKE '%' || $6 || '%')
                 AND ($7::text IS NULL OR t.team = $7)
                 AND ($8::text IS NULL OR ($8 = 'mine' AND t.assigned_to = $2) OR ($8 = 'unassigned' AND t.assigned_to IS NULL) OR ($8 = 'escalated' AND t.escalated_to IS NOT NULL) OR ($8 = 'for_me' AND t.escalated_to = $9))))
          ORDER BY (t.escalated_to IS NOT NULL AND t.status <> 'closed') DESC, (t.status = 'open') DESC, (t.priority = 'urgent') DESC, t.updated_at DESC LIMIT 200`,
        [...scope, id, status, role ?? null, q.replace(/[\\%_]/g, '\\$&'), team ?? null, view ?? null, session.platformRole ?? '']),
      pool.query<{ status: string; n: number }>(`SELECT t.status, COUNT(*)::int AS n FROM support_tickets t WHERE ${DESK_SCOPE} GROUP BY t.status`, scope),
    ])
    return NextResponse.json({ tickets: rows.map(r => ({ ...r, no: ticketNo(r.id) })), counts: Object.fromEntries(counts.map(c => [c.status, c.n])) })
  } catch (err) {
    console.error('[platform/tickets GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
