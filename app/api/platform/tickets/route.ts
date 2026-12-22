import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { SUPPORT_ROLES, TICKET_STATUSES, ticketIdFrom, ticketNo } from '@/lib/support/rules'
import { closeStaleTickets } from '@/lib/support/service'

const query = z.object({
  status: z.enum(['active', 'all', ...TICKET_STATUSES]).default('active'),
  role: z.enum(SUPPORT_ROLES).optional(),
  q: z.string().trim().max(100).default(''),
})

// GET /api/platform/tickets?status=active&role=&q= — the WLYL team's ticket queue. Platform admins only.
// "active" is everything not resolved or closed. q finds a ticket number, a school or words in the title.
export async function GET(req: NextRequest) {
  try {
    if (!await requirePlatformAdmin()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const sp = req.nextUrl.searchParams
    const p = query.safeParse({ status: sp.get('status') ?? undefined, role: sp.get('role') || undefined, q: sp.get('q') ?? undefined })
    if (!p.success) return NextResponse.json({ error: 'Invalid filter' }, { status: 400 })
    await ensureDB()
    await closeStaleTickets()
    const { status, role, q } = p.data
    const id = ticketIdFrom(q)
    const [{ rows }, { rows: counts }] = await Promise.all([
      pool.query<{ id: number }>(
        `SELECT t.id, t.subject, t.category, t.status, t.priority, t.role, t.raised_by, t.source, t.handled_by, t.created_at, t.updated_at, s.name AS school_name
           FROM support_tickets t JOIN schools s ON s.id = t.school_id
          WHERE ($1::int IS NOT NULL AND t.id = $1)
             OR ($1::int IS NULL AND ($2 = 'all' OR ($2 = 'active' AND t.status IN ('open', 'in_progress', 'waiting')) OR t.status = $2)
                 AND ($3::text IS NULL OR t.role = $3)
                 AND ($4 = '' OR t.subject ILIKE '%' || $4 || '%' OR s.name ILIKE '%' || $4 || '%' OR t.raised_by ILIKE '%' || $4 || '%'))
          ORDER BY (t.status = 'open') DESC, (t.priority = 'urgent') DESC, t.updated_at DESC LIMIT 200`,
        [id, status, role ?? null, q.replace(/[\\%_]/g, '\\$&')]),
      pool.query<{ status: string; n: number }>(`SELECT status, COUNT(*)::int AS n FROM support_tickets GROUP BY status`),
    ])
    return NextResponse.json({ tickets: rows.map(r => ({ ...r, no: ticketNo(r.id) })), counts: Object.fromEntries(counts.map(c => [c.status, c.n])) })
  } catch (err) {
    console.error('[platform/tickets GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
