'use client'

// Experts (#666, #671), parent side: book a one-to-one online session with an expert WLYL has checked, pay on Cashfree,
// see the join link. One component for three kinds: a psychologist (under Wellbeing), a tutor's one-hour doubt session
// (under Tuitions) and a career counsellor (under Careers). Times are picked on a calendar: a date, then a time.
import { useCallback, useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import { Button } from '@/components/ui/button'
import SlotCalendar from './SlotCalendar'

export type ExpertKind = 'psychologist' | 'tutor' | 'career_counsellor'
type Psych = {
  id: number; name: string; title: string; qualification: string | null; languages: string[]; bio: string | null; feePaise: number; minutes: number
  subjects: string[]; experienceYears: number | null
  slots: { id: number; startsAt: string; minutes: number }[]
}
type Booking = {
  id: number; status: string; amountPaise: number; startsAt: string; minutes: number; expert: string; title: string; joinLink: string | null
  payUrl: string | null; paymentId: number | null; refundStatus: string | null; canCancel: boolean; refundIfCancelled: boolean | null
}
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const STATUS: Record<string, string> = {
  pending_payment: 'Waiting for payment', confirmed: 'Booked', completed: 'Done', cancelled: 'Cancelled', refund_due: 'Refund on its way', refunded: 'Refunded',
}

const TEXT: Record<ExpertKind, { title: (first: string) => string; intro: (first: string) => string; none: string; note: string; who: string }> = {
  psychologist: {
    title: first => `Talk to a psychologist about ${first}`,
    intro: first => `Online sessions with psychologists WLYL has checked. Pick a date and a time, then pay here; ${first} joins from their own WLYL page.`,
    none: 'No psychologist has free times right now. Please look again in a few days.',
    note: 'Anything the psychologist should know first (optional, they will see this)', who: 'psychologist',
  },
  tutor: {
    title: () => 'Book a one-hour doubt session',
    intro: first => `One hour, one-to-one, with a tutor WLYL has checked, for ${first} to clear doubts. Pick a date and a time, then pay here.`,
    none: 'No tutor has a free hour right now. Please look again in a few days.',
    note: 'Which subject and topics to cover (optional, the tutor will see this)', who: 'tutor',
  },
  career_counsellor: {
    title: first => `Online career guidance for ${first}`,
    intro: first => `A one-to-one online session with a career counsellor WLYL has checked, about ${first}'s interests, streams and next steps.`,
    none: 'No career counsellor has free times right now. Please look again in a few days.',
    note: 'What you and your child would like to talk about (optional, the counsellor will see this)', who: 'counsellor',
  },
}

export default function ParentExperts({ studentId, studentName, kind = 'psychologist' }: { studentId: number; studentName: string; kind?: ExpertKind }) {
  const first = studentName.split(/\s+/)[0] || studentName
  const text = TEXT[kind]
  const [list, setList] = useState<{ experts: Psych[]; paymentsReady: boolean; policy: Record<string, string> } | null>(null)
  const [bookings, setBookings] = useState<Booking[]>([])
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [pick, setPick] = useState<{ p: Psych; slotId: number } | null>(null)
  const [note, setNote] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() =>
    Promise.all([
      fetch(`/api/parent/experts?kind=${kind}`, { cache: 'no-store' }),
      fetch(`/api/parent/experts/bookings?student_id=${studentId}&kind=${kind}`, { cache: 'no-store' }),
    ]).then(async ([a, b]) => {
      if (!a.ok || !b.ok) throw new Error()
      setList(await a.json())
      const bs = (await b.json() as { bookings: Booking[] }).bookings
      setBookings(bs)
      return bs
    }).catch(() => {
      setError('This couldn’t be loaded. Please try again.')
      return [] as Booking[]
    }), [studentId, kind])

  // Coming back from the payment page: check any booking still waiting.
  useEffect(() => {
    void load().then(async bs => {
      const waiting = bs.filter(b => b.status === 'pending_payment' && b.paymentId)
      if (!waiting.length) return
      const results = await Promise.all(waiting.map(b => fetch(`/api/parent/experts/payments/${b.paymentId}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null)))
      if (results.some(r => r?.state === 'paid')) { setInfo('Payment received. The session is booked.'); void load() }
      if (results.some(r => r?.state === 'refund_due')) { setInfo('That time was taken before your payment arrived. WLYL will refund you in full.'); void load() }
    })
  }, [load])

  async function book() {
    if (!pick) return
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/parent/experts/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, slotId: pick.slotId, note: note.trim() || null, consent }) })
      const json = await res.json().catch(() => ({})) as { payUrl?: string; error?: string }
      if (!res.ok || !json.payUrl) throw new Error(json.error ?? 'Something went wrong')
      window.location.assign(json.payUrl)
    } catch (err) {
      setError((err as Error).message); setBusy(false); void load()
    }
  }

  async function cancel(b: Booking) {
    const msg = b.status === 'pending_payment' ? 'Cancel this booking? Nothing has been paid.'
      : b.refundIfCancelled ? 'Cancel this session? You get a full refund, usually within 5 to 7 working days.'
      : 'Cancel this session? It starts in less than 24 hours, so there is no refund.'
    if (!confirm(msg)) return
    setError('')
    const res = await fetch(`/api/parent/experts/bookings/${b.id}/cancel`, { method: 'POST' })
    const json = await res.json().catch(() => ({})) as { error?: string }
    if (!res.ok) setError(json.error ?? 'Something went wrong')
    void load()
  }

  async function check(b: Booking) {
    const res = await fetch(`/api/parent/experts/payments/${b.paymentId}`, { cache: 'no-store' })
    const json = await res.json().catch(() => ({})) as { state?: string; error?: string }
    setInfo(json.state === 'paid' || json.state === 'already_paid' ? 'Payment received. The session is booked.'
      : json.state === 'not_paid' ? 'We haven’t received the payment yet. If money left your account, it can take a few minutes.'
      : json.state === 'expired' ? 'The payment time ran out. Pick a time again.' : json.error ?? '')
    void load()
  }

  if (!list && !error) return <Loading />
  const upcoming = bookings.filter(b => ['pending_payment', 'confirmed'].includes(b.status))
  const past = bookings.filter(b => !['pending_payment', 'confirmed'].includes(b.status))
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5" data-testid={kind === 'psychologist' ? 'parent-experts' : `parent-experts-${kind}`}>
      <div>
        <h2 className="text-xl font-bold text-gray-900">{text.title(first)}</h2>
        <p className="text-sm text-gray-600">{text.intro(first)}</p>
      </div>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="parent-experts-error">{error}</p>}
      {info && <p className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" data-testid="parent-experts-info">{info}</p>}
      {kind === 'psychologist' && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
        If {first} is in danger right now, don’t wait for a session: call 112, or Tele-MANAS on 14416 (free, any time).
      </p>}

      {upcoming.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-4" data-testid="parent-experts-upcoming">
          <h3 className="font-semibold text-gray-900">{first}’s sessions</h3>
          <ul className="mt-2 divide-y divide-gray-100 text-sm">
            {upcoming.map(b => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3" data-testid={`parent-experts-booking-${b.id}`}>
                <span>{fmt(b.startsAt)} with {b.expert} · <strong>{STATUS[b.status]}</strong></span>
                <span className="flex flex-wrap gap-2">
                  {b.joinLink && <a className="rounded-md bg-blue-600 px-3 py-1.5 text-white" href={b.joinLink} target="_blank" rel="noopener noreferrer" data-testid={`parent-experts-join-${b.id}`}>Join</a>}
                  {b.payUrl && <a className="rounded-md bg-blue-600 px-3 py-1.5 text-white" href={b.payUrl} data-testid={`parent-experts-pay-${b.id}`}>Pay {rupees(b.amountPaise)}</a>}
                  {b.status === 'pending_payment' && <Button size="sm" variant="outline" onClick={() => check(b)} data-testid={`parent-experts-check-${b.id}`}>I’ve paid</Button>}
                  {b.canCancel && <Button size="sm" variant="ghost" onClick={() => cancel(b)} data-testid={`parent-experts-cancel-${b.id}`}>Cancel</Button>}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-gray-500">The join link shows here and on {first}’s page 15 minutes before the session.</p>
        </section>
      )}

      {list && !list.paymentsReady && <p className="text-sm text-amber-800" data-testid="parent-experts-payments-off">Online payments are not set up yet, so booking is closed for now.</p>}
      {list?.experts.length === 0 && <p className="text-sm text-gray-600" data-testid="parent-experts-none">{text.none}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {list?.experts.map(p => (
          <section key={p.id} className="rounded-xl border border-gray-200 bg-white p-4" data-testid={`parent-experts-psych-${p.id}`}>
            <h3 className="font-semibold text-gray-900">{p.name}</h3>
            <p className="text-sm text-gray-600">{p.title}{p.qualification ? ` · ${p.qualification}` : ''}{p.experienceYears ? ` · ${p.experienceYears} years’ experience` : ''}</p>
            {kind === 'tutor' && p.subjects.length > 0 && <p className="text-sm text-gray-600">Teaches {p.subjects.join(', ')}</p>}
            {p.languages.length > 0 && <p className="text-sm text-gray-600">Speaks {p.languages.join(', ')}</p>}
            <p className="mt-1 text-xs text-emerald-700">ID, degree, experience and police verification checked by WLYL</p>
            {p.bio && <p className="mt-2 text-sm text-gray-700">{p.bio}</p>}
            <p className="mt-2 text-sm font-medium text-gray-900">{rupees(p.feePaise)} for {p.minutes} minutes</p>
            {p.slots.length === 0
              ? <p className="mt-2 text-xs text-gray-500">No free times this month.</p>
              : <SlotCalendar idPrefix={`parent-experts-${p.id}`} slots={p.slots} disabled={!list.paymentsReady}
                  selected={pick?.p.id === p.id ? pick.slotId : null}
                  onPick={slotId => { setPick({ p, slotId }); setConsent(false) }} />}
          </section>
        ))}
      </div>

      {pick && list && (
        <section className="rounded-xl border border-blue-200 bg-white p-4" data-testid="parent-experts-confirm">
          <h3 className="font-semibold text-gray-900">Book {fmt(pick.p.slots.find(s => s.id === pick.slotId)?.startsAt ?? '')} with {pick.p.name}</h3>
          <label className="mt-2 block text-sm text-gray-700">{text.note}
            <textarea className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm" rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} data-testid="parent-experts-note" />
          </label>
          <div className="mt-3 space-y-1 rounded-md bg-gray-50 p-3 text-xs text-gray-600">
            <p>{list.policy.marketplace}</p>
            <p>{list.policy.refunds} {list.policy.refundTime}</p>
            <p>{list.policy.sessions}</p>
          </div>
          <label className="mt-3 flex items-start gap-2 text-sm text-gray-800">
            <input type="checkbox" className="mt-1" checked={consent} onChange={e => setConsent(e.target.checked)} data-testid="parent-experts-consent" />
            <span>I am {first}’s parent or guardian. I agree to this online session for {first} and to the terms above.</span>
          </label>
          <div className="mt-3 flex gap-2">
            <Button disabled={!consent || busy} onClick={book} data-testid="parent-experts-book">Pay {rupees(pick.p.feePaise)} and book</Button>
            <Button variant="ghost" onClick={() => setPick(null)} data-testid="parent-experts-back">Back</Button>
          </div>
          <p className="mt-2 text-xs text-gray-500">The time is held for 20 minutes while you pay on Cashfree’s secure page.</p>
        </section>
      )}

      {past.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-4" data-testid="parent-experts-past">
          <h3 className="font-semibold text-gray-900">Earlier</h3>
          <ul className="mt-2 text-sm text-gray-700">
            {past.map(b => <li key={b.id} className="py-1">{fmt(b.startsAt)} with {b.expert} · {STATUS[b.status]}</li>)}
          </ul>
        </section>
      )}
    </div>
  )
}
