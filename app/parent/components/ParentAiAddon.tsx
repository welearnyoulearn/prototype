'use client'

// AI tutor add-on (#697), parent side: buy the AI tutor for this one child, see how many questions are left and
// when it ends. Payment goes to WLYL through a Cashfree UPI link; the tutor switches on as soon as Cashfree confirms it.
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/loading'
import PayLinkPanel from '@/components/billing/PayLinkPanel'
import { inr } from '@/lib/billingFormat'
import type { PayLinkView } from '@/lib/billingTypes'
import type { ParentAddonView } from '@/lib/aiAddon/store'
import { PERIOD_WORD } from '@/lib/aiAddon/rules'

type View = Omit<ParentAddonView, 'openLink'> & { openLink: PayLinkView | null }

const dateIN = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
const length = (days: number) => days === 365 || days === 366 ? 'one year' : days % 30 === 0 && days <= 360 ? `${days / 30} month${days === 30 ? '' : 's'}` : `${days} days`

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong. Please try again.')
  return data as T
}

export default function ParentAiAddon({ studentId, studentName }: { studentId: number; studentName: string }) {
  const [view, setView] = useState<View | null>(null)
  const [link, setLink] = useState<PayLinkView | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let live = true
    call<View>(`/api/parent/ai-addon?student_id=${studentId}`)
      .then(v => { if (live) { setView(v); setLink(v.openLink) } })
      .catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [studentId, reloadKey])

  async function buy() {
    setBusy(true); setError(''); setNotice('')
    try {
      const d = await call<{ link: PayLinkView }>('/api/parent/ai-addon', { student_id: studentId })
      setLink(d.link)
      window.open(d.link.url, '_blank', 'noopener')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  async function check() {
    setBusy(true); setError(''); setNotice('')
    try {
      const d = await call<{ active: boolean; validUntil: string | null }>('/api/parent/ai-addon/check', { student_id: studentId })
      if (d.active) { setNotice(`The AI tutor is on for ${studentName}.`); setLink(null); setReloadKey(k => k + 1) }
      else setNotice('We haven’t seen the payment yet. If money left your account, it switches on by itself as soon as Cashfree confirms it, usually within a few minutes.')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  if (!view) return error ? <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{error}</p> : <Loading />

  const cap = `${view.cap} questions ${PERIOD_WORD[view.period]}`
  return (
    <div className="space-y-4 max-w-2xl" data-testid="parent-ai-addon">
      <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2">
        <h2 className="text-base font-semibold text-gray-900">AI Tutor for {studentName}</h2>
        <p className="text-sm text-gray-600">
          {studentName} can ask the AI tutor questions about any subject, any time, and get answers from the class’s own textbooks, with the page to read.
          It’s in the AI Hub of the student portal.
        </p>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="parent-ai-addon-error">{error}</p>}
      {notice && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800" data-testid="parent-ai-addon-notice">{notice}</p>}

      {view.schoolTier === 'ai_pro' && !view.active ? (
        <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700" data-testid="parent-ai-addon-school-has-it">
          {studentName}’s school already gives every student the AI tutor, so there’s nothing to buy.
        </p>
      ) : view.active && view.validUntil ? (
        <div className="rounded-xl border border-green-200 bg-green-50 p-4 space-y-1" data-testid="parent-ai-addon-active">
          <p className="text-sm font-semibold text-green-900">The AI tutor is on until {dateIN(view.validUntil)}.</p>
          <p className="text-sm text-green-900" data-testid="parent-ai-addon-used">
            {view.used} of {view.cap} questions used {view.period === 'day' ? 'today' : view.period === 'week' ? 'this week' : 'this month'}
            {view.resetsAt ? `. The count starts again on ${dateIN(view.resetsAt)}.` : '.'}
          </p>
        </div>
      ) : null}

      {view.schoolTier !== 'ai_pro' && (
        <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-3" data-testid="parent-ai-addon-buy">
          <div>
            <p className="text-lg font-semibold text-gray-900" data-testid="parent-ai-addon-price">{inr(view.price)} for {length(view.days)}</p>
            <p className="text-sm text-gray-600">GST included. Up to {cap}. {view.active ? `Buying again adds ${view.days} days to the date above.` : 'Paid once, it doesn’t renew by itself.'}</p>
          </div>
          {view.problem ? (
            <p className="text-sm text-amber-800" data-testid="parent-ai-addon-problem">{view.problem}</p>
          ) : !view.payOnline ? (
            <p className="text-sm text-gray-600" data-testid="parent-ai-addon-payments-off">Online payment isn’t switched on yet. Please check again later.</p>
          ) : link ? (
            <div className="space-y-2">
              <PayLinkPanel link={link} billTitle={`AI tutor for ${studentName}`} showPay testid="parent-ai-addon-link"
                note={`The AI tutor switches on for ${studentName} as soon as Cashfree confirms the payment.`} />
              <Button variant="outline" size="sm" onClick={check} disabled={busy} data-testid="parent-ai-addon-check">I’ve paid</Button>
            </div>
          ) : (
            <Button onClick={buy} disabled={busy} data-testid="parent-ai-addon-pay">{view.active ? 'Add more time' : `Pay ${inr(view.price)}`}</Button>
          )}
        </div>
      )}

      {view.history.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-4" data-testid="parent-ai-addon-history">
          <p className="text-sm font-semibold text-gray-900 mb-2">Payments</p>
          <ul className="text-sm text-gray-600 space-y-1">
            {view.history.map(h => <li key={h.id}>{dateIN(h.paidAt)}: {inr(h.amount)} for {h.days} days</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}
