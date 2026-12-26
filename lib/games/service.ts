// Student games: what a student sees, and saving a finished game. Scores come from the browser, so the route bounds
// them (lib/games/schema.ts); they are personal bests only and award no points.
import type { Pool } from 'pg'
import { todayIST } from '../istDate'
import { GAME_CATALOG, GAME_CATEGORIES } from './catalog'
import type { GameResultInput } from './schema'

type Db = Pick<Pool, 'query'>
type Student = { studentId: number; schoolId: number }

const liveGames = () => GAME_CATALOG.filter(g => g.status === 'live')

export async function listGamesForStudent(db: Db, { studentId, schoolId }: Student) {
  const { rows } = await db.query<{ game_key: string; best: number; last_played: string; daily_done: boolean }>(
    `SELECT game_key, MAX(score)::int AS best, MAX(played_on)::text AS last_played,
            BOOL_OR(mode = 'daily' AND played_on = $3::date) AS daily_done
       FROM student_game_results WHERE student_id = $1 AND school_id = $2 GROUP BY game_key`,
    [studentId, schoolId, todayIST()])
  const stats = new Map(rows.map(r => [r.game_key, r]))
  const live = liveGames()
  return {
    games: live.map(({ key, title, blurb, category, icon, color, modes }) => {
      const s = stats.get(key)
      return {
        key, title, blurb, category, icon, color, modes,
        best: s?.best ?? null, lastPlayed: s?.last_played ?? null, dailyDone: s?.daily_done ?? false,
      }
    }),
    categories: GAME_CATEGORIES.filter(c => live.some(g => g.category === c.key)),
  }
}

export type StudentGamesView = Awaited<ReturnType<typeof listGamesForStudent>>
export type StudentGame = StudentGamesView['games'][number]

/** The IST date (YYYY-MM-DD) of an instant. */
export const istDateOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

/** A second daily for the same game and IST day violates the partial unique index (Postgres error 23505).
 * A run synced later from the Student app counts on the IST day it was played (`playedAt`). */
export async function saveGameResult(db: Db, p: Student & GameResultInput) {
  const today = todayIST()
  const playedOn = p.playedAt ? istDateOf(p.playedAt) : today
  // The sub-selects see the table as it was before this insert, so previous_best excludes the new row.
  const { rows } = await db.query<{ previous_best: number | null; daily_done: boolean }>(
    `WITH ins AS (
       INSERT INTO student_game_results (school_id, student_id, game_key, mode, score, level, duration_ms, meta, played_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     )
     SELECT MAX(score)::int AS previous_best,
            (($4 = 'daily' AND $9::date = $10::date) OR COALESCE(BOOL_OR(mode = 'daily' AND played_on = $10::date), false)) AS daily_done
       FROM student_game_results WHERE student_id = $2 AND school_id = $1 AND game_key = $3`,
    [p.schoolId, p.studentId, p.gameKey, p.mode, p.score, p.level, p.durationMs, p.meta ? JSON.stringify(p.meta) : null, playedOn, today])
  const previous = rows[0].previous_best
  return {
    best: Math.max(previous ?? 0, p.score),
    isBest: previous === null || p.score > previous,
    dailyDone: rows[0].daily_done,
  }
}
