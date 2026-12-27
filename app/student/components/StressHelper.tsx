'use client'
// Stress helper (#665), student side: a private five-question check, a result in plain words and calming tools.
// Parents see only how stressed the child felt each day, never the answers or the causes, and the screen says so.
// This is not a diagnosis; the free helpline is always on screen.
import { useEffect, useRef, useState } from 'react'
import {
  ANSWER_LABELS, CAUSES, CAUSE_LABEL, LEVEL_LABEL, QUESTIONS,
  type Cause, type DayLevel, type Level, type Tool,
} from '@/lib/stress/rules'
import { StudentPageIntro } from './StudentExperience'

type Today = { score: number; level: Level; label: string; answers: number[]; causes: Cause[]; tools: Tool[] }
type State = { enabled: false } | { enabled: true; today: Today | null; week: DayLevel[] }
type Step = 'start' | 'questions' | 'causes' | 'result'

const LEVEL_TONE: Record<Level, string> = { low: 'bg-emerald-100 text-emerald-900', medium: 'bg-amber-100 text-amber-900', high: 'bg-rose-100 text-rose-900' }
const LEVEL_MESSAGE: Record<Level, string> = {
  low: 'You seem fairly calm right now. Keep doing what helps you.',
  medium: 'You have a fair bit on your mind. A few minutes of slow breathing can take the edge off.',
  high: 'That sounds like a lot to carry. Try one of the tools below, and think about telling someone you trust how you feel.',
}
const TOOL_LABEL: Record<Tool, string> = { breathing: 'Slow breathing', grounding: '5-4-3-2-1 grounding', exam_tips: 'Exam and homework tips', sleep_tips: 'Sleep tips' }
const ALL_TOOLS: Tool[] = ['breathing', 'grounding', 'exam_tips', 'sleep_tips']

const EXAM_TIPS = [
  'Break a big chapter into small parts and finish one part at a time.',
  'Study for 25 minutes, then rest for 5. Stand up, stretch or drink water.',
  'Write down what is worrying you. It often feels smaller on paper.',
  'Ask your teacher about anything you don’t understand. Asking early saves stress later.',
  'Before a test, breathe slowly three times and start with a question you know.',
]
const SLEEP_TIPS = [
  'Put the phone away 30 minutes before bed.',
  'Go to bed and wake up at about the same time every day.',
  'If thoughts keep you awake, write them down and tell yourself you will deal with them tomorrow.',
  'A warm bath or a glass of warm milk can help you wind down.',
]
const GROUNDING = [
  'Look around and name 5 things you can see.',
  'Notice 4 things you can touch, like your chair or your sleeve.',
  'Listen for 3 things you can hear.',
  'Find 2 things you can smell.',
  'Name 1 thing you can taste, or one thing you like about yourself.',
]
const BREATH = [
  { say: 'Breathe in', seconds: 4, grow: true },
  { say: 'Hold', seconds: 4, grow: true },
  { say: 'Breathe out slowly', seconds: 6, grow: false },
]

const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })

function Breathing() {
  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState(0)
  const [rounds, setRounds] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!running) return
    timer.current = setTimeout(() => {
      const next = (phase + 1) % BREATH.length
      if (next === 0) {
        if (rounds + 1 >= 5) { setRunning(false); setPhase(0); setRounds(0); return }
        setRounds(r => r + 1)
      }
      setPhase(next)
    }, BREATH[phase].seconds * 1000)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [running, phase, rounds])
  const step = BREATH[phase]
  return (
    <div className="flex flex-col items-center gap-4 py-2" data-testid="stress-tool-breathing">
      <div aria-hidden="true" className="flex h-40 w-40 items-center justify-center rounded-full bg-sky-100">
        <div className="rounded-full bg-sky-400/70 motion-safe:transition-all motion-safe:ease-in-out"
          style={{ width: running && step.grow ? 144 : 56, height: running && step.grow ? 144 : 56, transitionDuration: `${step.seconds}s` }} />
      </div>
      <p className="text-lg font-extrabold" role="status" aria-live="polite">{running ? `${step.say} (${rounds + 1} of 5)` : 'Five slow breaths, about a minute'}</p>
      <button type="button" onClick={() => { setRunning(r => !r); setPhase(0); setRounds(0) }} data-testid="stress-breathing-toggle"
        className="rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white">{running ? 'Stop' : 'Start'}</button>
    </div>
  )
}

function Grounding() {
  const [i, setI] = useState(0)
  return (
    <div className="space-y-3" data-testid="stress-tool-grounding">
      <p className="text-lg font-extrabold" aria-live="polite">{i < GROUNDING.length ? GROUNDING[i] : 'Well done. Notice how you feel now.'}</p>
      <div className="flex gap-2">
        {i < GROUNDING.length
          ? <button type="button" onClick={() => setI(i + 1)} data-testid="stress-grounding-next" className="rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white">Next</button>
          : <button type="button" onClick={() => setI(0)} data-testid="stress-grounding-again" className="rounded-full border-2 border-slate-300 px-5 py-2 text-sm font-bold">Do it again</button>}
      </div>
    </div>
  )
}

function Tips({ items, testId }: { items: string[]; testId: string }) {
  return <ul className="list-disc space-y-2 pl-5 text-sm font-semibold text-slate-700" data-testid={testId}>{items.map(t => <li key={t}>{t}</li>)}</ul>
}

export default function StressHelper() {
  const [state, setState] = useState<State | null>(null)
  const [step, setStep] = useState<Step>('start')
  const [answers, setAnswers] = useState<(number | null)[]>(QUESTIONS.map(() => null))
  const [causes, setCauses] = useState<Cause[]>([])
  const [result, setResult] = useState<{ level: Level; label: string; tools: Tool[] } | null>(null)
  const [tool, setTool] = useState<Tool | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = () => fetch('/api/student/stress', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((s: State) => {
      setState(s)
      if (s.enabled && s.today) { setResult({ level: s.today.level, label: s.today.label, tools: s.today.tools }); setStep('result') }
    })
    .catch(() => setError('This couldn’t be loaded. Please try again later.'))

  useEffect(() => { void load() }, [])

  async function submit() {
    if (answers.some(a => a === null)) return
    setSaving(true); setError('')
    try {
      const r = await fetch('/api/student/stress', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers, causes }),
      })
      if (!r.ok) throw new Error(String(r.status))
      const saved: { level: Level; label: string; tools: Tool[] } = await r.json()
      setResult(saved); setStep('result'); setTool(saved.tools[0] ?? null)
      void load()
    } catch {
      setError('That didn’t save. Please try again.')
    } finally { setSaving(false) }
  }

  function openTool(t: Tool) {
    setTool(t)
    void fetch('/api/student/stress/tool', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: t }) }).catch(() => {})
  }

  function restart() {
    setAnswers(QUESTIONS.map(() => null)); setCauses([]); setTool(null); setStep('questions')
  }

  if (state && !state.enabled) return null
  const week = state?.enabled ? state.week : []

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="student-stress-helper">
      <StudentPageIntro eyebrow="Feel calmer" title="Stress helper" sticker="seedling" tone="mint"
        description="Answer five quick questions about the last few days, then try a tool that helps you calm down. It takes two minutes." />

      <section className="rounded-[22px] border-2 border-slate-900/10 bg-white/90 p-5 shadow-sm sm:p-6">
        {step === 'start' && (
          <div className="space-y-4">
            <h2 className="sb-display text-2xl">How have the last few days been?</h2>
            <p className="text-sm font-semibold text-slate-700">
              Your answers stay private. Your parent sees only whether you felt calm, a bit stressed or very stressed each day, never your answers or what it was about.
              Your school doesn’t see any of it. This is not a test and not a diagnosis.
            </p>
            <button type="button" onClick={() => setStep('questions')} data-testid="stress-start"
              className="rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white">Start</button>
          </div>
        )}

        {step === 'questions' && (
          <div className="space-y-5">
            <h2 className="sb-display text-2xl">In the last few days…</h2>
            {QUESTIONS.map((q, qi) => (
              <fieldset key={q} className="space-y-2">
                <legend className="text-base font-extrabold">{q}</legend>
                <div className="flex flex-wrap gap-2">
                  {ANSWER_LABELS.map((label, value) => (
                    <button key={label} type="button" aria-pressed={answers[qi] === value} data-testid={`stress-q${qi}-${value}`}
                      onClick={() => setAnswers(a => a.map((v, i) => (i === qi ? value : v)))}
                      className="rounded-full border-2 border-slate-200 bg-white px-3 py-1.5 text-sm font-bold hover:border-slate-400 aria-pressed:border-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white">
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>
            ))}
            <button type="button" disabled={answers.some(a => a === null)} onClick={() => setStep('causes')} data-testid="stress-next"
              className="rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">Next</button>
          </div>
        )}

        {step === 'causes' && (
          <div className="space-y-4">
            <h2 className="sb-display text-2xl">Is it about any of these?</h2>
            <p className="text-sm font-semibold text-slate-600">Pick any that fit, or none. Only you see this.</p>
            <div className="flex flex-wrap gap-2">
              {CAUSES.map(c => (
                <button key={c} type="button" aria-pressed={causes.includes(c)} data-testid={`stress-cause-${c}`}
                  onClick={() => setCauses(cs => (cs.includes(c) ? cs.filter(x => x !== c) : [...cs, c]))}
                  className="rounded-full border-2 border-slate-200 bg-white px-4 py-2 text-sm font-bold hover:border-slate-400 aria-pressed:border-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white">
                  {CAUSE_LABEL[c]}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={saving} onClick={submit} data-testid="stress-submit"
                className="rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">See my result</button>
              <button type="button" onClick={() => setStep('questions')} data-testid="stress-back" className="rounded-full px-4 py-2 text-sm font-bold text-slate-500 hover:underline">Back</button>
            </div>
          </div>
        )}

        {step === 'result' && result && (
          <div className="space-y-4">
            <span className={`inline-block rounded-full px-4 py-1.5 text-sm font-extrabold ${LEVEL_TONE[result.level]}`} data-testid="stress-result-level">{result.label}</span>
            <p className="text-base font-bold text-slate-800">{LEVEL_MESSAGE[result.level]}</p>
            <button type="button" onClick={restart} data-testid="stress-retake" className="text-sm font-bold text-slate-500 underline-offset-2 hover:underline">Answer again</button>
          </div>
        )}
        {error && <p className="mt-3 text-sm font-semibold text-rose-700" role="alert">{error}</p>}
      </section>

      {step === 'result' && (
        <section className="rounded-[22px] border-2 border-slate-900/10 bg-white/90 p-5 shadow-sm sm:p-6" aria-labelledby="stress-tools-title">
          <h2 id="stress-tools-title" className="sb-display text-xl">Tools that help</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {[...(result?.tools ?? []), ...ALL_TOOLS.filter(t => !result?.tools.includes(t))].map(t => (
              <button key={t} type="button" aria-pressed={tool === t} onClick={() => openTool(t)} data-testid={`stress-tool-${t}-open`}
                className="rounded-full border-2 border-slate-200 bg-white px-4 py-2 text-sm font-bold hover:border-slate-400 aria-pressed:border-slate-900">
                {TOOL_LABEL[t]}
              </button>
            ))}
          </div>
          <div className="mt-4">
            {tool === 'breathing' && <Breathing />}
            {tool === 'grounding' && <Grounding />}
            {tool === 'exam_tips' && <Tips items={EXAM_TIPS} testId="stress-tool-exam_tips" />}
            {tool === 'sleep_tips' && <Tips items={SLEEP_TIPS} testId="stress-tool-sleep_tips" />}
          </div>
        </section>
      )}

      {week.length > 0 && (
        <section className="rounded-[22px] border-2 border-slate-900/10 bg-white/90 p-5 shadow-sm sm:p-6" aria-labelledby="stress-week-title">
          <h2 id="stress-week-title" className="sb-display text-xl">Your week</h2>
          <ul className="mt-3 flex flex-wrap gap-2" data-testid="stress-week">
            {week.map(d => (
              <li key={d.day} className={`rounded-2xl px-3 py-2 text-center text-xs font-bold ${LEVEL_TONE[d.level]}`}>
                <span className="block">{dayName(d.day)}</span>{LEVEL_LABEL[d.level]}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="rounded-2xl bg-sky-50 p-4 text-sm font-semibold text-slate-800" data-testid="stress-helpline">
        If you feel very low or unsafe, talk to a parent, a teacher or someone you trust. You can also call Tele-MANAS on{' '}
        <a href="tel:14416" className="font-extrabold underline">14416</a>, free, any time of day or night.
      </p>
    </div>
  )
}
