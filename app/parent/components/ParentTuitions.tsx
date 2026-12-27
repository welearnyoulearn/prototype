'use client'

// Experts (#666, #671), parent side: three ways to get a tutor, all with tutors WLYL has checked.
//  - A one-hour doubt session: one-to-one, booked on a calendar and paid once.
//  - A daily one-to-one plan: the same time each chosen day, 30, 45 or 60 minutes, a monthly fee.
//  - A group class: up to 25 children, a monthly fee.
// Monthly classes are paid month by month on Cashfree. There is no autopay: stopping just means not paying the next month.
import { useCallback, useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import { Button } from '@/components/ui/button'
import ParentExperts from './ParentExperts'

type Batch = {
  id: number; title: string; subject: string; grades: string[]; days: string[]; startTime: string; minutes: number; monthlyFeePaise: number
  seatsLeft: number; description: string | null; tutor: string; qualification: string | null
  planType: 'group' | 'personal'; experienceYears: number | null
  enrolment: null | { id: number; status: string; paidThrough: string | null; paidThroughLabel: string | null; active: boolean; canPay: boolean; nextMonth: string; pendingPaymentId: number | null; payUrl: string | null }
}
type Data = { grade: string; batches: Batch[]; paymentsReady: boolean; policy: Record<string, string> }
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const DAY: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
const time12 = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }

type View = 'doubt' | 'personal' | 'group'
const VIEWS: { key: View; label: string }[] = [
  { key: 'doubt', label: 'One-hour doubt session' }, { key: 'personal', label: 'Daily one-to-one' }, { key: 'group', label: 'Group classes' },
]

export default function ParentTuitions({ studentId, studentName }: { studentId: number; studentName: string }) {
  const [view, setView] = useState<View>('doubt')
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Kind of tuition">
        {VIEWS.map(v => (
          <button key={v.key} type="button" role="tab" aria-selected={view === v.key} onClick={() => setView(v.key)} data-testid={`parent-tuitions-view-${v.key}`}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium ${view === v.key ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-700'}`}>
            {v.label}
          </button>
        ))}
      </div>
      {view === 'doubt'
        ? <ParentExperts studentId={studentId} studentName={studentName} kind="tutor" />
        : <MonthlyClasses key={view} studentId={studentId} studentName={studentName} plan={view} />}
    </div>
  )
}

function MonthlyClasses({ studentId, studentName, plan }: { studentId: number; studentName: string; plan: 'personal' | 'group' }) {
  const first = studentName.split(/\s+/)[0] || studentName
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [consentFor, setConsentFor] = useState<number | null>(null)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() =>
    fetch(`/api/parent/tuitions?student_id=${studentId}`, { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error()
        const d = await res.json() as Data
        setData(d)
        return d
      })
      .catch(() => { setError('This couldn’t be loaded. Please try again.'); return null }), [studentId])

  const check = useCallback(async (paymentId: number, quiet = false) => {
    const r = await fetch(`/api/parent/experts/payments/${paymentId}`, { cache: 'no-store' }).then(x => x.json()).catch(() => null) as { state?: string } | null
    if (r?.state === 'paid' || r?.state === 'already_paid') setInfo('Payment received. The class link is on your child’s WLYL page.')
    else if (r?.state === 'refund_due') setInfo('The class filled up before your payment arrived. WLYL will refund you in full.')
    else if (!quiet) setInfo('We haven’t received the payment yet. If money left your account, it can take a few minutes.')
    void load()
  }, [load])

  useEffect(() => {
    void load().then(d => d?.batches.forEach(b => { if (b.enrolment?.pendingPaymentId) void check(b.enrolment.pendingPaymentId, true) }))
  }, [load, check])

  async function pay(batchId: number) {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/parent/tuitions/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ studentId, batchId, consent: true }) })
      const json = await res.json().catch(() => ({})) as { payUrl?: string; error?: string }
      if (!res.ok || !json.payUrl) throw new Error(json.error ?? 'Something went wrong')
      window.location.assign(json.payUrl)
    } catch (err) { setError((err as Error).message); setBusy(false); void load() }
  }

  async function stop(b: Batch) {
    if (!b.enrolment) return
    if (!confirm(b.enrolment.status === 'pending_payment' ? 'Cancel joining this class?' : `Stop ${b.title}? ${first} keeps the class until the end of ${b.enrolment.paidThroughLabel}. Nothing more is charged.`)) return
    const res = await fetch(`/api/parent/tuitions/${b.enrolment.id}/stop`, { method: 'POST' })
    if (!res.ok) setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Something went wrong')
    void load()
  }

  if (!data && !error) return <Loading />
  const batches = data?.batches.filter(b => b.planType === plan) ?? []
  return (
    <div className="space-y-5" data-testid={plan === 'group' ? 'parent-tuitions' : 'parent-tuitions-personal'}>
      <div>
        <h2 className="text-xl font-bold text-gray-900">{plan === 'personal' ? `Daily one-to-one classes for ${first}` : `Group classes for ${first}`}</h2>
        <p className="text-sm text-gray-600">
          {plan === 'personal'
            ? `Just ${first} and the tutor, at the same time on each chosen day: 30 minutes, 45 minutes or 1 hour a day.`
            : `Small online classes${data ? ` for class ${data.grade}` : ''}.`} Tutors are checked by WLYL. Pay one month at a time; there is no autopay.
        </p>
      </div>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="parent-tuitions-error">{error}</p>}
      {info && <p className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" data-testid="parent-tuitions-info">{info}</p>}
      {data && !data.paymentsReady && <p className="text-sm text-amber-800" data-testid="parent-tuitions-payments-off">Online payments are not set up yet, so joining is closed for now.</p>}
      {data && batches.length === 0 && <p className="text-sm text-gray-600" data-testid="parent-tuitions-none">
        {plan === 'personal' ? `No one-to-one plans for class ${data.grade} yet.` : `No group classes for class ${data.grade} yet.`} Please look again soon.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {data && batches.map(b => {
          const en = b.enrolment
          return (
            <section key={b.id} className="rounded-xl border border-gray-200 bg-white p-4" data-testid={`parent-tuitions-batch-${b.id}`}>
              <h3 className="font-semibold text-gray-900">{b.title}</h3>
              <p className="text-sm text-gray-600">{b.subject} · {b.tutor}{b.qualification ? ` (${b.qualification})` : ''}{b.experienceYears ? ` · ${b.experienceYears} years’ experience` : ''}</p>
              <p className="text-sm text-gray-600">{b.days.length === 7 ? 'Every day' : b.days.map(d => DAY[d] ?? d).join(', ')} at {time12(b.startTime)} · {b.minutes === 60 ? '1 hour' : `${b.minutes} min`}{b.planType === 'personal' ? ' a day, one-to-one' : ''}</p>
              {b.description && <p className="mt-2 text-sm text-gray-700">{b.description}</p>}
              <p className="mt-2 text-sm font-medium text-gray-900">{rupees(b.monthlyFeePaise)} a month · {b.planType === 'personal' ? (b.seatsLeft ? 'Available' : 'Taken') : `${b.seatsLeft} seat${b.seatsLeft === 1 ? '' : 's'} left`}</p>
              {en ? (
                <div className="mt-3 space-y-2 text-sm">
                  <p data-testid={`parent-tuitions-status-${b.id}`}>
                    {en.status === 'pending_payment' ? 'Waiting for payment.'
                      : en.status === 'refund_due' ? 'Refund on its way.'
                      : en.active ? `Paid through ${en.paidThroughLabel}.${en.status === 'stopped' ? ' Stopping after that.' : ''}`
                      : 'Not paid for this month.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {en.payUrl && <a className="rounded-md bg-blue-600 px-3 py-1.5 text-white" href={en.payUrl} data-testid={`parent-tuitions-pay-link-${b.id}`}>Pay {rupees(b.monthlyFeePaise)}</a>}
                    {en.pendingPaymentId && <Button size="sm" variant="outline" onClick={() => check(en.pendingPaymentId!)} data-testid={`parent-tuitions-check-${b.id}`}>I’ve paid</Button>}
                    {en.canPay && data.paymentsReady && <Button size="sm" disabled={busy} onClick={() => pay(b.id)} data-testid={`parent-tuitions-next-${b.id}`}>Pay for next month</Button>}
                    {['pending_payment', 'active'].includes(en.status) && <Button size="sm" variant="ghost" onClick={() => stop(b)} data-testid={`parent-tuitions-stop-${b.id}`}>{en.status === 'pending_payment' ? 'Cancel' : 'Stop'}</Button>}
                  </div>
                </div>
              ) : consentFor === b.id ? (
                <div className="mt-3 space-y-2" data-testid={`parent-tuitions-consent-box-${b.id}`}>
                  <div className="space-y-1 rounded-md bg-gray-50 p-3 text-xs text-gray-600">
                    <p>{data.policy.marketplace}</p>
                    <p>You pay for this month now. From the 25th you can pay for the next month. If the tutor closes the class, WLYL refunds the rest of the month. {data.policy.refundTime}</p>
                  </div>
                  <label className="flex items-start gap-2 text-sm text-gray-800">
                    <input type="checkbox" className="mt-1" checked={consent} onChange={e => setConsent(e.target.checked)} data-testid={`parent-tuitions-consent-${b.id}`} />
                    <span>I am {first}’s parent or guardian. I agree to this online class for {first} and to the terms above.</span>
                  </label>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={!consent || busy} onClick={() => pay(b.id)} data-testid={`parent-tuitions-join-${b.id}`}>Pay {rupees(b.monthlyFeePaise)} and join</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConsentFor(null)}>Back</Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" className="mt-3" disabled={!data.paymentsReady || b.seatsLeft === 0} onClick={() => { setConsentFor(b.id); setConsent(false) }} data-testid={`parent-tuitions-choose-${b.id}`}>
                  {b.seatsLeft === 0 ? (b.planType === 'personal' ? 'Taken' : 'Full') : b.planType === 'personal' ? 'Choose this plan' : 'Join this class'}
                </Button>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
