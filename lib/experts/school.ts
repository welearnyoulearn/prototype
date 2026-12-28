// Experts (#671), school side: how many psychologist sessions the school's students had, by month. Counts only: no
// names, classes, dates or notes, and nothing about which family booked. The school uses it to see that families use
// the service; it never learns who.
import type { Pool } from 'pg'

type Db = Pick<Pool, 'query'>
export const SCHOOL_MONTHS = 6

export async function schoolSessionCounts(db: Db, schoolId: number, now: Date = new Date()) {
  const { rows } = await db.query<{ month: string; held: number }>(
    `SELECT to_char(s.starts_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, COUNT(*)::int AS held
     FROM expert_bookings b JOIN expert_slots s ON s.id = b.slot_id JOIN experts e ON e.id = b.expert_id
     WHERE b.school_id = $1 AND e.kind = 'psychologist' AND b.status IN ('confirmed', 'completed')
       AND s.starts_at <= $2::timestamptz
       AND s.starts_at > $2::timestamptz - make_interval(months => $3 + 1)
     GROUP BY 1`, [schoolId, now.toISOString(), SCHOOL_MONTHS])
  const { rows: [up] } = await db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM expert_bookings b JOIN expert_slots s ON s.id = b.slot_id JOIN experts e ON e.id = b.expert_id
     WHERE b.school_id = $1 AND e.kind = 'psychologist' AND b.status = 'confirmed' AND s.starts_at > $2::timestamptz`, [schoolId, now.toISOString()])
  // The last six months, newest first, with zeros for months with no sessions.
  const ist = new Date(now.getTime() + 330 * 60_000)
  const months: { month: string; held: number }[] = []
  for (let i = 0; i < SCHOOL_MONTHS; i++) {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - i, 1))
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    months.push({ month: key, held: rows.find(r => r.month === key)?.held ?? 0 })
  }
  return { months, upcoming: up.n, total: months.reduce((a, m) => a + m.held, 0) }
}
