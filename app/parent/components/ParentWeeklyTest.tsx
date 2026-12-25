'use client'

/**
 * Parent portal → Weekly Test: whether the selected child took this week's test, and from Thursday their own score,
 * class rank and subjects, with every past test. No classmate's name or score is shown or sent here.
 */

import { useCallback, useEffect, useState } from 'react'
import { ClipboardCheck, Loader2 } from 'lucide-react'
import { strongestAndWeakest } from '@/lib/weeklyTest/subjects'
import type { ParentStatus, ParentTestRow, ParentView } from '@/lib/weeklyTest/parents'

const STATUS_TEXT: Record<ParentStatus, string> = {
  no_test: 'No test this week', not_started: 'Not started yet', in_progress: 'Started, not finished', completed: 'Completed', missed: 'Missed',
}
const STATUS_TONE: Record<ParentStatus, string> = {
  no_test: 'bg-gray-50 text-gray-700 border-gray-200', not_started: 'bg-amber-50 text-amber-800 border-amber-200', in_progress: 'bg-amber-50 text-amber-800 border-amber-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200', missed: 'bg-red-50 text-red-800 border-red-200',
}

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** What a parent needs to know next about this week's test. */
function nextStep(v: ParentView): string {
  if (v.status === 'no_test') return `The next test opens on ${when(v.nextOpensAt)}.`
  if (v.status === 'not_started' || v.status === 'in_progress') return `It closes on ${when(v.closesAt)}.`
  if (v.status === 'missed') return `It can no longer be taken. The next test opens on ${when(v.nextOpensAt)}.`
  return v.resultsOut ? 'The results are out.' : `Results come out on ${when(v.resultsAt)}.`
}

async function fetchView(studentId: number): Promise<ParentView> {
  const res = await fetch(`/api/parent/weekly-test?student_id=${studentId}`, { cache: 'no-store' })
  const data = await res.json().catch(() => null) as (ParentView & { error?: string }) | null
  if (!res.ok || !data) throw new Error(data?.error ?? 'Could not load the weekly test.')
  return data
}

export default function ParentWeeklyTest({ studentId, studentName }: { studentId: number; studentName: string }) {
  const [view, setView] = useState<ParentView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const first = studentName.split(' ')[0]

  const load = useCallback(async () => {
    setError(null)
    try { setView(await fetchView(studentId)) } catch (e) { setError((e as Error).message) }
  }, [studentId])
  useEffect(() => {
    const t = setTimeout(() => { void load() }, 0)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div className="max-w-3xl space-y-5" data-testid="parent-weekly-test">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Weekly Test</h1>
        <p className="mt-1 text-sm text-muted-foreground">30 questions on what the class learned that week. {first} can take it from Sunday 7 AM to Tuesday 9 PM; results come out on Thursday.</p>
      </div>
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700" data-testid="parent-weekly-test-error">
          {error}
          <button type="button" onClick={() => { void load() }} className="min-h-11 px-2 font-semibold underline" data-testid="parent-weekly-test-retry">Try again</button>
        </div>
      )}
      {!view && !error && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…</p>}
      {view && (
        <>
          <section className={`rounded-xl border p-4 ${STATUS_TONE[view.status]}`} data-testid="parent-weekly-test-status">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide opacity-80"><ClipboardCheck className="h-4 w-4" aria-hidden="true" />This week’s test</h2>
            <p className="mt-1 text-lg font-semibold">{STATUS_TEXT[view.status]}</p>
            <p className="mt-1 text-sm">{nextStep(view)}</p>
          </section>
          <section className="rounded-xl border bg-white p-4" data-testid="parent-weekly-test-history">
            <h2 className="text-sm font-semibold">{first}’s tests</h2>
            {view.tests.length === 0
              ? <p className="mt-2 text-sm text-muted-foreground">Finished tests are listed here.</p>
              : <ul className="mt-1 divide-y">{view.tests.map(t => <TestRow key={t.testId} t={t} />)}</ul>}
          </section>
        </>
      )}
    </div>
  )
}

function TestRow({ t }: { t: ParentTestRow }) {
  const { strongest, weakest } = strongestAndWeakest(t.subjects)
  const outcome = !t.taken ? 'Missed' : t.resultsOut ? `${t.score} / ${t.total}` : 'Completed'
  return (
    <li className="py-3" data-testid={`parent-weekly-test-row-${t.testId}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-sm font-medium">{day(t.weekStart)}</span>
        <span className="text-sm">
          <span className={`font-semibold ${t.taken ? '' : 'text-red-700'}`}>{outcome}</span>
          {t.taken && (t.resultsOut ? <span className="text-muted-foreground"> · Class rank {t.rank} of {t.participants}</span> : <span className="text-muted-foreground"> · Results on {when(t.resultsAt)}</span>)}
        </span>
      </div>
      {t.subjects.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t.subjects.map(s => `${s.subject} ${s.correct}/${s.total}`).join(' · ')}
          {(strongest || weakest) && <span className="mt-0.5 block">{[strongest && `Strongest: ${strongest}.`, weakest && `Needs practice: ${weakest}.`].filter(Boolean).join(' ')}</span>}
        </p>
      )}
    </li>
  )
}

/** A small card for the parent home: this week's test done or not, or the result once it is out. */
export function ParentWeeklyTestCard({ studentId, studentName, onOpen }: { studentId: number; studentName: string; onOpen: () => void }) {
  const [view, setView] = useState<ParentView | null>(null)
  useEffect(() => {
    let cancelled = false
    fetchView(studentId).then(v => { if (!cancelled) setView(v) }).catch(() => {}) // the page itself shows the error
    return () => { cancelled = true }
  }, [studentId])
  if (!view || view.status === 'no_test') return null
  const result = view.resultsOut && view.status === 'completed' ? view.tests.find(t => t.weekStart === view.weekStart) : undefined
  return (
    <button type="button" onClick={onOpen} data-testid="parent-weekly-test-card"
      className={`flex w-full items-center gap-4 rounded-xl border p-4 text-left transition hover:shadow-sm ${STATUS_TONE[view.status]}`}>
      <ClipboardCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold uppercase tracking-wide opacity-80">{studentName.split(' ')[0]}’s weekly test</span>
        <span className="mt-0.5 block font-semibold">{result ? `${result.score} / ${result.total} · Class rank ${result.rank} of ${result.participants}` : STATUS_TEXT[view.status]}</span>
      </span>
      <span className="shrink-0 text-sm font-semibold underline">Weekly Test</span>
    </button>
  )
}
