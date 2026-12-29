'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

// Expert portal (#666, #671): a checked psychologist, tutor or career counsellor signs in, accepts the WLYL expert rules,
// and manages their one-to-one session times and bookings. Tutors' times are one-hour doubt sessions, and tutors also
// run tuition classes: group batches or one-to-one daily plans. Experts never see a child's surname, school or contact
// details: only the first name, class and the parent's note.

type Me = {
  id: number; kind: 'psychologist' | 'tutor' | 'career_counsellor'; name: string; email: string; bio: string | null; languages: string[]; title: string
  rulesAccepted: boolean; sessionFeePaise: number | null; sessionMinutes: number; defaultMeetingLink: string | null; commissionPct: number
  status: string; blockers: string[]; policy: Record<string, string>
}
type Slot = { id: number; startsAt: string; minutes: number; booked: string | null }
type Booking = { id: number; status: string; startsAt: string; minutes: number; child: string; grade: string | null; note: string | null; meetingLink: string | null; amountPaise: number }
type Batch = {
  id: number; title: string; subject: string; grades: string[]; days: string[]; startTime: string; minutes: number; monthlyFeePaise: number
  seats: number; joinLink: string | null; description: string | null; status: 'open' | 'closed'; planType: 'group' | 'personal'
  students: { child: string; grade: string | null; paidThrough: string | null; current: boolean; stopping: boolean }[]
}
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm'
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']] as const

async function api(url: string, method = 'GET', body?: unknown) {
  const res = await fetch(url, { method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) throw Object.assign(new Error(typeof json.error === 'string' ? json.error : 'Something went wrong'), { status: res.status })
  return json
}

export default function ExpertPortal() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const load = useCallback(() => {
    api('/api/expert/me').then(j => setMe(j as unknown as Me)).catch(() => setMe(null))
  }, [])
  useEffect(() => { load() }, [load])
  if (me === undefined) return <main className="p-8 text-sm text-gray-500">Loading…</main>
  if (me === null) return <Login onDone={load} />
  return <Dashboard me={me} reload={load} />
}

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <form className="w-full max-w-sm space-y-4 rounded-xl border border-gray-200 bg-white p-6" data-testid="expert-login-form"
        onSubmit={async e => { e.preventDefault(); setError(''); try { await api('/api/expert/auth/login', 'POST', { email, password }); onDone() } catch (err) { setError((err as Error).message) } }}>
        <h1 className="text-lg font-bold text-gray-900">WLYL expert sign-in</h1>
        <p className="text-sm text-gray-500">For psychologists, tutors and career counsellors that WLYL has checked.</p>
        <input className={input} type="email" autoComplete="username" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} data-testid="expert-login-email" />
        <input className={input} type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} data-testid="expert-login-password" />
        {error && <p role="alert" className="text-sm text-red-700" data-testid="expert-login-error">{error}</p>}
        <Button type="submit" className="w-full" data-testid="expert-login-submit">Sign in</Button>
      </form>
    </main>
  )
}

function Dashboard({ me, reload }: { me: Me; reload: () => void }) {
  const [error, setError] = useState('')
  const [profile, setProfile] = useState({ bio: me.bio ?? '', languages: me.languages.join(', '), link: me.defaultMeetingLink ?? '' })
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); reload() } catch (err) { setError((err as Error).message) } }
  return (
    <main className="min-h-screen bg-gray-50">
      <header className="flex items-center justify-between border-b border-gray-200 bg-white px-6 py-4">
        <div>
          <h1 className="text-lg font-bold text-gray-900">{me.name}</h1>
          <p className="text-sm text-gray-500">{me.title} · WLYL keeps {me.commissionPct}% of each payment</p>
        </div>
        <Button variant="outline" size="sm" data-testid="expert-logout" onClick={async () => { await api('/api/expert/auth/logout', 'POST'); location.reload() }}>Sign out</Button>
      </header>
      <div className="mx-auto max-w-4xl space-y-6 px-6 py-6">
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="expert-error">{error}</p>}
        {me.blockers.length > 0 && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="expert-blockers">
            Families can’t book you yet: {me.blockers.join(', ')}.
          </p>
        )}
        {!me.rulesAccepted && (
          <section className="rounded-lg border border-gray-200 bg-white p-4" data-testid="expert-rules">
            <h2 className="font-semibold text-gray-900">WLYL expert rules</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-gray-700">
              <li>I will only call myself a clinical psychologist if I am on the RCI register.</li>
              <li>I will not tutor, for money, any student of a school where I teach.</li>
              <li>I will keep what children and parents tell me private, and tell the parent and WLYL at once if a child is at risk of harm.</li>
              <li>I will only meet families through the link in WLYL and will not take payments outside WLYL.</li>
              <li>{me.policy.sessions}</li>
            </ul>
            <Button className="mt-3" data-testid="expert-accept-rules" onClick={() => run(() => api('/api/expert/me', 'PATCH', { acceptRules: true }))}>I accept these rules</Button>
          </section>
        )}
        <section className="rounded-lg border border-gray-200 bg-white p-4" data-testid="expert-profile">
          <h2 className="mb-3 font-semibold text-gray-900">Your profile</h2>
          <div className="grid gap-3">
            <textarea className={input} rows={3} placeholder="A few lines families will read about you" value={profile.bio} onChange={e => setProfile({ ...profile, bio: e.target.value })} data-testid="expert-bio" />
            <input className={input} placeholder="Languages, comma separated (e.g. English, Telugu)" value={profile.languages} onChange={e => setProfile({ ...profile, languages: e.target.value })} data-testid="expert-languages" />
            <input className={input} placeholder="Your usual meeting link (https://…)" value={profile.link} onChange={e => setProfile({ ...profile, link: e.target.value })} data-testid="expert-default-link" />
          </div>
          <Button size="sm" className="mt-3" data-testid="expert-save-profile" onClick={() => run(() => api('/api/expert/me', 'PATCH', {
            bio: profile.bio.trim() || null, languages: profile.languages.split(',').map(s => s.trim()).filter(Boolean), defaultMeetingLink: profile.link.trim() || null,
          }))}>Save profile</Button>
        </section>
        <Sessions me={me} setError={setError} />
        {me.kind === 'tutor' && <Batches setError={setError} />}
      </div>
    </main>
  )
}

function Sessions({ me, setError }: { me: Me; setError: (e: string) => void }) {
  const [slots, setSlots] = useState<Slot[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [when, setWhen] = useState('')
  const doubt = me.kind === 'tutor'
  const [minutes, setMinutes] = useState(String(doubt ? 60 : me.sessionMinutes))
  const [links, setLinks] = useState<Record<number, string>>({})
  const [now, setNow] = useState(0)
  const load = useCallback(() => {
    Promise.all([api('/api/expert/slots'), api('/api/expert/bookings')])
      .then(([a, b]) => { setSlots(a.slots as Slot[]); setBookings(b.bookings as Booking[]); setNow(Date.now()) })
      .catch(err => setError((err as Error).message))
  }, [setError])
  useEffect(() => { load() }, [load])
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); load() } catch (err) { setError((err as Error).message) } }
  return (
    <>
      <section className="rounded-lg border border-gray-200 bg-white p-4" data-testid="expert-slots">
        <h2 className="font-semibold text-gray-900">{doubt ? 'One-hour doubt sessions' : 'Your free times'}</h2>
        <p className="text-sm text-gray-500">
          {doubt ? 'A parent books one hour for their child to clear doubts in any subject you teach. ' : ''}
          Fee {me.sessionFeePaise ? rupees(me.sessionFeePaise) : 'not set by WLYL yet'}. Families can book up to 2 hours before.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input type="datetime-local" className="rounded-md border border-gray-300 px-3 py-2 text-sm" value={when} onChange={e => setWhen(e.target.value)} data-testid="expert-slot-when" aria-label="Start time" />
          {!doubt && <select className="rounded-md border border-gray-300 px-3 py-2 text-sm" value={minutes} onChange={e => setMinutes(e.target.value)} data-testid="expert-slot-minutes" aria-label="Length">
            <option value="30">30 min</option><option value="45">45 min</option><option value="60">60 min</option>
          </select>}
          <Button size="sm" disabled={!when} data-testid="expert-slot-add" onClick={() => run(async () => {
            await api('/api/expert/slots', 'POST', { startsAt: [new Date(`${when}:00+05:30`).toISOString()], minutes: Number(minutes) }); setWhen('')
          })}>Add time</Button>
        </div>
        <ul className="mt-3 divide-y divide-gray-100 text-sm">
          {slots.filter(s => new Date(s.startsAt).getTime() > now).map(s => (
            <li key={s.id} className="flex items-center justify-between py-2" data-testid={`expert-slot-${s.id}`}>
              <span>{fmt(s.startsAt)} · {s.minutes} min {s.booked === 'confirmed' ? '· booked' : s.booked === 'pending_payment' ? '· waiting for payment' : ''}</span>
              {!s.booked && <Button size="sm" variant="ghost" data-testid={`expert-slot-remove-${s.id}`} onClick={() => run(() => api(`/api/expert/slots/${s.id}`, 'DELETE'))}>Remove</Button>}
            </li>
          ))}
          {slots.length === 0 && <li className="py-2 text-gray-500">No times yet.</li>}
        </ul>
      </section>
      <section className="rounded-lg border border-gray-200 bg-white p-4" data-testid="expert-bookings">
        <h2 className="font-semibold text-gray-900">Booked sessions</h2>
        <ul className="mt-2 divide-y divide-gray-100 text-sm">
          {bookings.map(b => {
            const started = new Date(b.startsAt).getTime() <= now
            return (
              <li key={b.id} className="space-y-2 py-3" data-testid={`expert-booking-${b.id}`}>
                <p className="font-medium text-gray-900">{fmt(b.startsAt)} · {b.child}{b.grade ? `, class ${b.grade}` : ''} <span className="font-normal text-gray-500">· {b.status.replace('_', ' ')}</span></p>
                {b.note && <p className="text-gray-600">Parent’s note: {b.note}</p>}
                {b.status === 'confirmed' && (
                  <div className="flex flex-wrap gap-2">
                    <input className="min-w-64 flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm" placeholder="Meeting link (https://…)" value={links[b.id] ?? b.meetingLink ?? ''}
                      onChange={e => setLinks({ ...links, [b.id]: e.target.value })} data-testid={`expert-booking-link-${b.id}`} />
                    <Button size="sm" variant="outline" data-testid={`expert-booking-save-link-${b.id}`} onClick={() => run(() => api(`/api/expert/bookings/${b.id}`, 'PATCH', { action: 'link', meetingLink: links[b.id] ?? b.meetingLink ?? '' }))}>Save link</Button>
                    {started
                      ? <Button size="sm" data-testid={`expert-booking-done-${b.id}`} onClick={() => run(() => api(`/api/expert/bookings/${b.id}`, 'PATCH', { action: 'complete' }))}>Mark done</Button>
                      : <Button size="sm" variant="ghost" data-testid={`expert-booking-cancel-${b.id}`} onClick={() => { if (confirm('Cancel this session? The family gets a full refund.')) run(() => api(`/api/expert/bookings/${b.id}`, 'PATCH', { action: 'cancel' })) }}>Cancel</Button>}
                  </div>
                )}
              </li>
            )
          })}
          {bookings.length === 0 && <li className="py-2 text-gray-500">No bookings yet.</li>}
        </ul>
      </section>
    </>
  )
}

function Batches({ setError }: { setError: (e: string) => void }) {
  const [batches, setBatches] = useState<Batch[]>([])
  const [d, setD] = useState({ planType: 'group' as 'group' | 'personal', title: '', subject: '', grades: '', days: [] as string[], startTime: '17:00', minutes: '60', fee: '', seats: '10', joinLink: '', description: '' })
  const personal = d.planType === 'personal'
  const load = useCallback(() => { api('/api/expert/batches').then(j => setBatches(j.batches as Batch[])).catch(err => setError((err as Error).message)) }, [setError])
  useEffect(() => { load() }, [load])
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); load() } catch (err) { setError((err as Error).message) } }
  return (
    <>
      <section className="rounded-lg border border-gray-200 bg-white p-4" data-testid="expert-batch-add">
        <h2 className="mb-3 font-semibold text-gray-900">Add a tuition class</h2>
        <div className="mb-3 flex gap-2" role="group" aria-label="Kind of class">
          <button type="button" aria-pressed={!personal} data-testid="expert-batch-type-group"
            className={`rounded-md border px-3 py-1.5 text-sm ${!personal ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300'}`}
            onClick={() => setD({ ...d, planType: 'group', seats: '10' })}>Group batch</button>
          <button type="button" aria-pressed={personal} data-testid="expert-batch-type-personal"
            className={`rounded-md border px-3 py-1.5 text-sm ${personal ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300'}`}
            onClick={() => setD({ ...d, planType: 'personal', seats: '1', minutes: ['30', '45', '60'].includes(d.minutes) ? d.minutes : '60', days: d.days.length ? d.days : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] })}>One-to-one daily plan</button>
        </div>
        {personal && <p className="mb-3 text-sm text-gray-600">One student, the same time every chosen day, for a monthly fee. Add one plan for each time you can give.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={input} placeholder="Title, e.g. Class 9 Maths – Algebra" value={d.title} onChange={e => setD({ ...d, title: e.target.value })} data-testid="expert-batch-title" />
          <input className={input} placeholder="Subject" value={d.subject} onChange={e => setD({ ...d, subject: e.target.value })} data-testid="expert-batch-subject" />
          <input className={input} placeholder="Classes, comma separated (e.g. 9, 10)" value={d.grades} onChange={e => setD({ ...d, grades: e.target.value })} data-testid="expert-batch-grades" />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
            {DAYS.map(([k, l]) => (
              <button key={k} type="button" data-testid={`expert-batch-day-${k}`} aria-pressed={d.days.includes(k)}
                className={`rounded-md border px-2 py-1 text-xs ${d.days.includes(k) ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300'}`}
                onClick={() => setD({ ...d, days: d.days.includes(k) ? d.days.filter(x => x !== k) : [...d.days, k] })}>{l}</button>
            ))}
          </div>
          <input className={input} type="time" value={d.startTime} onChange={e => setD({ ...d, startTime: e.target.value })} data-testid="expert-batch-time" aria-label="Start time" />
          {personal
            ? <select className={input} value={d.minutes} onChange={e => setD({ ...d, minutes: e.target.value })} data-testid="expert-batch-minutes" aria-label="Minutes a day">
                <option value="30">30 minutes a day</option><option value="45">45 minutes a day</option><option value="60">1 hour a day</option>
              </select>
            : <input className={input} inputMode="numeric" placeholder="Minutes per class" value={d.minutes} onChange={e => setD({ ...d, minutes: e.target.value })} data-testid="expert-batch-minutes" />}
          <input className={input} inputMode="numeric" placeholder="Monthly fee (₹)" value={d.fee} onChange={e => setD({ ...d, fee: e.target.value })} data-testid="expert-batch-fee" />
          {!personal && <input className={input} inputMode="numeric" placeholder="Seats (up to 25)" value={d.seats} onChange={e => setD({ ...d, seats: e.target.value })} data-testid="expert-batch-seats" />}
          <input className={`${input} sm:col-span-2`} placeholder="Class link (https://…)" value={d.joinLink} onChange={e => setD({ ...d, joinLink: e.target.value })} data-testid="expert-batch-link" />
          <textarea className={`${input} sm:col-span-2`} rows={2} placeholder="What the class covers" value={d.description} onChange={e => setD({ ...d, description: e.target.value })} data-testid="expert-batch-description" />
        </div>
        <Button className="mt-3" data-testid="expert-batch-submit" onClick={() => run(async () => {
          await api('/api/expert/batches', 'POST', {
            title: d.title, subject: d.subject, grades: d.grades.split(',').map(s => s.trim()).filter(Boolean), days: d.days, startTime: d.startTime,
            minutes: Number(d.minutes), monthlyFeeRupees: Number(d.fee), seats: personal ? 1 : Number(d.seats), joinLink: d.joinLink.trim() || null,
            description: d.description.trim() || null, planType: d.planType,
          })
          setD({ ...d, title: '', description: '' })
        })}>{personal ? 'Add plan' : 'Add batch'}</Button>
      </section>
      {batches.map(b => (
        <section key={b.id} className="rounded-lg border border-gray-200 bg-white p-4" data-testid={`expert-batch-${b.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-gray-900">{b.title} {b.planType === 'personal' && <span className="text-sm font-normal text-gray-500">· one-to-one</span>} {b.status === 'closed' && <span className="text-sm font-normal text-gray-500">· closed</span>}</h3>
              <p className="text-sm text-gray-500">Class {b.grades.join(', ')} · {b.days.join(', ')} at {b.startTime} · {b.minutes} min · {rupees(b.monthlyFeePaise)} a month · {b.students.length}/{b.seats} students</p>
            </div>
            {b.status === 'open' && <Button size="sm" variant="ghost" data-testid={`expert-batch-close-${b.id}`}
              onClick={() => { if (confirm('Close this batch? Families who paid for this month get a refund for it.')) run(() => api(`/api/expert/batches/${b.id}`, 'PATCH', { close: true })) }}>Close batch</Button>}
          </div>
          <ul className="mt-2 text-sm text-gray-700">
            {b.students.map((s, i) => <li key={i}>{s.child}{s.grade ? `, class ${s.grade}` : ''} · {s.current ? `paid through ${s.paidThrough}` : 'not paid for this month'}{s.stopping ? ' · stopping' : ''}</li>)}
            {b.students.length === 0 && <li className="text-gray-500">No students yet.</li>}
          </ul>
        </section>
      ))}
    </>
  )
}
