'use client'

// Student portal → Weekly test. Home (this week's test and past tests) → take it → results with the class ranking.
//
// The server decides everything that matters: it refuses answers after the deadline, sends a student their own score
// and the right answers only once they have finished, and ranks from Wednesday. The countdown here only tells the student how long is left.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, Loader2, Trophy, Users, XCircle } from 'lucide-react'
import type { AttemptView, HistoryRow, Overview, ResultsView, ReviewQuestion } from '@/lib/weeklyTest/service'
import { StudentAlert, StudentPageIntro } from './StudentExperience'
import Infi, { type InfiMood } from './Infi'
import PlaySticker from './PlaySticker'
import { Sticker } from './stickers'
import { celebrate } from './celebrate'
import QuizBuddy from './QuizBuddy'
import Podium from './Podium'

const LETTERS = ['A', 'B', 'C', 'D']
const API = '/api/student/weekly-test'
const MAIN_BUTTON = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-2 border-gray-900 bg-yellow-300 px-6 text-base font-extrabold shadow-[3px_3px_0_#111] hover:bg-yellow-200 disabled:opacity-60'
const PLAIN_BUTTON = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-full border-2 border-gray-900 bg-white px-4 text-sm font-bold hover:bg-gray-100 disabled:opacity-50'

class ApiError extends Error { constructor(message: string, public code?: string) { super(message) } }
async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, cache: 'no-store', ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
  const data = await res.json().catch(() => null) as (T & { error?: string; code?: string }) | null
  if (res.status === 401) throw new ApiError('You have been signed out. Sign in again to carry on; your saved answers are kept.')
  if (!res.ok || !data) throw new ApiError(data?.error ?? 'Something went wrong. Please try again.', data?.code)
  return data
}

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const langOf = (l: string) => (l === 'telugu' ? 'te' : l === 'hindi' ? 'hi' : undefined)

/** Milliseconds left until the deadline, counted on the server's clock so a wrong device clock doesn't matter. */
function useTimeLeft(serverNow: string, closesAt: string, onZero: () => void): number {
  const total = Math.max(0, new Date(closesAt).getTime() - new Date(serverNow).getTime())
  const [left, setLeft] = useState(total)
  const zero = useRef(onZero)
  useEffect(() => { zero.current = onZero })
  useEffect(() => {
    const started = performance.now()
    const t = setInterval(() => {
      const now = Math.max(0, total - (performance.now() - started))
      setLeft(now)
      if (now === 0) { clearInterval(t); zero.current() }
    }, 1000)
    return () => clearInterval(t)
  }, [total])
  return left
}
function leftLabel(ms: number): string {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60
  if (d) return `${d}d ${h}h left`
  if (h) return `${h}h ${m}m left`
  return `${m}:${String(s % 60).padStart(2, '0')} left`
}
function TimeLeft({ now, closesAt, onZero }: { now: string; closesAt: string; onZero: () => void }) {
  const left = useTimeLeft(now, closesAt, onZero)
  return (
    <span role="timer" className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-bold ${left < 3600_000 ? 'bg-red-100 text-red-800' : 'bg-gray-100 text-gray-800'}`} data-testid="weekly-test-time-left">
      <Clock className="h-4 w-4" aria-hidden="true" />{leftLabel(left)}
    </span>
  )
}

type Screen = { kind: 'home' } | { kind: 'play'; attempt: AttemptView } | { kind: 'results'; view: ResultsView }

export default function StudentWeeklyTest() {
  const [data, setData] = useState<Overview | null>(null)
  const [screen, setScreen] = useState<Screen>({ kind: 'home' })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { const d = await call<Overview>(API); setData(d); setError(null); return d } catch (e) { setError((e as Error).message); return null }
  }, [])
  // A started test has to be finished: after a refresh, or a closed tab, it opens again by itself.
  const open = useCallback(async () => {
    const d = await load()
    if (d?.state !== 'open' || d.attempt?.status !== 'in_progress') return
    try { setScreen({ kind: 'play', attempt: await call<AttemptView>(`${API}/${d.testId}/start`, 'POST') }) } catch (e) { setError((e as Error).message) }
  }, [load])
  useEffect(() => {
    const t = setTimeout(() => { void open() }, 0)
    const onVisible = () => { if (!document.hidden) void load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVisible) }
  }, [load, open])

  async function run(work: () => Promise<Screen>) {
    setBusy(true); setError(null); setNotice(null)
    try { setScreen(await work()) } catch (e) { setError((e as Error).message); await load() } finally { setBusy(false) }
  }
  const start = (testId: number) => run(async () => ({ kind: 'play', attempt: await call<AttemptView>(`${API}/${testId}/start`, 'POST') }))
  const openResults = (testId: number) => run(async () => {
    const view = await call<ResultsView>(`${API}/${testId}/results`)
    if (view.me && view.me.score > 0 && view.me.rank !== null && view.me.rank <= 3) celebrate()
    return { kind: 'results', view }
  })
  const goHome = useCallback((message?: string) => { setScreen({ kind: 'home' }); setNotice(message ?? null); void load() }, [load])

  /** Straight from Finish to the student's own result. */
  async function showMyResult(testId: number) {
    try { setScreen({ kind: 'results', view: await call<ResultsView>(`${API}/${testId}/results`) }); void load() } catch { goHome('Test finished! Your score is in My tests below.') }
  }

  if (screen.kind === 'play') return <Player attempt={screen.attempt} onExit={goHome} onFinished={() => showMyResult(screen.attempt.testId)} />
  if (screen.kind === 'results') return <Results view={screen.view} onBack={() => goHome()} />
  return (
    <div className="space-y-6" data-testid="weekly-test-home">
      <StudentPageIntro eyebrow="Every Sunday to Tuesday" title="Weekly test" sticker="trophy" tone="yellow"
        description="30 questions: half from this week’s daily quizzes, half new ones on the topics your class completed. Everyone in your class gets the same questions." />
      {notice && <p role="status" className="rounded-2xl border-2 border-emerald-600 bg-emerald-50 px-4 py-3 font-bold text-emerald-900" data-testid="weekly-test-notice">{notice}</p>}
      {error && <StudentAlert testId="weekly-test-error" onRetry={() => { void load() }}>{error}</StudentAlert>}
      {!data && !error && <p className="flex items-center gap-2 text-sm text-gray-600" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the weekly test…</p>}
      {data && (
        <>
          <ThisWeek data={data} busy={busy} onStart={start} onResults={openResults} onDeadline={() => { void load() }} />
          <History rows={data.history} busy={busy} onOpen={openResults} />
        </>
      )}
    </div>
  )
}

// ── This week ─────────────────────────────────────────────────────────────────
function ThisWeek({ data, busy, onStart, onResults, onDeadline }: {
  data: Overview; busy: boolean; onStart: (id: number) => void; onResults: (id: number) => void; onDeadline: () => void
}) {
  const a = data.attempt
  const mine = data.history.find(h => h.testId === data.testId && h.taken)
  const scored = mine ? `You scored ${mine.score} out of ${mine.total}. ` : ''
  const ranksOn = `Class ranks are announced on ${when(data.resultsAt)}.`
  const myResult = a?.status === 'submitted' ? { label: 'See my result', run: () => onResults(data.testId!) } : null
  const next = `The next test opens on ${when(data.nextOpensAt)}.`
  // Waiting for the next test: a present that opens with it.
  const daysToNext = data.state === 'no_test' ? Math.max(0, Math.ceil((new Date(data.nextOpensAt).getTime() - new Date(data.now).getTime()) / 86_400_000)) : null
  let title: string, body: string, action: { label: string; run: () => void } | null = null, mood: InfiMood = 'wave'
  switch (data.state) {
    case 'no_class': mood = 'think'; title = 'No class found'; body = 'You are not in a class yet, so there is no weekly test. Your school can fix this.'; break
    case 'grade_off': mood = 'think'; title = 'No weekly test for this grade'; body = 'The weekly test is not running for your grade.'; break
    case 'no_test': mood = 'sleepy'; title = 'Your first test is on its way'; body = `It starts once your class has completed topics or taken a daily quiz. ${next}`; break
    case 'open':
      if (a?.status === 'submitted') { mood = 'happy'; title = 'You’ve finished this week’s test'; body = `${scored}${ranksOn}`; action = myResult }
      else if (a) { title = 'Finish your test'; body = `You have started this test. ${a.answered} of ${data.totalQuestions} answered. Finish before ${when(data.closesAt)}.`; action = { label: 'Continue test', run: () => onStart(data.testId!) } }
      else { title = 'This week’s test is open'; body = `${data.totalQuestions} questions. Once you start, you stay in the test until you finish it. It closes on ${when(data.closesAt)}.`; action = { label: 'Start test', run: () => onStart(data.testId!) } }
      break
    case 'marking': mood = 'think'; title = a ? 'Class ranks are coming' : 'This week’s test has closed'; body = `${a ? scored : 'You didn’t take it. '}${ranksOn}`; action = myResult; break
    case 'results': mood = 'cheer'; title = 'Class ranks are out!'; body = `${scored}See ${a ? 'your rank and ' : ''}how everyone in your class did. ${next}`; action = { label: 'See results', run: () => onResults(data.testId!) }; break
  }
  return (
    <section className={`rounded-3xl border-2 border-gray-900 p-6 shadow-[4px_4px_0_#111] ${action ? 'bg-yellow-50' : 'bg-violet-100'}`} data-testid="weekly-test-current" data-state={data.state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-extrabold uppercase tracking-wider text-gray-600">Week of {day(data.weekStart)}</p>
        {data.state === 'open' && a?.status !== 'submitted' && <TimeLeft key={data.now} now={data.now} closesAt={data.closesAt} onZero={onDeadline} />}
      </div>
      <div className="mt-3 flex items-end gap-2">
        <Infi mood={mood} size={112} />
        {daysToNext !== null && <PlaySticker name="wrapped-gift" size="hero" tilt={8} />}
        {daysToNext !== null && daysToNext > 0 && <span className="sb-chip mb-8" data-size="lg" data-tone="yellow" data-testid="weekly-test-countdown">Opens in {daysToNext} day{daysToNext === 1 ? '' : 's'}</span>}
      </div>
      <h2 className="mt-2 text-2xl font-extrabold" data-testid="weekly-test-title">{title}</h2>
      <p className="mt-2 text-gray-700">{body}</p>
      {data.testId !== null && (
        <p className="mt-3 inline-flex items-center gap-2 text-sm font-bold text-gray-700" data-testid="weekly-test-participants">
          <Users className="h-4 w-4" aria-hidden="true" />{data.participants} of {data.classSize} students {data.state === 'open' ? 'have finished so far' : 'took part'}
        </p>
      )}
      {action && <div className="mt-5"><button type="button" disabled={busy} onClick={action.run} className={MAIN_BUTTON} data-testid="weekly-test-action">{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{action.label}</button></div>}
    </section>
  )
}

function History({ rows, busy, onOpen }: { rows: HistoryRow[]; busy: boolean; onOpen: (id: number) => void }) {
  return (
    <section aria-labelledby="weekly-test-history" className="space-y-3" data-testid="weekly-test-history">
      <h2 id="weekly-test-history" className="text-lg font-extrabold">My tests</h2>
      {rows.length === 0 ? <p className="sb-card-soft flex items-center gap-3 p-4 text-sm font-semibold" data-tone="yellow"><Sticker name="trophy" size="md" tilt={-8} />Your tests and scores will be listed here.</p> : (
        <ul className="divide-y rounded-2xl border-2 border-gray-300 bg-white">
          {rows.map(r => (
            <li key={r.testId} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`weekly-test-history-${r.testId}`}>
              <span className="min-w-0">
                <span className="block font-bold">{day(r.weekStart)}</span>
                <span className="block text-sm text-gray-600">
                  {!r.taken ? 'Missed' : `Score ${r.score}/${r.total} · ${r.resultsOut ? `Rank ${r.rank} of ${r.participants}` : `Class rank on ${when(r.resultsAt)}`}`}
                </span>
              </span>
              {(r.taken || r.resultsOut) && <button type="button" disabled={busy} onClick={() => onOpen(r.testId)} className={PLAIN_BUTTON} aria-label={`See results of ${day(r.weekStart)}`} data-testid={`weekly-test-history-open-${r.testId}`}>Results</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ── Taking it ─────────────────────────────────────────────────────────────────
/**
 * Keeps a student in the test: it covers the portal's menus, Back stays here, and closing the tab asks first.
 * A browser can always be closed, so every answer is saved at once and the test reopens where it was.
 */
function useStayInTest() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const behind = Array.from(ref.current?.parentElement?.children ?? []).filter((e): e is HTMLElement => e instanceof HTMLElement && e !== ref.current && !e.inert)
    behind.forEach(e => { e.inert = true })
    const scroll = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const stay = () => window.history.pushState(null, '', window.location.href)
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    stay(); stay() // two, so a quick double press of Back doesn't get past
    window.addEventListener('popstate', stay)
    window.addEventListener('beforeunload', ask)
    return () => {
      behind.forEach(e => { e.inert = false })
      document.body.style.overflow = scroll
      window.removeEventListener('popstate', stay)
      window.removeEventListener('beforeunload', ask)
    }
  }, [])
  return ref
}

function Player({ attempt, onExit, onFinished }: { attempt: AttemptView; onExit: (message: string) => void; onFinished: () => Promise<void> }) {
  const ref = useStayInTest()
  const [questions, setQuestions] = useState(attempt.questions)
  const [index, setIndex] = useState(Math.max(0, attempt.questions.findIndex(q => q.chosenIndex === null)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const q = questions[index]
  const last = questions.length - 1
  const open = questions.filter(x => x.chosenIndex === null).length
  const timeUp = () => onExit('Time is up. The answers you saved were counted.')

  async function send(work: () => Promise<unknown>) {
    setSaving(true); setError(null)
    try { await work() } catch (e) {
      if (e instanceof ApiError && (e.code === 'DEADLINE_PASSED' || e.code === 'ALREADY_FINISHED')) { onExit(e.message); return }
      setError((e as Error).message)
    }
    setSaving(false)
  }
  const choose = (option: number) => send(async () => {
    await call(`${API}/${attempt.testId}/answers`, 'PUT', { question_id: q.id, chosen_index: option })
    setQuestions(list => list.map(x => (x.id === q.id ? { ...x, chosenIndex: option } : x)))
  })
  const finish = () => send(async () => {
    await call(`${API}/${attempt.testId}/submit`, 'POST')
    celebrate('You did it!')
    await onFinished()
  })
  const go = (i: number) => { setIndex(i); setConfirming(false) }

  // Inside .portal-root, which carries the student theme.
  return createPortal(
    <div ref={ref} role="region" aria-label="Weekly test" className="fixed inset-0 z-[200] overflow-y-auto bg-[#fdf6ec] px-4 py-5 sm:py-8" data-testid="weekly-test-player">
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-lg font-extrabold">Weekly test</p>
        <span className="text-sm font-bold text-gray-700" data-testid="weekly-test-answered">{questions.length - open} / {questions.length} answered</span>
        <TimeLeft now={attempt.now} closesAt={attempt.closesAt} onZero={timeUp} />
      </div>
      <ol className="flex flex-wrap gap-1.5" aria-label="Questions">
        {questions.map((x, i) => (
          <li key={x.id}>
            <button type="button" onClick={() => go(i)} aria-current={i === index ? 'step' : undefined} aria-label={`Question ${i + 1}${x.chosenIndex !== null ? ', answered' : ''}`} data-testid={`weekly-test-dot-${i + 1}`}
              className={`h-9 min-w-9 rounded-full border-2 px-1 text-sm font-extrabold ${i === index ? 'border-gray-900 bg-gray-900 text-white' : x.chosenIndex !== null ? 'border-emerald-600 bg-emerald-100' : 'border-gray-300 bg-white'}`}>{i + 1}</button>
          </li>
        ))}
      </ol>
      <QuizBuddy answered={questions.length - open} total={questions.length} />
      <div className="rounded-3xl border-2 border-gray-900 bg-white p-5 sm:p-6">
        <p className="text-xs font-extrabold uppercase tracking-wider text-gray-600">Question {index + 1} · {q.subject}</p>
        <h2 className="mt-2 text-xl font-extrabold leading-snug" lang={langOf(q.language)} data-testid="weekly-test-stem">{q.stem}</h2>
        <div className="mt-5 grid gap-3" role="radiogroup" aria-label="Choose an answer" lang={langOf(q.language)}>
          {q.options.map((opt, i) => {
            const chosen = q.chosenIndex === i
            return (
              <button key={i} type="button" role="radio" aria-checked={chosen} disabled={saving} onClick={() => choose(i)} data-testid={`weekly-test-option-${i}`}
                className={`flex min-h-14 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-semibold ${chosen ? 'border-gray-900 bg-yellow-200' : 'border-gray-300 bg-white hover:border-gray-900'}`}>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 text-sm font-extrabold ${chosen ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-400'}`}>{LETTERS[i]}</span>
                <span className="min-w-0 flex-1 break-words">{opt}</span>
              </button>
            )
          })}
        </div>
      </div>
      {error && <StudentAlert testId="weekly-test-player-error">{error}</StudentAlert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" disabled={index === 0} onClick={() => go(index - 1)} className={PLAIN_BUTTON} data-testid="weekly-test-previous"><ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
        {index < last && <button type="button" onClick={() => go(index + 1)} className={PLAIN_BUTTON} data-testid="weekly-test-next">Next <ChevronRight className="h-4 w-4" aria-hidden="true" /></button>}
        {(index === last || open === 0) && !confirming && <button type="button" disabled={saving} onClick={() => setConfirming(true)} className={MAIN_BUTTON} data-testid="weekly-test-finish">Finish test</button>}
      </div>
      {confirming && (
        <div role="alertdialog" aria-label="Finish the test?" className="rounded-2xl border-2 border-gray-900 bg-yellow-50 p-4" data-testid="weekly-test-confirm">
          <p className="font-bold">{open > 0 ? `${open} question${open === 1 ? ' is' : 's are'} not answered and will count as wrong. ` : ''}You can’t change your answers after finishing.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" disabled={saving} onClick={finish} className={MAIN_BUTTON} data-testid="weekly-test-confirm-finish">{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Yes, finish</button>
            <button type="button" disabled={saving} onClick={() => setConfirming(false)} className={PLAIN_BUTTON} data-testid="weekly-test-confirm-cancel">Not yet</button>
          </div>
        </div>
      )}
    </div>
    </div>,
    document.querySelector('.portal-root') ?? document.body,
  )
}

// ── Results ───────────────────────────────────────────────────────────────────
function Results({ view, onBack }: { view: ResultsView; onBack: () => void }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="weekly-test-results">
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-gray-700 hover:underline" data-testid="weekly-test-results-back"><ChevronLeft className="h-4 w-4" aria-hidden="true" /> Weekly test</button>
      <div className="rounded-3xl border-2 border-gray-900 bg-yellow-50 p-6 shadow-[4px_4px_0_#111]">
        <p className="text-xs font-extrabold uppercase tracking-wider text-gray-600">{view.rankingOut ? 'Results' : 'Your result'} · week of {day(view.weekStart)}</p>
        {view.me ? (
          <p className="mt-2 text-3xl font-extrabold" data-testid="weekly-test-my-result">{view.me.rank === null ? <>{view.me.score} / {view.total}</> : <>Rank {view.me.rank} <span className="text-xl">· {view.me.score} / {view.total}</span></>}</p>
        ) : <p className="mt-2 text-xl font-extrabold" data-testid="weekly-test-my-result">You didn’t take this test</p>}
        {view.subjects.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Right answers per subject" data-testid="weekly-test-subjects">
            {view.subjects.map(s => <li key={s.subject} className="rounded-full border-2 border-gray-300 bg-white px-3 py-1 text-sm font-bold">{s.subject} {s.correct}/{s.total}</li>)}
          </ul>
        )}
        {view.rankingOut && <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
          {([['Took part', `${view.participants} of ${view.classSize}`, 'participants'], ['Highest', view.highest ?? '–', 'highest'], ['Class average', view.average ?? '–', 'average']] as const).map(([label, value, key]) => (
            <div key={key} className="rounded-2xl border-2 border-gray-300 bg-white px-2 py-3"><dt className="text-xs font-bold text-gray-600">{label}</dt><dd className="text-lg font-extrabold tabular-nums" data-testid={`weekly-test-${key}`}>{value}</dd></div>
          ))}
        </dl>}
      </div>
      <section aria-labelledby="weekly-test-ranking">
        <h2 id="weekly-test-ranking" className="mb-3 flex items-center gap-2 text-lg font-extrabold"><Trophy className="h-5 w-5 text-amber-500" aria-hidden="true" /> Class ranking</h2>
        {!view.rankingOut ? <p className="rounded-2xl border-2 border-gray-300 bg-white p-4 text-sm font-semibold" data-testid="weekly-test-ranking-pending">Your rank and the class ranking come out on {when(view.rankingAt)}.</p> : view.ranking.length === 0 ? <p className="text-sm text-gray-600">Nobody took this test.</p> : (
          <>
          <Podium rows={view.ranking.filter(r => r.score > 0).map(r => ({ rank: r.rank, name: r.name, score: `${r.score} / ${view.total}`, isMe: r.isMe }))} />
          <table className="mt-4 w-full overflow-hidden rounded-2xl border-2 border-gray-300 bg-white text-left" data-testid="weekly-test-ranking-table">
            <thead className="bg-gray-100 text-xs uppercase text-gray-600"><tr><th scope="col" className="px-4 py-2">Rank</th><th scope="col" className="px-2 py-2">Student</th><th scope="col" className="px-4 py-2 text-right">Score</th></tr></thead>
            <tbody className="divide-y">
              {view.ranking.map((r, i) => (
                <tr key={i} className={r.isMe ? 'bg-yellow-100 font-extrabold' : ''} aria-current={r.isMe || undefined}>
                  <td className="px-4 py-2.5 tabular-nums">{r.rank}</td><td className="break-words px-2 py-2.5">{r.name}{r.isMe && ' (you)'}</td><td className="px-4 py-2.5 text-right tabular-nums">{r.score}/{view.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
        {view.rankingOut && <p className="mt-2 text-xs text-gray-600">Students with the same score share a rank.</p>}
      </section>
      {view.review.length > 0 && (
        <details className="rounded-2xl border-2 border-gray-300 bg-white p-4" data-testid="weekly-test-review">
          <summary className="cursor-pointer font-extrabold">Check my answers</summary>
          <ol className="mt-4 space-y-5">{view.review.map((q, i) => <Reviewed key={q.id} q={q} n={i + 1} />)}</ol>
        </details>
      )}
    </div>
  )
}

function Reviewed({ q, n }: { q: ReviewQuestion; n: number }) {
  const right = q.chosenIndex === q.correctIndex
  return (
    <li className="border-t pt-4" lang={langOf(q.language)}>
      <p className="text-xs font-bold text-gray-600">{n} · {q.subject}{q.topic && ` · ${q.topic}`}</p>
      <p className="mt-1 flex gap-2 font-bold">
        {right ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-label="Right" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-label="Wrong" />}{q.stem}
      </p>
      <p className="mt-1 text-sm">{q.chosenIndex === null ? 'You didn’t answer.' : right ? '' : `Your answer: ${q.options[q.chosenIndex]}.`} <strong>Right answer: {q.options[q.correctIndex]}</strong></p>
      {q.explanation && <p className="mt-1 text-sm text-gray-700">{q.explanation}</p>}
    </li>
  )
}
