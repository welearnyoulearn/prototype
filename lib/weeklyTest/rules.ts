// Pure rules for the Weekly Test: the week's timetable, how the 30 questions are chosen, and ranking.
// No database access, so every rule is unit-tested in rules.test.ts.
import { createHash } from 'node:crypto'
import { addDays, istInstant, istNow } from '../dailyQuizRules'

export const TOTAL_QUESTIONS = 30
/** Half of the test comes from the week's daily quizzes; the other half is new to the class, from the question bank. */
export const DAILY_QUESTIONS = 15

const OPEN_TIME = '07:00' // Sunday
const CLOSE_TIME = '21:00' // Tuesday
const RESULTS_TIME = '07:00' // Wednesday
/** Notices go out at these times on every day the test is open. The first one says it is open, the others remind. */
const NOTICE_TIMES = ['07:00', '16:00', '20:00']
/** Vercel's Hobby plan runs a job at any moment of its UTC hour, which starts at half past in India: 4 PM can be 3:30. */
const NOTICE_EARLY_MS = 30 * 60_000
/** A notice missed for longer than this is dropped, so a late run never wakes anyone at night. */
const NOTICE_LATE_MS = 2 * 60 * 60_000
/** Tests are made in the last hour before the opening, so topics marked on Saturday evening count. */
const PREPARE_BEFORE_OPEN_MS = 60 * 60_000

export type Round = {
  /** The Sunday the test opens on. */
  weekStart: string
  /** The week it covers: the Sunday before to the Saturday before (inclusive). */
  coversFrom: string; coversTo: string
  opensAt: Date; closesAt: Date
  /** When the class ranking comes out. A student's own score doesn't wait for it. */
  resultsAt: Date
}

export function roundFor(sunday: string): Round {
  return {
    weekStart: sunday,
    coversFrom: addDays(sunday, -7), coversTo: addDays(sunday, -1),
    opensAt: istInstant(sunday, OPEN_TIME),
    closesAt: istInstant(addDays(sunday, 2), CLOSE_TIME),
    resultsAt: istInstant(addDays(sunday, 3), RESULTS_TIME),
  }
}

/** The latest round that has opened: this week's from Sunday 7 AM, last week's before that. */
export function currentRound(now: Date): Round {
  const today = istNow(now).date
  const round = roundFor(addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay()))
  return now < round.opensAt ? roundFor(addDays(round.weekStart, -7)) : round
}

export const nextRound = (r: Round): Round => roundFor(addDays(r.weekStart, 7))

export type Phase = 'open' | 'marking' | 'results'
export function phaseOf(r: Pick<Round, 'closesAt' | 'resultsAt'>, now: Date): Phase {
  return now < r.closesAt ? 'open' : now < r.resultsAt ? 'marking' : 'results'
}

/** The round whose tests should be made now, if they don't exist yet. Null = nothing to do. */
export function roundToPrepare(now: Date): Round | null {
  const current = currentRound(now)
  if (phaseOf(current, now) === 'open') return current
  const next = nextRound(current)
  return next.opensAt.getTime() - now.getTime() <= PREPARE_BEFORE_OPEN_MS ? next : null
}

export type Notice = { kind: 'open' | 'reminder'; at: Date; lastDay: boolean; lastHour: boolean }

/** The notice due now for the open test: Sunday, Monday and Tuesday at 7 AM, 4 PM and 8 PM, or up to half an hour before. Null = none. */
export function noticeDue(now: Date): Notice | null {
  const round = currentRound(now)
  if (phaseOf(round, now) !== 'open') return null
  const today = istNow(now).date
  const time = NOTICE_TIMES.findLast(t => istInstant(today, t).getTime() - NOTICE_EARLY_MS <= now.getTime())
  if (!time) return null
  const at = istInstant(today, time)
  if (now.getTime() - at.getTime() > NOTICE_LATE_MS) return null
  return {
    kind: at.getTime() === round.opensAt.getTime() ? 'open' : 'reminder', at,
    lastDay: today === istNow(round.closesAt).date,
    lastHour: round.closesAt.getTime() - at.getTime() <= 60 * 60_000,
  }
}

// ── Choosing questions ────────────────────────────────────────────────────────
/** `n` items, taking one from each group in turn so no subject is crowded out. Keeps each group's own order. */
export function balancedPick<T>(items: T[], n: number, groupOf: (item: T) => string): T[] {
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(groupOf(item), [...(groups.get(groupOf(item)) ?? []), item])
  const picked: T[] = []
  for (let i = 0; picked.length < n; i++) {
    const row = [...groups.values()].filter(g => i < g.length).map(g => g[i])
    if (!row.length) break
    picked.push(...row.slice(0, n - picked.length))
  }
  return picked
}

export type Candidate = { subject: string; fingerprint: string }
export type Source = 'daily' | 'bank' | 'earlier'

/**
 * The test's questions: 15 from the week's daily quizzes and 15 new to the class from the question bank. A gap is
 * filled from what is left of this week's questions, then from each list in `earlier`, in that order (the previous
 * week's daily quizzes come first). Never the same question twice. Fewer than 30 only when everything is used up.
 */
export function composeTest<T extends Candidate>(pools: { daily: T[]; bank: T[]; earlier: T[][] }): { source: Source; question: T }[] {
  const used = new Set<string>()
  const chosen: { source: Source; question: T }[] = []
  const take = (source: Source, pool: T[], n: number) => {
    const free: T[] = []
    const seen = new Set(used)
    for (const q of pool) if (!seen.has(q.fingerprint)) { seen.add(q.fingerprint); free.push(q) }
    for (const question of balancedPick(free, n, q => q.subject)) { used.add(question.fingerprint); chosen.push({ source, question }) }
  }
  const left = () => TOTAL_QUESTIONS - chosen.length
  take('daily', pools.daily, DAILY_QUESTIONS)
  take('bank', pools.bank, left())
  take('daily', pools.daily, left())
  for (const pool of pools.earlier) take('earlier', pool, left())
  return chosen
}

/** Each student gets the same questions in their own order, the same every time they open the test. */
export function studentOrder<T extends { id: number }>(questions: T[], studentId: number): T[] {
  const key = (id: number) => createHash('md5').update(`${studentId}:${id}`).digest('hex')
  return questions.map(q => ({ q, k: key(q.id) })).sort((a, b) => a.k.localeCompare(b.k)).map(x => x.q)
}

// ── Ranking ───────────────────────────────────────────────────────────────────
/** Highest score first. Equal scores share a rank and the next rank is skipped (1, 2, 2, 4). */
export function rankByScore<T extends { name: string; score: number }>(rows: T[]): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  let rank = 0
  return sorted.map((r, i) => {
    if (i === 0 || r.score !== sorted[i - 1].score) rank = i + 1
    return { ...r, rank }
  })
}
