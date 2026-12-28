'use client'

// School portal → Career guidance (#661): for Class 8 to 10, how many students did the interests activity and how
// many enjoy each area, so the school can plan career talks and visits. Counts only, never names.
import { useEffect, useState } from 'react'
import { Compass } from 'lucide-react'
import { INTEREST_AREAS, INTEREST_LABEL, type InterestArea } from '@/lib/careers/content'

type GradeSummary = { grade: string; students: number; done: number; areas: Record<InterestArea, number> }

export default function CareerInterests() {
  const [classes, setClasses] = useState<GradeSummary[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetch('/api/school/careers', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<{ classes: GradeSummary[] }> })
      .then(d => { if (!cancelled) setClasses(d.classes) })
      .catch(() => { if (!cancelled) setError('Could not load career guidance.') })
    return () => { cancelled = true }
  }, [])

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5" data-testid="school-careers">
      <div className="flex items-center gap-2">
        <Compass className="h-6 w-6 text-indigo-600" aria-hidden="true" />
        <h2 className="text-xl font-bold text-gray-900">Career guidance</h2>
      </div>
      <p className="text-sm text-gray-600">
        Students in Class 8, 9 and 10 do a short interests activity in their portal under My future, read career cards,
        and in Class 9 and 10 see stream options based on their released marks. Use these counts to plan career talks and visits.
      </p>
      {error && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{error}</p>}
      {classes && classes.length === 0 && <p className="text-sm text-gray-600">No students in Class 8, 9 or 10 yet.</p>}
      {classes && classes.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border bg-white">
          <table className="w-full text-sm" data-testid="school-careers-table">
            <thead className="bg-gray-50 text-left text-gray-700">
              <tr>
                <th scope="col" className="p-3">Class</th>
                <th scope="col" className="p-3">Did the activity</th>
                {INTEREST_AREAS.map(a => <th key={a} scope="col" className="p-3">{INTEREST_LABEL[a]}</th>)}
              </tr>
            </thead>
            <tbody>
              {classes.map(c => (
                <tr key={c.grade} className="border-t" data-testid={`school-careers-class-${c.grade}`}>
                  <th scope="row" className="p-3 text-left font-semibold">Class {c.grade}</th>
                  <td className="p-3">{c.done} of {c.students}</td>
                  {INTEREST_AREAS.map(a => <td key={a} className="p-3">{c.areas[a]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-gray-500">A student can count under up to three areas. All sections of a class are counted together.</p>
    </div>
  )
}
