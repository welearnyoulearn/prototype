'use client'
// Daily mood check-in on the student home (#656). Two taps, always skippable. "Very low" shows a kind message,
// the free helpline and "Would you like to talk with someone at home?" (#671: a yes tells the parents). The child's
// answer is never shown back as a score.
import { useEffect, useState } from 'react'
import { MOODS, MOOD_EMOJI, MOOD_LABEL, REASONS, REASON_LABEL, type Mood, type Reason } from '@/lib/mood/rules'

type State = { enabled: false } | {
  enabled: true; day: string; answered: boolean; mood: Mood | null; wantsTalk: boolean | null
  helpline: { name: string; number: string; tollFree: string }
}

const SKIP_KEY = 'wlyl-mood-skipped'

export default function MoodCheckIn() {
  const [state, setState] = useState<State | null>(null)
  const [mood, setMood] = useState<Mood | null>(null)
  const [step, setStep] = useState<'ask' | 'reason' | 'low' | 'done' | 'hidden'>('ask')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    let live = true
    fetch('/api/student/mood', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { enabled: false }))
      .then((s: State) => {
        if (!live) return
        setState(s)
        if (!s.enabled) return
        if (s.answered) setStep('hidden')
        else if (typeof window !== 'undefined' && window.localStorage.getItem(SKIP_KEY) === s.day) setStep('hidden')
      })
      .catch(() => { if (live) setState({ enabled: false }) })
    return () => { live = false }
  }, [])

  if (!state?.enabled || step === 'hidden') return null

  async function save(input: { mood: Mood; reason?: Reason | null; wants_talk?: boolean | null }) {
    setSaving(true)
    setError(false)
    try {
      const r = await fetch('/api/student/mood', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mood: input.mood, reason: input.reason ?? null, wants_talk: input.wants_talk ?? null }),
      })
      if (!r.ok) throw new Error(String(r.status))
      return true
    } catch {
      setError(true)
      return false
    } finally {
      setSaving(false)
    }
  }

  async function pick(m: Mood) {
    setMood(m)
    if (!await save({ mood: m })) return
    setStep(m === 'very_low' ? 'low' : 'reason')
  }

  function skip() {
    if (state?.enabled) window.localStorage.setItem(SKIP_KEY, state.day)
    setStep('hidden')
  }

  const help = state.helpline
  return (
    <section aria-labelledby="mood-title" data-testid="student-mood-checkin"
      className="rounded-[22px] border-2 border-slate-900/10 bg-white/90 p-5 shadow-sm sm:p-6">
      {step === 'ask' && (
        <>
          <div className="flex items-start justify-between gap-3">
            <h2 id="mood-title" className="sb-display text-2xl">How do you feel today?</h2>
            <button type="button" onClick={skip} data-testid="student-mood-skip" className="text-sm font-bold text-slate-500 underline-offset-2 hover:underline">
              Skip
            </button>
          </div>
          <div className="mt-4 grid grid-cols-5 gap-2" role="group" aria-label="How do you feel today?">
            {MOODS.map(m => (
              <button key={m} type="button" disabled={saving} onClick={() => pick(m)} data-testid={`student-mood-${m}`}
                aria-pressed={mood === m}
                className="flex flex-col items-center gap-1 rounded-2xl border-2 border-transparent bg-slate-50 px-1 py-3 text-xs font-bold hover:border-slate-300 disabled:opacity-60 aria-pressed:border-slate-900 sm:text-sm">
                <span className="text-3xl" aria-hidden="true">{MOOD_EMOJI[m]}</span>
                {MOOD_LABEL[m]}
              </button>
            ))}
          </div>
        </>
      )}

      {step === 'reason' && mood && (
        <>
          <h2 id="mood-title" className="sb-display text-2xl">Thanks for telling me.</h2>
          <p className="mt-2 text-sm font-semibold text-slate-600">Is it mostly about one of these? You can skip this.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {REASONS.map(r => (
              <button key={r} type="button" disabled={saving} data-testid={`student-mood-reason-${r}`}
                onClick={async () => { if (await save({ mood, reason: r })) setStep('done') }}
                className="rounded-full border-2 border-slate-200 bg-white px-4 py-2 text-sm font-bold hover:border-slate-400 disabled:opacity-60">
                {REASON_LABEL[r]}
              </button>
            ))}
            <button type="button" onClick={() => setStep('done')} data-testid="student-mood-reason-skip"
              className="rounded-full px-4 py-2 text-sm font-bold text-slate-500 hover:underline">Skip</button>
          </div>
        </>
      )}

      {step === 'low' && (
        <>
          <h2 id="mood-title" className="sb-display text-2xl">I’m sorry today feels so hard.</h2>
          <p className="mt-2 text-sm font-semibold text-slate-700">
            You don’t have to carry this alone. Talking to someone you trust can really help.
          </p>
          <p className="mt-3 rounded-2xl bg-sky-50 p-3 text-sm font-semibold text-slate-800">
            You can call {help.name} on <a href={`tel:${help.number}`} className="font-extrabold underline" data-testid="student-mood-helpline">{help.number}</a>,
            free, any time of day or night.
          </p>
          <p className="mt-4 text-base font-extrabold">Would you like to talk with someone at home about it?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={saving} data-testid="student-mood-talk-yes"
              onClick={async () => { if (await save({ mood: 'very_low', wants_talk: true })) setStep('done') }}
              className="rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white disabled:opacity-60">Yes, please</button>
            <button type="button" disabled={saving} data-testid="student-mood-talk-no"
              onClick={async () => { if (await save({ mood: 'very_low', wants_talk: false })) setStep('done') }}
              className="rounded-full border-2 border-slate-300 px-5 py-2 text-sm font-bold disabled:opacity-60">Not now</button>
          </div>
        </>
      )}

      {step === 'done' && (
        <div className="flex items-center justify-between gap-3">
          <p id="mood-title" className="text-base font-bold" role="status">
            {mood === 'very_low' ? 'Thank you for telling me. Be gentle with yourself today.' : 'Thanks! See you tomorrow.'}
          </p>
          <button type="button" onClick={() => setStep('hidden')} data-testid="student-mood-close" className="text-sm font-bold text-slate-500 hover:underline">
            Close
          </button>
        </div>
      )}

      {error && <p className="mt-3 text-sm font-semibold text-rose-700" role="alert">That didn’t save. Please try again.</p>}
    </section>
  )
}
