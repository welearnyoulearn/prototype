'use client'

// Today's lessons for one child's class. The school admin builds and publishes the timetable.
import { useCallback, useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import { TRANSLATIONS, type Lang } from '../translations'

type Period = {
  period_number: number; time_from: string; time_to: string
  subject_name: string | null; teacher_name: string | null
  is_break: boolean; break_label: string | null
}

const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

export default function ParentTodaySchedule({ schoolId, classId, grade, section, lang }: { schoolId: number; classId: number; grade: string; section: string; lang: Lang }) {
  const T = TRANSLATIONS[lang]
  const [periods, setPeriods] = useState<Period[] | null>(null)
  const [day, setDay] = useState('')
  const [failed, setFailed] = useState(false)

  const load = useCallback((signal?: AbortSignal) =>
    fetch(`/api/parent/timetable?school_id=${schoolId}&class_id=${classId}`, { cache: 'no-store', signal })
      .then(async res => {
        if (!res.ok) throw new Error(`Timetable returned ${res.status}`)
        const d: { periods?: Period[]; day?: string } = await res.json()
        setPeriods(d.periods ?? [])
        setDay(d.day ?? '')
        setFailed(false)
      })
      .catch(err => {
        if (signal?.aborted) return
        console.error('[parent timetable]', err)
        setFailed(true)
      }), [schoolId, classId])

  useEffect(() => {
    const ctl = new AbortController()
    load(ctl.signal)
    return () => ctl.abort()
  }, [load])

  const now = new Date()
  const nowMins = now.getHours() * 60 + now.getMinutes()

  return (
    <div className="max-w-2xl space-y-4" data-testid="parent-today-schedule">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">{T.nav.today}</h2>
          {day && <p className="text-xs text-gray-500">{day} · {T.grade} {grade}-{section}</p>}
        </div>
        <button type="button" onClick={() => load()} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-gray-700" data-testid="parent-today-refresh">{T.refresh}</button>
      </div>

      {failed ? (
        <p role="alert" className="text-sm text-red-700" data-testid="parent-today-error">{T.timetableFailed}</p>
      ) : periods === null ? (
        <Loading />
      ) : periods.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 bg-white p-12 text-center" data-testid="parent-today-empty">
          <p className="text-sm text-gray-600">{T.noTimetableToday}</p>
          <p className="mt-1 text-xs text-gray-500">{T.noTimetableHint}</p>
        </div>
      ) : (
        <ol className="space-y-2">
          {periods.map(p => {
            const isNow = nowMins >= minutes(p.time_from) && nowMins < minutes(p.time_to)
            const isDone = nowMins >= minutes(p.time_to)
            return (
              <li key={p.period_number} data-testid={`parent-period-${p.period_number}`}
                className={`flex items-center justify-between rounded-xl border p-4 ${isNow ? 'border-role bg-role-soft' : isDone ? 'border-gray-100 bg-gray-50' : 'border-gray-200 bg-white'}`}>
                <div>
                  <p className="text-sm font-semibold text-gray-800">{p.is_break ? p.break_label : p.subject_name || T.freePeriod}</p>
                  {p.teacher_name && <p className="text-xs text-gray-500">{p.teacher_name}</p>}
                </div>
                <div className="text-right text-xs">
                  <p className="font-semibold text-gray-600">{p.time_from.slice(0, 5)} – {p.time_to.slice(0, 5)}</p>
                  {isNow && <span className="font-bold text-role">{T.now}</span>}
                  {isDone && <span className="text-gray-500">{T.done}</span>}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
