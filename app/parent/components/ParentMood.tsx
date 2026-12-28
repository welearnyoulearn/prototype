'use client'

// Daily mood check-in (#656), parent side: one child's last 7 days as counts, and the alerts of the last 30 days.
// Never which day had which answer: a child who knows every answer goes straight home stops answering honestly.
import { useCallback, useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import { MOODS, MOOD_EMOJI, MOOD_LABEL, REASONS, REASON_LABEL, type AlertKind, type WeekSummary } from '@/lib/mood/rules'

type Data =
  | { enabled: false }
  | { enabled: true; helpline: { name: string; number: string; tollFree: string }; week: WeekSummary; alerts: { day: string; kind: AlertKind; label: string }[] }

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function ParentMood({ studentId, studentName }: { studentId: number; studentName: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [problem, setProblem] = useState('')

  const load = useCallback((signal?: AbortSignal) =>
    fetch(`/api/parent/mood?student_id=${studentId}`, { cache: 'no-store', signal })
      .then(async res => {
        if (!res.ok) throw new Error(`Mood returned ${res.status}`)
        setData(await res.json())
        setProblem('')
      })
      .catch(err => {
        if (signal?.aborted) return
        console.error('[parent mood]', err)
        setProblem('This couldn’t be loaded. Press Refresh to try again.')
      }), [studentId])

  useEffect(() => {
    const abort = new AbortController()
    void load(abort.signal)
    return () => abort.abort()
  }, [load])

  const first = studentName.split(' ')[0]
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5" data-testid="parent-mood">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-gray-900">How {first} has been feeling</h2>
        <button type="button" onClick={() => void load()} className="min-h-10 rounded-lg border bg-white px-4 text-sm" data-testid="parent-mood-refresh">Refresh</button>
      </div>
      {problem && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{problem}</p>}
      {!data && !problem && <Loading inline />}
      {data && !data.enabled && <p className="rounded-2xl border bg-white p-4 text-sm">Your school has not turned this feature on.</p>}

      {data?.enabled && (
        <>
          {data.alerts.length > 0 && (
            <section className="rounded-2xl border border-rose-200 bg-rose-50 p-4" data-testid="parent-mood-alerts">
              <h3 className="font-semibold text-gray-900">Days {first} may have needed you</h3>
              <ul className="mt-2 space-y-1 text-sm text-gray-800">
                {data.alerts.map(a => <li key={`${a.day}-${a.kind}`}><span className="font-semibold">{dayLabel(a.day)}:</span> {a.label.toLowerCase()}</li>)}
              </ul>
              <p className="mt-3 text-sm text-gray-700">
                A calm talk usually helps more than questions. If you are worried about {first}’s safety, call {data.helpline.name} on{' '}
                <a href={`tel:${data.helpline.number}`} className="font-semibold underline" data-testid="parent-mood-helpline">{data.helpline.number}</a>, free and open all day and night.
              </p>
            </section>
          )}

          <section className="rounded-2xl border bg-white p-4 shadow-xs" data-testid="parent-mood-week">
            <p className="text-sm text-gray-600">The last 7 days</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{data.week.headline}</p>
            {data.week.answered > 0 && (
              <>
                <div className="mt-4 grid grid-cols-5 gap-2" aria-label="Days of each feeling in the last 7 days">
                  {MOODS.map(m => (
                    <div key={m} className="rounded-xl bg-gray-50 p-2 text-center">
                      <div className="text-2xl" aria-hidden="true">{MOOD_EMOJI[m]}</div>
                      <div className="text-xs text-gray-600">{MOOD_LABEL[m]}</div>
                      <div className="text-lg font-bold tabular-nums">{data.week.counts[m]}</div>
                    </div>
                  ))}
                </div>
                {REASONS.some(r => data.week.reasons[r] > 0) && (
                  <p className="mt-3 text-sm text-gray-700">
                    What it was about: {REASONS.filter(r => data.week.reasons[r] > 0).map(r => `${REASON_LABEL[r].toLowerCase()} (${data.week.reasons[r]})`).join(', ')}
                  </p>
                )}
              </>
            )}
            <p className="mt-3 text-xs text-gray-500">
              {first} checked in on {data.week.answered} of {data.week.days} days. You see the week as a whole, not each day’s answer,
              so {first} can keep answering honestly. You are told the same day if {first} says they feel very low. The school is not told.
            </p>
          </section>
        </>
      )}
    </div>
  )
}
