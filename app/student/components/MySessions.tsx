'use client'

// Experts (#666), student side: the sessions and tuition classes a parent booked and paid for, with join links.
import { useEffect, useState } from 'react'

type Data = {
  sessions: { id: number; startsAt: string; minutes: number; expert: string; title: string; joinLink: string | null }[]
  classes: { id: number; title: string; subject: string; days: string[]; startTime: string; minutes: number; tutor: string; joinLink: string | null; paidThroughLabel: string }[]
}
const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const DAY: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
const time12 = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }

export default function MySessions() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const load = () => fetch('/api/student/experts', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(r)).then(setData).catch(() => setError(true))
    load()
    const t = setInterval(load, 60_000) // the session join link appears 15 minutes before
    return () => clearInterval(t)
  }, [])
  if (error) return <p className="p-4 text-sm text-gray-600">This couldn’t be loaded. Please try again.</p>
  if (!data) return <p className="p-4 text-sm text-gray-500">Loading…</p>
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5" data-testid="student-my-sessions">
      <h2 className="text-xl font-bold text-gray-900">My classes and sessions</h2>
      {data.sessions.length === 0 && data.classes.length === 0 && <p className="text-sm text-gray-600" data-testid="student-my-sessions-empty">Nothing booked yet. Your parent can book from their WLYL app.</p>}
      {data.sessions.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <h3 className="font-semibold text-gray-900">Talks with a psychologist</h3>
          <ul className="mt-2 divide-y divide-gray-100 text-sm">
            {data.sessions.map(s => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3" data-testid={`student-session-${s.id}`}>
                <span>{fmt(s.startsAt)} with {s.expert}</span>
                {s.joinLink
                  ? <a className="rounded-md bg-blue-600 px-3 py-1.5 text-white" href={s.joinLink} target="_blank" rel="noopener noreferrer" data-testid={`student-session-join-${s.id}`}>Join now</a>
                  : <span className="text-xs text-gray-500">The Join button shows 15 minutes before</span>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-gray-500">What you say stays between you and the psychologist, unless you could be in danger. Sessions are never recorded.</p>
        </section>
      )}
      {data.classes.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <h3 className="font-semibold text-gray-900">Tuition classes</h3>
          <ul className="mt-2 divide-y divide-gray-100 text-sm">
            {data.classes.map(c => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3" data-testid={`student-class-${c.id}`}>
                <span><strong>{c.title}</strong> · {c.tutor}<br /><span className="text-gray-600">{c.days.map(d => DAY[d] ?? d).join(', ')} at {time12(c.startTime)} · {c.minutes} min</span></span>
                {c.joinLink && <a className="rounded-md bg-blue-600 px-3 py-1.5 text-white" href={c.joinLink} target="_blank" rel="noopener noreferrer" data-testid={`student-class-join-${c.id}`}>Open class</a>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
