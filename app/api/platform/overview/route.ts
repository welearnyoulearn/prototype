import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { addDays } from '@/lib/planExpiry'
import { todayIST } from '@/lib/istDate'
import { LATE_HOURS, TICKET_TEAMS, ticketNo } from '@/lib/support/rules'

const RENEWAL_DAYS = 30

// GET /api/platform/overview — the first screen for founders and managers: what waits for their decision, how each team is
// doing, plans ending soon and schools that are not set up.
export async function GET() {
  try {
    const session = await requirePlatformAdmin('overview')
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const today = todayIST()
    const late = `(t.status IN ('open', 'in_progress') AND t.updated_at < NOW() - make_interval(hours => CASE WHEN t.priority = 'urgent' THEN ${LATE_HOURS.urgent} ELSE ${LATE_HOURS.normal} END))`
    const [decisions, teams, plans, setup, growth] = await Promise.all([
      pool.query<{ id: number; subject: string; school_name: string; team: string; priority: string; updated_at: string; note: string | null }>(
        `SELECT t.id, t.subject, t.team, t.priority, t.updated_at, s.name AS school_name,
                (SELECT m.body FROM support_ticket_messages m WHERE m.ticket_id = t.id AND m.internal ORDER BY m.id DESC LIMIT 1) AS note
           FROM support_tickets t JOIN schools s ON s.id = t.school_id
          WHERE t.escalated_to = $1 AND t.status <> 'closed' ORDER BY (t.priority = 'urgent') DESC, t.updated_at LIMIT 20`, [session.platformRole]),
      pool.query<{ team: string; open: number; unowned: number; late: number }>(
        `SELECT t.team, COUNT(*)::int AS open, (COUNT(*) FILTER (WHERE t.assigned_to IS NULL))::int AS unowned, (COUNT(*) FILTER (WHERE ${late}))::int AS late
           FROM support_tickets t WHERE t.status IN ('open', 'in_progress', 'waiting') GROUP BY t.team`),
      pool.query<{ id: number; name: string; end_date: string; request: string | null }>(
        `SELECT s.id, s.name, s.plan_end_date::text AS end_date, r.status AS request
           FROM schools s JOIN school_subscriptions ss ON ss.school_id = s.id AND ss.tier <> 'none'
           LEFT JOIN plan_renewal_requests r ON r.school_id = s.id AND r.status IN ('open', 'contacted')
          WHERE s.deleted_at IS NULL AND s.status = 'active' AND s.plan_end_date <= $1::date ORDER BY s.plan_end_date LIMIT 50`, [addDays(today, RENEWAL_DAYS)]),
      pool.query<{ id: number; name: string; created_at: string }>(
        `SELECT s.id, s.name, s.created_at FROM schools s WHERE s.deleted_at IS NULL AND s.status = 'active'
            AND (NOT EXISTS (SELECT 1 FROM teachers x WHERE x.school_id = s.id AND x.status = 'active')
              OR NOT EXISTS (SELECT 1 FROM students x WHERE x.school_id = s.id AND x.status = 'active'))
          ORDER BY s.created_at DESC LIMIT 50`),
      pool.query<{ active: number; added: number }>(
        `SELECT (COUNT(*) FILTER (WHERE status = 'active'))::int AS active, (COUNT(*) FILTER (WHERE created_at >= date_trunc('month', NOW())))::int AS added FROM schools WHERE deleted_at IS NULL`),
    ])
    const byTeam = new Map(teams.rows.map(r => [r.team, r]))
    return NextResponse.json({
      decisions: decisions.rows.map(d => ({ ...d, no: ticketNo(d.id) })),
      teams: TICKET_TEAMS.map(team => byTeam.get(team) ?? { team, open: 0, unowned: 0, late: 0 }),
      plans: plans.rows.map(p => ({ ...p, ended: p.end_date < today })),
      setup: setup.rows, schools: growth.rows[0],
    })
  } catch (err) {
    console.error('[platform/overview]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
