'use client'

// School portal → Student sessions (#671): how many psychologist sessions the school's students had each month,
// booked by their parents in WLYL. Counts only: the school never sees who, when or why. Mood check-ins and stress
// checks go to parents only.
import { useEffect, useState } from 'react'
import { HeartHandshake } from 'lucide-react'

type Data = { months: { month: string; held: number }[]; upcoming: number; total: number }
const label = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export default function StudentSessions() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetch('/api/school/expert-sessions', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Data> })
      .then(d => { if (!cancelled) setData(d) })
      .catch(() => { if (!cancelled) setError('Could not load student sessions.') })
    return () => { cancelled = true }
  }, [])

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5" data-testid="school-student-sessions">
      <div className="flex items-center gap-2">
        <HeartHandshake className="h-6 w-6 text-indigo-600" aria-hidden="true" />
        <h2 className="text-xl font-bold text-gray-900">Student sessions</h2>
      </div>
      <p className="text-sm text-gray-600">
        Parents can book online sessions with psychologists WLYL has checked. Here you see only how many sessions your
        students had. Names, classes and what was talked about stay with the family and the psychologist.
      </p>
      {error && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{error}</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border bg-white p-4">
              <p className="text-3xl font-bold text-gray-900" data-testid="school-student-sessions-total">{data.total}</p>
              <p className="text-sm text-gray-600">sessions in the last 6 months</p>
            </div>
            <div className="rounded-2xl border bg-white p-4">
              <p className="text-3xl font-bold text-gray-900" data-testid="school-student-sessions-upcoming">{data.upcoming}</p>
              <p className="text-sm text-gray-600">booked ahead</p>
            </div>
          </div>
          <table className="w-full overflow-hidden rounded-2xl border bg-white text-sm" data-testid="school-student-sessions-table">
            <thead className="bg-gray-50 text-left text-gray-700"><tr><th scope="col" className="p-3">Month</th><th scope="col" className="p-3">Sessions held</th></tr></thead>
            <tbody>
              {data.months.map(m => (
                <tr key={m.month} className="border-t" data-testid={`school-student-sessions-${m.month}`}>
                  <th scope="row" className="p-3 text-left font-medium">{label(m.month)}</th><td className="p-3">{m.held}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}
