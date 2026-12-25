import type { DayStatus } from '@/lib/attendanceRules'
import type { StickerName } from './stickers'

export type StopState = 'done' | 'started' | 'ahead'

/** The syllabus as stops on a map. Infi stands at the first chapter still being taught, or at the treasure (index = length). */
export function mapStops(chapters: { covered: number; topics: unknown[] }[]): { states: StopState[]; infiAt: number } {
  const states = chapters.map((c): StopState => c.topics.length > 0 && c.covered >= c.topics.length ? 'done' : c.covered > 0 ? 'started' : 'ahead')
  const next = chapters.findIndex((c, i) => c.topics.length > 0 && states[i] !== 'done')
  return { states, infiAt: next === -1 ? (states.includes('done') ? chapters.length : 0) : next }
}

const MISSED: DayStatus[] = ['late', 'absent', 'half', 'not_marked', 'future']
const MIN_SCHOOL_DAYS = 3 // a short piece of a week at the start or end of a month wins no medal

/** Weeks (Sunday to Saturday) of a month in which every school day was fully attended. */
export function perfectWeeks(days: { date: string; status: DayStatus }[]): number {
  const weeks = new Map<string, DayStatus[]>()
  for (const d of days) {
    const sunday = new Date(`${d.date}T00:00:00Z`)
    sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay())
    const key = sunday.toISOString().slice(0, 10)
    weeks.set(key, [...(weeks.get(key) ?? []), d.status])
  }
  return [...weeks.values()].filter(w => !w.some(s => MISSED.includes(s)) && w.filter(s => s === 'present').length >= MIN_SCHOOL_DAYS).length
}

const NEWS_RULES: [RegExp, StickerName][] = [
  [/tech/, 'robot'], [/science|space/, 'rocket'], [/health|environment/, 'seedling'], [/world/, 'world-map'],
]
export function newsSticker(category: string): StickerName {
  const c = category.toLowerCase()
  return NEWS_RULES.find(([re]) => re.test(c))?.[1] ?? 'light-bulb'
}
