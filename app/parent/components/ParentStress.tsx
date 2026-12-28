'use client'

// Stress helper (#665), parent side: how stressed one child felt each day this week, never their answers or causes.
import { useCallback, useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import { ALERT_HIGH_DAYS, LEVEL_LABEL, type DayLevel, type Level } from '@/lib/stress/rules'

type Data = { enabled: false } | {
  enabled: true; bookingEnabled: boolean; days: DayLevel[]; counts: Record<Level, number>; checks: number; lastAlertDay: string | null
}

const TONE: Record<Level, string> = { low: 'bg-green-100 text-green-900', medium: 'bg-amber-100 text-amber-900', high: 'bg-rose-100 text-rose-900' }
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function ParentStress({ studentId, studentName, onBook }: { studentId: number; studentName: string; onBook?: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [problem, setProblem] = useState('')
  const first = studentName.split(/\s+/)[0] || studentName

  const load = useCallback((signal?: AbortSignal) =>
    fetch(`/api/parent/stress?student_id=${studentId}`, { cache: 'no-store', signal })
      .then(async res => {
        if (!res.ok) throw new Error(`Stress helper returned ${res.status}`)
        setData(await res.json()); setProblem('')
      })
      .catch(err => {
        if (signal?.aborted) return
        console.error('[parent stress]', err)
        setProblem('This couldn’t be loaded. Press Refresh to try again.')
      }), [studentId])

  useEffect(() => {
    const abort = new AbortController()
    void load(abort.signal)
    return () => abort.abort()
  }, [load])

  const veryStressed = data?.enabled ? data.counts.high : 0
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5" data-testid="parent-stress">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-gray-900">Stress this week: {studentName}</h2>
        <button type="button" onClick={() => void load()} className="min-h-10 rounded-lg border bg-white px-4 text-sm" data-testid="parent-stress-refresh">Refresh</button>
      </div>
      {problem && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{problem}</p>}
      {!data && !problem && <Loading inline />}
      {data && !data.enabled && <p className="rounded-2xl border bg-white p-4 text-sm">Your school has not turned this feature on.</p>}

      {data?.enabled && (
        <>
          <section className="rounded-2xl border bg-white p-4 shadow-xs" data-testid="parent-stress-week">
            {data.checks === 0
              ? <p className="text-sm text-gray-700">{first} hasn’t used the stress check this week. You can suggest it: it’s under Stress helper in their portal and takes two minutes.</p>
              : (
                <>
                  <p className="text-sm text-gray-700">{first} checked in on {data.checks} of the last 7 days.</p>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {data.days.map(d => (
                      <li key={d.day} className={`rounded-xl px-3 py-2 text-center text-xs font-semibold ${TONE[d.level]}`} data-testid={`parent-stress-day-${d.day}`}>
                        <span className="block">{dayLabel(d.day)}</span>{LEVEL_LABEL[d.level]}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            <p className="mt-3 text-xs text-gray-500">You see only how stressed {first} felt each day. Their answers and what it was about stay private to them, and the school sees none of it. This is not a diagnosis.</p>
          </section>

          {veryStressed >= ALERT_HIGH_DAYS && (
            <section className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4" data-testid="parent-stress-alert">
              <p className="font-semibold text-gray-900">{first} felt very stressed on {veryStressed} days this week.</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
                <li>Find a calm moment and ask how the week has been. Listening helps more than advice.</li>
                <li>Check sleep, screen time and exam pressure, which are the most common causes.</li>
                <li>Let {first} know it’s fine to talk to you, a teacher or a counsellor.</li>
              </ul>
              {data.bookingEnabled && onBook && (
                <button type="button" onClick={onBook} className="min-h-10 rounded-lg bg-primary px-4 text-sm text-primary-foreground" data-testid="parent-stress-book">
                  Talk to a psychologist
                </button>
              )}
            </section>
          )}

          <p className="rounded-2xl border bg-sky-50 p-4 text-sm text-gray-800">
            If {first} ever talks about hurting themselves or seems unsafe, stay with them and call Tele-MANAS on <a href="tel:14416" className="font-semibold underline">14416</a> (free, any time) or 112 in an emergency.
          </p>
        </>
      )}
    </div>
  )
}
