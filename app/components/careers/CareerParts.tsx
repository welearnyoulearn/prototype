'use client'

// Shared pieces of career guidance (#661) for the student and parent portals: career cards, stream options, the
// talk-together guide and the NMMS note. Facts come from lib/careers/content.ts, each with its source and the day
// it was last checked.
import { Bookmark, BookmarkCheck, ExternalLink } from 'lucide-react'
import {
  CAREERS, CHECKED_ON, INTEREST_LABEL, NMMS, STREAMS, STREAM_NOTE, SUBJECT_LABEL, TALK_TOGETHER,
  type CareerKey, type InterestArea, type Source, type StreamKey, type SubjectGroup,
} from '@/lib/careers/content'
import { careersFor } from '@/lib/careers/rules'

export type StreamView = { key: StreamKey; marks: { group: SubjectGroup; pct: number; papers: number }[]; sharedInterests: InterestArea[]; reasons: string[] }

const checked = new Date(`${CHECKED_ON}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const STREAM_NAME = Object.fromEntries(STREAMS.map(s => [s.key, s.name.split(' (')[0]])) as Record<StreamKey, string>

function SourceLink({ source }: { source: Source }) {
  return (
    <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">
      {source.name}<ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  )
}

export function InterestChips({ areas, testid }: { areas: readonly InterestArea[]; testid: string }) {
  if (!areas.length) return null
  return (
    <ul className="flex flex-wrap gap-2" data-testid={testid}>
      {areas.map(a => <li key={a} className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">{INTEREST_LABEL[a]}</li>)}
    </ul>
  )
}

/** Career cards, those that suit the student's interests first. With onToggle, each card has a Save button. */
export function CareerList({ areas, saved, onToggle, busy, only, who = 'you' }: {
  areas: readonly InterestArea[]; saved: readonly CareerKey[]; onToggle?: (key: CareerKey, save: boolean) => void; busy?: boolean
  only?: readonly CareerKey[]; who?: 'you' | 'child'
}) {
  const list = careersFor(areas).filter(c => !only || only.includes(c.career.key))
  return (
    <ul className="space-y-3" data-testid="careers-list">
      {list.map(({ career, shared }) => {
        const isSaved = saved.includes(career.key)
        return (
          <li key={career.key} className="rounded-2xl border border-black/10 bg-white p-4" data-testid={`career-${career.key}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900">{career.title}</h3>
                <p className="text-sm text-gray-700">{career.what}</p>
                {shared.length > 0 && <p className="mt-1 text-xs font-semibold text-emerald-700">Suits what {who === 'you' ? 'you enjoy' : 'they enjoy'}: {shared.map(a => INTEREST_LABEL[a].toLowerCase()).join(', ')}</p>}
              </div>
              {onToggle && (
                <button type="button" disabled={busy} onClick={() => onToggle(career.key, !isSaved)} aria-pressed={isSaved}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border border-black/15 px-3 text-sm font-semibold"
                  data-testid={`career-save-${career.key}`}>
                  {isSaved ? <BookmarkCheck className="h-4 w-4" aria-hidden="true" /> : <Bookmark className="h-4 w-4" aria-hidden="true" />}
                  {isSaved ? 'Saved' : 'Save'}
                </button>
              )}
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-semibold text-indigo-700" data-testid={`career-more-${career.key}`}>How to get there</summary>
              <div className="mt-2 space-y-2 text-sm text-gray-700">
                <p>{career.path}</p>
                <p><span className="font-semibold">Streams after Class 10:</span> {career.streams.map(s => STREAM_NAME[s]).join(', ')}</p>
                {career.exams.length > 0 && (
                  <div>
                    <p className="font-semibold">Entrance exams</p>
                    <ul className="ml-4 list-disc">
                      {career.exams.map(e => <li key={e.name}>{e.name}, by {e.by}. {e.when}. <SourceLink source={e.source} /></li>)}
                    </ul>
                  </div>
                )}
                <p className="text-xs text-gray-500">Source: <SourceLink source={career.source} />. Last checked {checked}. Exam rules change every year, so check the official site before applying.</p>
              </div>
            </details>
          </li>
        )
      })}
    </ul>
  )
}

/** A reason written to the student, reworded for their parent. */
function aboutChild(reason: string): string {
  const t = reason.replace(/\byour\b/g, 'their').replace(/\bYour\b/g, 'Their').replace(/\byou\b/g, 'they')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Every stream as an option, with the student's marks in its main subjects and why it may suit them. */
export function StreamList({ streams, who = 'you' }: { streams: readonly StreamView[]; who?: 'you' | 'child' }) {
  const byKey = new Map(STREAMS.map(s => [s.key, s]))
  return (
    <div className="space-y-3">
      <ul className="space-y-3" data-testid="career-streams">
        {streams.map(v => {
          const s = byKey.get(v.key)!
          return (
            <li key={v.key} className="rounded-2xl border border-black/10 bg-white p-4" data-testid={`career-stream-${v.key}`}>
              <h3 className="font-bold text-gray-900">{s.name}</h3>
              <p className="text-sm text-gray-700">{s.years}. {s.what}</p>
              {v.marks.length > 0 && (
                <p className="mt-1 text-sm text-gray-700">
                  {who === 'you' ? 'Your' : 'Average'} marks: {v.marks.map(m => `${SUBJECT_LABEL[m.group]} ${m.pct}%`).join(', ')}
                </p>
              )}
              {v.reasons.map(r => <p key={r} className="text-sm font-semibold text-emerald-800">{who === 'you' ? r : aboutChild(r)}</p>)}
              <p className="mt-1 text-xs text-gray-500">Source: <SourceLink source={s.source} />. Last checked {checked}.</p>
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-gray-600">These are options to look at together, not a decision. Marks are from released school exams of the last 18 months. {STREAM_NOTE}</p>
    </div>
  )
}

export function TalkTogether() {
  return (
    <section className="rounded-2xl border border-black/10 bg-white p-4" data-testid="career-talk-together">
      <h3 className="font-bold text-gray-900">Talk about it at home</h3>
      <p className="text-sm text-gray-600">A few questions for a student and a parent to talk over, with no right answers.</p>
      <ol className="mt-2 ml-5 list-decimal space-y-1 text-sm text-gray-800">
        {TALK_TOGETHER.map(q => <li key={q}>{q}</li>)}
      </ol>
    </section>
  )
}

export function NmmsNote() {
  return (
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4" data-testid="career-nmms">
      <h3 className="font-bold text-emerald-900">Scholarship to know about in Class 8</h3>
      <p className="text-sm text-emerald-900"><span className="font-semibold">{NMMS.name}:</span> {NMMS.what}</p>
      <p className="mt-1 text-xs text-emerald-800">Ask your school about the test date. Source: <SourceLink source={NMMS.source} />. Last checked {checked}.</p>
    </section>
  )
}

export { CAREERS }
