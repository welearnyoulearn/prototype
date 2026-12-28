'use client'

// Student portal → My future (#661): the interests activity, career cards (saved ones reach the parent too), stream
// options in Class 9 and 10, and the talk-together guide. Class 8 to 10 only.
import { useEffect, useState } from 'react'
import { QUESTIONS, type CareerKey, type InterestArea } from '@/lib/careers/content'
import { CareerList, InterestChips, NmmsNote, StreamList, TalkTogether, type StreamView } from '@/app/components/careers/CareerParts'
import { StudentPageIntro } from './StudentExperience'

type View = {
  enabled: boolean; grade?: string; showsStreams?: boolean; answers?: Record<string, 0 | 1 | 2>; completed?: boolean
  topAreas?: InterestArea[]; saved?: CareerKey[]; streams?: StreamView[]
}
const CHOICES = [{ v: 2, label: 'I like this' }, { v: 1, label: 'Not sure' }, { v: 0, label: 'Not for me' }] as const

export default function StudentCareers() {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [answers, setAnswers] = useState<Record<string, 0 | 1 | 2>>({})
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/student/careers', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<View> })
      .then(v => { if (cancelled) return; setView(v); setAnswers(v.answers ?? {}); setEditing(!v.completed) })
      .catch(() => { if (!cancelled) setError('Could not load this page. Please try again.') })
    return () => { cancelled = true }
  }, [])

  async function post(body: object) {
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/student/careers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!r.ok) throw new Error(String(r.status))
      const v = await r.json() as View
      setView(v)
      return v
    } catch { setError('That didn’t save. Please try again.'); return null } finally { setBusy(false) }
  }

  if (error && !view) return <p className="sb-alert" role="alert">{error}</p>
  if (!view) return null
  if (!view.enabled) return <p className="sb-card p-4">This isn’t open for your class.</p>

  const answered = QUESTIONS.filter(q => q.id in answers).length
  return (
    <div className="mx-auto max-w-4xl space-y-8" data-testid="student-careers">
      <StudentPageIntro eyebrow="Class 8 to 10" title="My future" sticker="rocket" tone="violet"
        description="Find out what you enjoy, read about jobs that use it, and see which studies after Class 10 lead there. There are no wrong answers." />
      {error && <p className="sb-alert" role="alert">{error}</p>}

      <section className="sb-card space-y-4 p-5" data-testid="careers-interests">
        <h2 className="text-xl font-bold">What do you enjoy?</h2>
        {!editing && view.completed ? (
          <>
            <p className="text-sm">Your answers point to:</p>
            <InterestChips areas={view.topAreas ?? []} testid="careers-top-areas" />
            {(view.topAreas ?? []).length === 0 && <p className="text-sm">Nothing stood out yet. That’s fine: try the activity again later, or read the careers below.</p>}
            <button type="button" className="sb-btn" data-size="sm" data-variant="ghost" onClick={() => setEditing(true)} data-testid="careers-change-answers">Change my answers</button>
          </>
        ) : (
          <form className="space-y-3" onSubmit={async e => {
            e.preventDefault()
            if (await post({ action: 'interests', answers })) setEditing(false)
          }}>
            <p className="text-sm">How do you feel about each of these? {answered} of {QUESTIONS.length} answered.</p>
            <ol className="space-y-3">
              {QUESTIONS.map((q, i) => (
                <li key={q.id}>
                  <fieldset>
                    <legend className="font-semibold">{i + 1}. {q.text}</legend>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {CHOICES.map(c => (
                        <button key={c.v} type="button" aria-pressed={answers[q.id] === c.v}
                          className="sb-btn" data-size="sm" data-variant={answers[q.id] === c.v ? undefined : 'ghost'}
                          onClick={() => setAnswers({ ...answers, [q.id]: c.v })} data-testid={`careers-${q.id}-${c.v}`}>{c.label}</button>
                      ))}
                    </div>
                  </fieldset>
                </li>
              ))}
            </ol>
            <button type="submit" className="sb-btn" disabled={busy || answered < QUESTIONS.length} data-testid="careers-save-answers">
              {busy ? 'Saving…' : 'See what this points to'}
            </button>
          </form>
        )}
      </section>

      {view.showsStreams && (view.streams ?? []).length > 0 && (
        <section className="space-y-3" data-testid="careers-streams-section">
          <h2 className="text-xl font-bold">After Class 10: options to look at</h2>
          <StreamList streams={view.streams ?? []} />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Careers to read about</h2>
        <p className="text-sm">Save the ones you want to talk about at home. Your parent sees the careers you save.</p>
        <CareerList areas={view.topAreas ?? []} saved={view.saved ?? []} busy={busy}
          onToggle={(career, saved) => { void post({ action: 'save', career, saved }) }} />
      </section>

      {view.grade && /(^|\D)8$/.test(view.grade) && <NmmsNote />}
      <TalkTogether />
    </div>
  )
}
