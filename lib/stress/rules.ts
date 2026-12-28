// Stress helper (#665): the questions, the score and the weekly note for parents. Pure, so it can be unit-tested.
// This is a self-check to help a child notice stress and calm down. It is not a diagnosis and says so on screen.

export const QUESTIONS = [
  'I felt worried or tense.',
  'I found it hard to sleep, or felt tired all day.',
  'I felt there was too much to do and not enough time.',
  'I kept thinking about something that was bothering me.',
  'I felt grumpy or got angry quickly.',
] as const

// 0 to 4 for each question, about the last few days.
export const ANSWER_LABELS = ['Never', 'Rarely', 'Sometimes', 'Often', 'Very often'] as const
export const MAX_ANSWER = ANSWER_LABELS.length - 1

export const CAUSES = ['exams', 'homework', 'sleep', 'friends', 'home', 'future', 'other'] as const
export type Cause = (typeof CAUSES)[number]
export const CAUSE_LABEL: Record<Cause, string> = {
  exams: 'Exams or tests', homework: 'Homework', sleep: 'Sleep', friends: 'Friends',
  home: 'Things at home', future: 'My future', other: 'Something else',
}

export const LEVELS = ['low', 'medium', 'high'] as const
export type Level = (typeof LEVELS)[number]
export const LEVEL_LABEL: Record<Level, string> = { low: 'Calm', medium: 'A bit stressed', high: 'Very stressed' }

// Alert the parent once when the child felt very stressed on this many days out of the last ALERT_WINDOW_DAYS.
export const ALERT_HIGH_DAYS = 3
export const ALERT_WINDOW_DAYS = 7
// Checks are kept this long, then deleted.
export const KEEP_DAYS = 90

export const TOOLS = ['breathing', 'grounding', 'exam_tips', 'sleep_tips'] as const
export type Tool = (typeof TOOLS)[number]

export function isAnswers(v: unknown): v is number[] {
  return Array.isArray(v) && v.length === QUESTIONS.length && v.every(n => Number.isInteger(n) && n >= 0 && n <= MAX_ANSWER)
}

export const scoreOf = (answers: readonly number[]) => answers.reduce((a, b) => a + b, 0)

// 0-7 calm, 8-13 a bit stressed, 14-20 very stressed.
export function levelOf(score: number): Level {
  if (score >= 14) return 'high'
  if (score >= 8) return 'medium'
  return 'low'
}

// The tools to show first for a result: breathing always helps; exams and sleep get their own tips.
export function suggestedTools(level: Level, causes: readonly Cause[]): Tool[] {
  const out: Tool[] = level === 'low' ? [] : ['breathing']
  if (causes.includes('exams') || causes.includes('homework')) out.push('exam_tips')
  if (causes.includes('sleep')) out.push('sleep_tips')
  if (level === 'high') out.push('grounding')
  return out.length ? out : ['breathing']
}

export type DayLevel = { day: string; level: Level }

// The parent's weekly note: one level per day (the latest check that day), oldest first. Never the answers or causes.
export function weekSummary(days: readonly DayLevel[]) {
  const counts: Record<Level, number> = { low: 0, medium: 0, high: 0 }
  for (const d of days) counts[d.level]++
  return { days: [...days].sort((a, b) => a.day.localeCompare(b.day)), counts, checks: days.length }
}

export const shouldAlertParent = (days: readonly DayLevel[]) => days.filter(d => d.level === 'high').length >= ALERT_HIGH_DAYS

// India date for a moment, as YYYY-MM-DD.
export const istDay = (d: Date = new Date()) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)
