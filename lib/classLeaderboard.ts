// The Class Circle leaderboard: every reward point a student has ever earned, ranked within their own class.
//
// It only reads student_points, the one ledger every feature pays into (daily quiz, doubts, newspaper, exams), so a
// feature that starts paying points is counted without a change here. Store orders and their refunds are left out:
// spending points must not lower a student's rank. The rank rule is the quiz board's (equal points share a rank).

import pool from './db'
import { rankByPoints } from './quizRewardsRules'
import { REDEEM_ACTION, REFUND_ACTION } from './rewardRules'

export type ClassLeaderboardRow = { rank: number; name: string; points: number; isMe: boolean }
export type ClassLeaderboard = { grade: string; section: string | null; me: { rank: number; points: number }; rows: ClassLeaderboardRow[] }

/** The class is looked up from the student, never passed in. Null when the student isn't active in this school. */
export async function classLeaderboard(studentId: number, schoolId: number): Promise<ClassLeaderboard | null> {
  const { rows } = await pool.query<{ id: number; name: string; grade: string; section: string | null; points: number }>(`
    SELECT s.id, s.name, s.grade, s.section, COALESCE(SUM(p.points), 0)::int AS points
    FROM students me
    JOIN students s ON s.school_id = me.school_id AND s.grade = me.grade AND s.section IS NOT DISTINCT FROM me.section AND s.status = 'active'
    LEFT JOIN student_points p ON p.student_id = s.id AND p.school_id = s.school_id AND p.action_type <> ALL($3::text[])
    WHERE me.id = $1 AND me.school_id = $2 AND me.status = 'active'
    GROUP BY s.id
  `, [studentId, schoolId, [REDEEM_ACTION, REFUND_ACTION]])
  const ranked = rankByPoints(rows)
  const me = ranked.find(r => r.id === studentId)
  if (!me) return null
  return {
    grade: me.grade, section: me.section, me: { rank: me.rank, points: me.points },
    // No student ids: classmates need only a name, points and a rank.
    rows: ranked.map(r => ({ rank: r.rank, name: r.name, points: r.points, isMe: r.id === studentId })),
  }
}
