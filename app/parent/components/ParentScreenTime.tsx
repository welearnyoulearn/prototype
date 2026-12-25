'use client'

// Screen Time and eye protection (#647), parent side: one child's daily limit, eye protection, and use this week.
import { useCallback, useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import { LIMIT_CHOICES, limitLabel, minutesLabel, type EyeMode } from '@/lib/screenTime/rules'

type Data = {
  enabled: boolean
  settings: { limitMinutes: number | null; eyeMode: EyeMode; updatedAt: string | null }
  today: { usedSeconds: number; remainingSeconds: number | null; locked: boolean }
  week: { day: string; seconds: number }[]
}

const EYE_CHOICES: { value: EyeMode; label: string; hint: string }[] = [
  { value: 'evening', label: 'Evenings', hint: 'A warm, softer screen from 7 PM to 6 AM' },
  { value: 'always', label: 'Always', hint: 'A warm, softer screen all day' },
  { value: 'off', label: 'Off', hint: 'No filter and no rest reminders' },
]

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })

export default function ParentScreenTime({ studentId, studentName }: { studentId: number; studentName: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [limit, setLimit] = useState<number | null>(null)
  const [eyeMode, setEyeMode] = useState<EyeMode>('evening')

  const load = useCallback((signal?: AbortSignal) =>
    fetch(`/api/parent/screen-time?student_id=${studentId}`, { cache: 'no-store', signal })
      .then(async res => {
        if (!res.ok) throw new Error(`Screen time returned ${res.status}`)
        const d: Data = await res.json()
        setData(d)
        setLimit(d.settings.limitMinutes)
        setEyeMode(d.settings.eyeMode)
        setProblem('')
      })
      .catch(err => {
        if (signal?.aborted) return
        console.error('[parent screen time]', err)
        setProblem('This couldn’t be loaded. Press Refresh to try again.')
      }), [studentId])

  useEffect(() => {
    const abort = new AbortController()
    void load(abort.signal)
    return () => abort.abort()
  }, [load])

  const save = async () => {
    setBusy(true); setSaved(false)
    try {
      const res = await fetch('/api/parent/screen-time', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_id: studentId, daily_limit_minutes: limit, eye_mode: eyeMode }),
      })
      if (!res.ok) throw new Error(`Save returned ${res.status}`)
      const d: Data = await res.json()
      setData(d); setSaved(true); setProblem('')
    } catch (err) {
      console.error('[parent screen time]', err)
      setProblem('That didn’t save. Please try again.')
    } finally { setBusy(false) }
  }

  const changed = data != null && (limit !== data.settings.limitMinutes || eyeMode !== data.settings.eyeMode)
  const most = Math.max(1, ...(data?.week.map(d => d.seconds) ?? [0]), (data?.settings.limitMinutes ?? 0) * 60)
  // Keep a limit that isn't in the usual list (set before the list changed) choosable.
  const choices = data && !LIMIT_CHOICES.includes(data.settings.limitMinutes) ? [...LIMIT_CHOICES, data.settings.limitMinutes] : LIMIT_CHOICES

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5" data-testid="parent-screen-time">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-gray-900">Screen time: {studentName}</h2>
        <button type="button" onClick={() => void load()} className="min-h-10 rounded-lg border bg-white px-4 text-sm" data-testid="parent-screen-time-refresh">Refresh</button>
      </div>
      {problem && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{problem}</p>}
      {!data && !problem && <Loading inline />}

      {data && !data.enabled && <p className="rounded-2xl border bg-white p-4 text-sm">Your school has not turned this feature on.</p>}

      {data?.enabled && (
        <>
          <section className="rounded-2xl border bg-white p-4 shadow-xs" data-testid="parent-screen-time-today">
            <p className="text-sm text-gray-600">Today on WLYL</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">{minutesLabel(data.today.usedSeconds)}</p>
            <p className="mt-1 text-sm text-gray-700">
              {data.settings.limitMinutes == null
                ? 'No daily limit is set.'
                : data.today.locked
                  ? `${studentName} has used today’s ${limitLabel(data.settings.limitMinutes)}. WLYL opens again after midnight.`
                  : `${minutesLabel(data.today.remainingSeconds ?? 0)} left of ${limitLabel(data.settings.limitMinutes)}.`}
            </p>
            <div className="mt-4 flex h-28 items-end gap-2" aria-label="Use over the last 7 days">
              {data.week.map(d => (
                <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
                  <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${Math.max(2, Math.round((d.seconds / most) * 88))}px` }} title={`${dayLabel(d.day)}: ${minutesLabel(d.seconds)}`} />
                  <span className="text-[11px] text-gray-600">{dayLabel(d.day)}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-gray-500">Only time with the WLYL website open and in use is counted for now; the phone app will count too once it is updated. What your child opens is not recorded.</p>
          </section>

          <section className="space-y-4 rounded-2xl border bg-white p-4 shadow-xs">
            <div>
              <label htmlFor="screen-time-limit" className="block font-semibold text-gray-900">Daily limit</label>
              <p className="text-sm text-gray-600">When it is used up, WLYL shows a break screen until midnight.</p>
              <select
                id="screen-time-limit"
                value={limit ?? ''}
                onChange={e => setLimit(e.target.value === '' ? null : Number(e.target.value))}
                className="mt-2 min-h-10 w-full max-w-xs rounded-lg border bg-white px-3"
                data-testid="parent-screen-time-limit"
              >
                {choices.map(c => <option key={c ?? 'none'} value={c ?? ''}>{limitLabel(c)}</option>)}
              </select>
            </div>

            <fieldset>
              <legend className="font-semibold text-gray-900">Eye protection</legend>
              <p className="text-sm text-gray-600">A warm, softer screen and a reminder to look away for 20 seconds every 20 minutes.</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {EYE_CHOICES.map(c => (
                  <label key={c.value} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${eyeMode === c.value ? 'border-primary bg-primary/5' : ''}`}>
                    <input type="radio" name="eye-mode" value={c.value} checked={eyeMode === c.value} onChange={() => setEyeMode(c.value)} className="mt-1" data-testid={`parent-screen-time-eye-${c.value}`} />
                    <span><span className="block font-semibold">{c.label}</span><span className="text-gray-600">{c.hint}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex items-center gap-3">
              <button type="button" disabled={busy || !changed} onClick={() => void save()} className="min-h-10 rounded-lg bg-primary px-4 text-primary-foreground disabled:opacity-50" data-testid="parent-screen-time-save">
                {busy ? 'Saving…' : 'Save'}
              </button>
              {saved && !changed && <span className="text-sm text-green-700" role="status" data-testid="parent-screen-time-saved">Saved</span>}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
