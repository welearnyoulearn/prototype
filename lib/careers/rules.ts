// Pure rules for career guidance (#661): which classes see it, what the interests activity points to, how exam
// subjects map to the stream subjects, and how streams are put in order as options. No database here.
import { gradeNumber } from '@/lib/dailyQuizRules'
import {
  CAREERS, INTEREST_AREAS, QUESTIONS, STREAMS,
  type Career, type InterestArea, type Stream, type SubjectGroup,
} from './content'

export const CAREER_GRADES = [8, 9, 10] as const
export const STREAM_GRADES = [9, 10] as const
export const MARKS_LOOKBACK_DAYS = 548 // about 18 months of released exams

export function isCareerGrade(grade: string | null | undefined): boolean {
  const n = grade ? gradeNumber(grade) : null
  return n !== null && (CAREER_GRADES as readonly number[]).includes(n)
}
export function showsStreams(grade: string | null | undefined): boolean {
  const n = grade ? gradeNumber(grade) : null
  return n !== null && (STREAM_GRADES as readonly number[]).includes(n)
}

export type Answer = 0 | 1 | 2
export type Answers = Record<string, Answer>
const QUESTION_IDS = new Set(QUESTIONS.map(q => q.id))

/** Keeps only known questions with a valid answer. */
export function cleanAnswers(raw: Record<string, unknown>): Answers {
  const out: Answers = {}
  for (const [id, v] of Object.entries(raw)) if (QUESTION_IDS.has(id) && (v === 0 || v === 1 || v === 2)) out[id] = v
  return out
}
export const isComplete = (a: Answers) => QUESTIONS.every(q => q.id in a)

export function interestTotals(answers: Answers): Record<InterestArea, number> {
  const totals = Object.fromEntries(INTEREST_AREAS.map(a => [a, 0])) as Record<InterestArea, number>
  for (const q of QUESTIONS) totals[q.area] += answers[q.id] ?? 0
  return totals
}

/**
 * The areas the student enjoys most: the highest totals, ties kept, at most three. An area needs at least one
 * "I like this" (2) to count, so a run of "Not sure" never becomes an interest.
 */
export function topAreas(answers: Answers): InterestArea[] {
  const totals = interestTotals(answers)
  const liked = new Set(QUESTIONS.filter(q => answers[q.id] === 2).map(q => q.area))
  const ranked = INTEREST_AREAS.filter(a => liked.has(a)).sort((x, y) => totals[y] - totals[x])
  if (ranked.length === 0) return []
  const cut = totals[ranked[Math.min(1, ranked.length - 1)]]
  return ranked.filter(a => totals[a] >= cut).slice(0, 3)
}

/** Which stream subject an exam subject counts towards. A general "Science" paper counts for both sciences. */
export function subjectGroups(subjectName: string): SubjectGroup[] {
  const s = subjectName.toLowerCase()
  if (/math/.test(s)) return ['maths']
  if (/physic|physical science|chemistry/.test(s)) return ['physics']
  if (/bio|natural science|life science|botany|zoology/.test(s)) return ['biology']
  if (/^\s*(general\s+)?science\s*$/.test(s)) return ['physics', 'biology']
  if (/social|history|geograph|civics|economic|political/.test(s)) return ['social']
  if (/english/.test(s)) return ['english']
  if (/telugu|hindi|sanskrit|urdu|tamil|kannada|marathi|odia|bengali|malayalam/.test(s)) return ['language']
  return []
}

export type MarkRow = { subject: string; obtained: number | null; max: number; absent: boolean }
export type SubjectAverage = { group: SubjectGroup; pct: number; papers: number }

/** Average percentage per stream subject over the released exam papers given. Absent and unmarked papers are left out. */
export function subjectAverages(rows: readonly MarkRow[]): SubjectAverage[] {
  const sums = new Map<SubjectGroup, { pct: number; n: number }>()
  for (const r of rows) {
    if (r.absent || r.obtained === null || !(r.max > 0)) continue
    const pct = Math.max(0, Math.min(100, (r.obtained / r.max) * 100))
    for (const g of subjectGroups(r.subject)) {
      const cur = sums.get(g) ?? { pct: 0, n: 0 }
      sums.set(g, { pct: cur.pct + pct, n: cur.n + 1 })
    }
  }
  return [...sums.entries()].map(([group, v]) => ({ group, pct: Math.round(v.pct / v.n), papers: v.n }))
}

export type StreamOption = {
  stream: Stream
  marks: SubjectAverage[]           // the student's average in this stream's key subjects, where known
  sharedInterests: InterestArea[]   // the student's top areas this stream suits
  reasons: string[]                 // plain sentences, never "you should"
  order: number                     // for sorting only; never shown
}

const MARKS_GOOD = 70
const MARKS_LOW = 50

/**
 * Every stream as an option, with what in the student's marks and interests points towards it. Streams the
 * evidence points to come first; none is hidden and none is called the answer.
 */
export function streamOptions(averages: readonly SubjectAverage[], areas: readonly InterestArea[]): StreamOption[] {
  const byGroup = new Map(averages.map(a => [a.group, a]))
  return STREAMS.map((stream, i) => {
    const marks = stream.subjects.map(g => byGroup.get(g)).filter((a): a is SubjectAverage => !!a)
    const sharedInterests = stream.interests.filter(a => areas.includes(a))
    const reasons: string[] = []
    const avg = marks.length ? marks.reduce((s, m) => s + m.pct, 0) / marks.length : null
    if (avg !== null && avg >= MARKS_GOOD) reasons.push('Your marks are strong in its main subjects.')
    else if (avg !== null && avg < MARKS_LOW) reasons.push('Its main subjects are where your marks are lower now; extra practice would help.')
    if (sharedInterests.length) reasons.push('It suits what you enjoy.')
    const markScore = avg === null ? 0.5 : avg / 100
    const interestScore = stream.interests.length ? sharedInterests.length / stream.interests.length : 0
    return { stream, marks, sharedInterests, reasons, order: markScore * 0.6 + interestScore * 0.4 - i * 0.001 }
  }).sort((a, b) => b.order - a.order)
}

/**
 * Careers in order of how many of the student's top areas they suit, then how closely (a career built on one of
 * them comes before one where it is one of three); with no interests yet, the list as written.
 */
export function careersFor(areas: readonly InterestArea[]): { career: Career; shared: InterestArea[] }[] {
  return CAREERS.map((career, i) => {
    const shared = career.interests.filter(a => areas.includes(a))
    return { career, shared, i, close: shared.length / career.interests.length }
  })
    .sort((a, b) => b.shared.length - a.shared.length || b.close - a.close || a.i - b.i)
    .map(({ career, shared }) => ({ career, shared }))
}
