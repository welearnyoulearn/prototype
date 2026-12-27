// Daily mood check-in (#656). Pure rules: no database, so the server, the screens and the tests share them.
// No scores, diagnoses or medical words anywhere in what a child, parent or school sees.

export const MOODS = ['great', 'okay', 'tired', 'worried', 'very_low'] as const
export type Mood = (typeof MOODS)[number]
export const REASONS = ['sleep', 'studies', 'friends', 'home'] as const
export type Reason = (typeof REASONS)[number]

export const MOOD_LABEL: Record<Mood, string> = {
  great: 'Great', okay: 'Okay', tired: 'Tired', worried: 'Worried', very_low: 'Very low',
}
export const MOOD_EMOJI: Record<Mood, string> = {
  great: '😄', okay: '🙂', tired: '😴', worried: '😟', very_low: '😢',
}
export const REASON_LABEL: Record<Reason, string> = {
  sleep: 'Sleep', studies: 'Studies', friends: 'Friends', home: 'Home',
}

/** India's free 24x7 mental health helpline (Tele-MANAS, Ministry of Health). */
export const HELPLINE = { name: 'Tele-MANAS', number: '14416', tollFree: '1-800-891-4416' } as const

/** "Worried" this many days running sends an alert. */
export const WORRIED_STREAK_DAYS = 3
/** Check-ins are kept this long; alerts longer, so the school can look back. */
export const KEEP_CHECKIN_DAYS = 60
export const KEEP_ALERT_DAYS = 365

export type AlertKind = 'very_low' | 'worried_streak'
export const ALERT_LABEL: Record<AlertKind, string> = {
  very_low: 'Said they feel very low',
  worried_streak: `Said they feel worried ${WORRIED_STREAK_DAYS} days running`,
}

const DAY_MS = 24 * 60 * 60 * 1000
const prevDay = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10)

/**
 * Whether today's answer should alert the parent and the school. `recent` is the child's earlier check-ins
 * (any order); only the days just before today count towards a streak, and a skipped day breaks it.
 */
export function alertFor(today: { day: string; mood: Mood }, recent: readonly { day: string; mood: Mood }[]): AlertKind | null {
  if (today.mood === 'very_low') return 'very_low'
  if (today.mood !== 'worried') return null
  const byDay = new Map(recent.map(r => [r.day, r.mood]))
  let day = today.day
  for (let i = 1; i < WORRIED_STREAK_DAYS; i++) {
    day = prevDay(day)
    const m = byDay.get(day)
    if (m !== 'worried' && m !== 'very_low') return null
  }
  return 'worried_streak'
}

export type WeekSummary = {
  days: number                          // days in the window
  answered: number                      // days the child checked in
  counts: Record<Mood, number>
  reasons: Record<Reason, number>
  headline: string                      // one plain line for the parent
}

/** The parent's 7-day picture: how many days of each mood, never which day had which answer. */
export function weekSummary(rows: readonly { mood: Mood; reason: Reason | null }[], days = 7): WeekSummary {
  const counts = Object.fromEntries(MOODS.map(m => [m, 0])) as Record<Mood, number>
  const reasons = Object.fromEntries(REASONS.map(r => [r, 0])) as Record<Reason, number>
  for (const r of rows) {
    counts[r.mood]++
    if (r.reason) reasons[r.reason]++
  }
  return { days, answered: rows.length, counts, reasons, headline: headline(counts, reasons, rows.length) }
}

function headline(counts: Record<Mood, number>, reasons: Record<Reason, number>, answered: number): string {
  if (answered === 0) return 'No check-ins this week.'
  const low = counts.worried + counts.very_low
  const good = counts.great + counts.okay
  const topReason = REASONS.filter(r => reasons[r] > 0).sort((a, b) => reasons[b] - reasons[a])[0]
  const about = topReason ? `, mostly about ${REASON_LABEL[topReason].toLowerCase()}` : ''
  if (low * 2 >= answered) return `Often worried or low this week${about}.`
  if (counts.tired * 2 >= answered) return `Often tired this week${topReason === 'sleep' ? ', mostly about sleep' : ''}.`
  if (good * 2 >= answered) return low > 0 ? `Mostly fine this week, with a few harder days${about}.` : 'Mostly fine this week.'
  return `A mixed week${about}.`
}
