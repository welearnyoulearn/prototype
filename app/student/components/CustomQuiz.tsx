'use client'

// Student portal → Daily quiz → Create a customized quiz. Choose subjects and chapters → take the quiz (the daily
// quiz's own player) → right answers, wrong answers and explanations straight away.
//
// Only this student can open these quizzes; the server sends no right answer before the quiz is finished.

import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronLeft, CircleDashed, Loader2, Lock, SlidersHorizontal, XCircle } from 'lucide-react'
import type { CustomQuizOverview, CustomQuizRow, CustomQuizView, SubjectOption } from '@/lib/customQuiz/service'
import { Player, ReviewedQuestion, call } from '@/components/dailyQuiz/DailyQuiz'
import { celebrate } from './celebrate'
import Infi from './Infi'
import { StudentAlert, StudentPageIntro } from './StudentExperience'

const API = '/api/student/quiz/custom'
const MAIN_BUTTON = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-2 border-gray-900 bg-yellow-300 px-6 text-base font-extrabold shadow-[3px_3px_0_#111] hover:bg-yellow-200 disabled:opacity-60'
const PLAIN_BUTTON = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-full border-2 border-gray-900 bg-white px-4 text-sm font-bold hover:bg-gray-100 disabled:opacity-50'
const BACK_LINK = 'inline-flex min-h-11 items-center gap-1 text-sm font-bold text-gray-700 hover:underline'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })
const questions = (n: number) => `${n} question${n === 1 ? '' : 's'}`

/** The way in, on the Daily quiz page. */
export function CustomQuizCard({ onOpen }: { onOpen: () => void }) {
  return (
    <section aria-labelledby="custom-quiz-card" className="rounded-3xl border-2 border-gray-900 bg-violet-50 p-6 shadow-[4px_4px_0_#111]" data-testid="custom-quiz-card">
      <h2 id="custom-quiz-card" className="flex items-center gap-2 text-xl font-extrabold"><SlidersHorizontal className="h-5 w-5 shrink-0" aria-hidden="true" /> Create a customized quiz</h2>
      <p className="mt-2 text-gray-700">Pick your subjects and chapters and practise them any time. Only you can see your results.</p>
      <button type="button" onClick={onOpen} className={`mt-4 ${MAIN_BUTTON}`} data-testid="custom-quiz-open">Choose chapters</button>
    </section>
  )
}

type Screen = { kind: 'home' } | { kind: 'play' | 'results'; quiz: CustomQuizView }

export default function CustomQuiz({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<CustomQuizOverview | null>(null)
  const [screen, setScreen] = useState<Screen>({ kind: 'home' })
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Each screen starts at its top, so the score is the first thing seen. The portal scrolls a panel, not the window.
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }) }, [screen])

  const load = useCallback(async () => {
    try { setData(await call<CustomQuizOverview>(API)); setError(null) } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => {
    const t = setTimeout(() => { void load() }, 0)
    return () => clearTimeout(t)
  }, [load])

  function show(quiz: CustomQuizView) {
    setScreen({ kind: quiz.status === 'submitted' ? 'results' : 'play', quiz })
  }
  async function run(work: () => Promise<CustomQuizView>) {
    setBusy(true); setError(null)
    try { show(await work()) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const open = (id: number) => run(() => call<CustomQuizView>(`${API}/attempts/${id}`))
  const create = () => run(() => call<CustomQuizView>(`${API}/attempts`, { method: 'POST', body: JSON.stringify({ chapter_ids: [...chosen] }) }))
  function goHome() { setScreen({ kind: 'home' }); setChosen(new Set()); void load() }

  return (
    <div ref={top} className="scroll-mt-24">
      {screen.kind === 'play' ? (
        <Player experience="student" attempt={screen.quiz} url={p => `${API}${p}`} finishEarly onExit={goHome}
          onFinished={quiz => { show(quiz); if (quiz.correct !== null && quiz.correct * 2 >= quiz.total) celebrate() }} />
      ) : screen.kind === 'results' ? <Results quiz={screen.quiz} onHome={goHome} /> : (
        <div className="space-y-6" data-testid="custom-quiz-home">
          <button type="button" onClick={onClose} className={BACK_LINK} data-testid="custom-quiz-close"><ChevronLeft className="h-4 w-4" aria-hidden="true" /> Daily quiz</button>
          <StudentPageIntro eyebrow="Your own practice" title="Create a customized quiz" sticker="books" tone="mint"
            description="Choose one or more subjects and chapters. You get every question we have for them, and the right answers with explanations as soon as you finish." />
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-700"><Lock className="h-4 w-4 shrink-0" aria-hidden="true" /> Private to you: classmates, teachers and parents can’t see these results. No reward points.</p>
          {error && <StudentAlert testId="custom-quiz-error" onRetry={data ? undefined : () => { void load() }}>{error}</StudentAlert>}
          {!data && !error && <p className="flex items-center gap-2 text-sm text-gray-600" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading your chapters…</p>}
          {data && (
            <>
              {data.unfinished && <Unfinished quiz={data.unfinished} busy={busy} onOpen={open} />}
              <Builder data={data} chosen={chosen} onChange={setChosen} busy={busy} onCreate={create} />
              <History rows={data.history} busy={busy} onOpen={open} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

function Unfinished({ quiz, busy, onOpen }: { quiz: CustomQuizRow; busy: boolean; onOpen: (id: number) => void }) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3" data-testid="custom-quiz-unfinished">
      <span className="min-w-0">
        <span className="block font-bold">You have an unfinished quiz</span>
        <span className="block break-words text-sm text-gray-700">{quiz.subjects.join(', ')} · {quiz.answered} of {quiz.total} answered. Creating a new quiz replaces it.</span>
      </span>
      <button type="button" disabled={busy} onClick={() => onOpen(quiz.id)} className={PLAIN_BUTTON} data-testid="custom-quiz-continue">Continue</button>
    </section>
  )
}

// ── Choosing ──────────────────────────────────────────────────────────────────
function Builder({ data, chosen, onChange, busy, onCreate }: {
  data: CustomQuizOverview; chosen: ReadonlySet<number>; onChange: (ids: ReadonlySet<number>) => void; busy: boolean; onCreate: () => void
}) {
  const [subjectIds, setSubjectIds] = useState<ReadonlySet<number>>(new Set())
  const usable = (s: SubjectOption) => s.chapters.filter(c => c.questions > 0)
  const total = data.subjects.flatMap(s => s.chapters).reduce((n, c) => n + (chosen.has(c.id) ? c.questions : 0), 0)
  const tooMany = total > data.maxQuestions

  if (!data.subjects.some(s => usable(s).length > 0)) {
    return (
      <div className="rounded-3xl border-2 border-gray-900 bg-white p-6" data-testid="custom-quiz-empty">
        <h2 className="text-xl font-extrabold">{data.hasClass ? 'No questions yet' : 'No class found'}</h2>
        <p className="mt-2 text-gray-700">{data.hasClass ? 'There are no questions ready for your subjects yet. Please check again later.' : 'You are not in a class yet, so there are no chapters to choose from. Your school can fix this.'}</p>
      </div>
    )
  }

  function toggleSubject(s: SubjectOption) {
    const next = new Set(subjectIds)
    if (next.delete(s.id)) onChange(new Set([...chosen].filter(id => !s.chapters.some(c => c.id === id))))
    else next.add(s.id)
    setSubjectIds(next)
  }
  function setChapters(ids: number[], on: boolean) {
    const next = new Set(chosen)
    ids.forEach(id => { if (on) next.add(id); else next.delete(id) })
    onChange(next)
  }

  return (
    <section className="space-y-5 rounded-3xl border-2 border-gray-900 bg-white p-5 sm:p-6" data-testid="custom-quiz-builder">
      <div>
        <h2 id="custom-quiz-subjects" className="text-lg font-extrabold">1. Choose subjects</h2>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-labelledby="custom-quiz-subjects">
          {data.subjects.map(s => {
            const on = subjectIds.has(s.id), none = usable(s).length === 0
            return (
              <button key={s.id} type="button" aria-pressed={on} disabled={none} onClick={() => toggleSubject(s)} data-testid={`custom-quiz-subject-${s.id}`}
                className={`min-h-11 rounded-full border-2 px-4 text-sm font-bold disabled:opacity-60 ${on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white hover:border-gray-900'}`}>
                {s.name}{none && ' · no questions yet'}
              </button>
            )
          })}
        </div>
      </div>
      <div className="space-y-4">
        <h2 className="text-lg font-extrabold">2. Choose chapters</h2>
        {subjectIds.size === 0 && <p className="text-sm text-gray-600">Choose a subject to see its chapters.</p>}
        {data.subjects.filter(s => subjectIds.has(s.id)).map(s => {
          const ids = usable(s).map(c => c.id), all = ids.every(id => chosen.has(id))
          return (
            <fieldset key={s.id} className="rounded-2xl border-2 border-gray-300 p-4" data-testid={`custom-quiz-chapters-${s.id}`}>
              <legend className="px-1 font-extrabold">{s.name}</legend>
              {ids.length > 1 && <button type="button" onClick={() => setChapters(ids, !all)} className="min-h-11 text-sm font-bold underline" aria-label={`${all ? 'Clear' : 'Select'} all ${s.name} chapters`} data-testid={`custom-quiz-all-${s.id}`}>{all ? 'Clear all' : 'Select all'}</button>}
              <ul className="grid gap-1">
                {s.chapters.map(c => (
                  <li key={c.id}>
                    <label className={`flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 ${c.questions ? 'cursor-pointer hover:bg-gray-100' : 'text-gray-500'}`}>
                      <input type="checkbox" className="h-5 w-5 shrink-0 accent-gray-900" checked={chosen.has(c.id)} disabled={!c.questions} onChange={e => setChapters([c.id], e.target.checked)} data-testid={`custom-quiz-chapter-${c.id}`} />
                      <span className="min-w-0 flex-1 break-words font-semibold">{c.name}</span>
                      <span className="shrink-0 text-xs font-bold text-gray-600">{c.questions ? questions(c.questions) : 'No questions yet'}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-gray-200 pt-4">
        <p className={`text-sm font-bold ${tooMany ? 'text-red-700' : 'text-gray-700'}`} role="status" data-testid="custom-quiz-total">
          {chosen.size === 0 ? 'Choose at least one chapter.' : tooMany ? `${questions(total)}: choose fewer chapters. A quiz can have up to ${data.maxQuestions}.` : `${questions(total)} from ${chosen.size} chapter${chosen.size === 1 ? '' : 's'}`}
        </p>
        <button type="button" disabled={busy || chosen.size === 0 || tooMany} onClick={onCreate} className={MAIN_BUTTON} data-testid="custom-quiz-create">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Create Quiz
        </button>
      </div>
    </section>
  )
}

function History({ rows, busy, onOpen }: { rows: CustomQuizRow[]; busy: boolean; onOpen: (id: number) => void }) {
  if (!rows.length) return null
  return (
    <section aria-labelledby="custom-quiz-history" className="space-y-3" data-testid="custom-quiz-history">
      <h2 id="custom-quiz-history" className="text-lg font-extrabold">My customized quizzes</h2>
      <ul className="divide-y rounded-2xl border-2 border-gray-300 bg-white">
        {rows.map(r => (
          <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0">
              <span className="block font-bold">{r.subjects.join(', ')}</span>
              <span className="block truncate text-sm text-gray-600">{day(r.createdAt)} · {r.chapters.join(', ')}</span>
            </span>
            <button type="button" disabled={busy} onClick={() => onOpen(r.id)} className={PLAIN_BUTTON} data-testid={`custom-quiz-review-${r.id}`}>{r.correct}/{r.total} · Review</button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ── Results ───────────────────────────────────────────────────────────────────
type Filter = 'all' | 'right' | 'wrong' | 'skipped'
const resultOf = (q: CustomQuizView['questions'][number]): Exclude<Filter, 'all'> => (q.isCorrect ? 'right' : q.chosenIndex === null ? 'skipped' : 'wrong')

function Results({ quiz, onHome }: { quiz: CustomQuizView; onHome: () => void }) {
  const [filter, setFilter] = useState<Filter>('all')
  const count = (f: Filter) => (f === 'all' ? quiz.questions.length : quiz.questions.filter(q => resultOf(q) === f).length)
  const filters = [
    { key: 'all', label: 'All', icon: null },
    { key: 'right', label: 'Correct', icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" /> },
    { key: 'wrong', label: 'Wrong', icon: <XCircle className="h-4 w-4 text-red-600" aria-hidden="true" /> },
    { key: 'skipped', label: 'Not answered', icon: <CircleDashed className="h-4 w-4 text-gray-500" aria-hidden="true" /> },
  ] as const
  return (
    <div className="mx-auto max-w-2xl space-y-5" data-testid="custom-quiz-results">
      <button type="button" onClick={onHome} className={BACK_LINK} data-testid="custom-quiz-results-back"><ChevronLeft className="h-4 w-4" aria-hidden="true" /> Customized quizzes</button>
      <div className="flex items-center gap-4 rounded-3xl border-2 border-gray-900 bg-emerald-50 p-6 shadow-[4px_4px_0_#111]">
        <Infi mood={quiz.correct === quiz.total ? 'cheer' : (quiz.correct ?? 0) * 2 >= quiz.total ? 'happy' : 'think'} size={84} />
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold">Your score</h2>
          <p className="text-4xl font-extrabold tabular-nums" data-testid="custom-quiz-score">{quiz.correct} / {quiz.total}</p>
          <p className="mt-1 break-words text-sm text-gray-700">{quiz.chapters.join(', ')}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show questions">
        {filters.map(f => (
          <button key={f.key} type="button" aria-pressed={filter === f.key} disabled={count(f.key) === 0} onClick={() => setFilter(f.key)} data-testid={`custom-quiz-filter-${f.key}`}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border-2 px-4 text-sm font-bold disabled:opacity-50 ${filter === f.key ? 'border-gray-900 bg-yellow-200' : 'border-gray-300 bg-white hover:border-gray-900'}`}>
            {f.icon}{f.label} {count(f.key)}
          </button>
        ))}
      </div>
      {quiz.questions.map((q, i) => (filter === 'all' || resultOf(q) === filter) && <ReviewedQuestion key={q.itemId} experience="student" q={q} n={i + 1} />)}
      <button type="button" onClick={onHome} className={MAIN_BUTTON} data-testid="custom-quiz-again">Create another quiz</button>
    </div>
  )
}
