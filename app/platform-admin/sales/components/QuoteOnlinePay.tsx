'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import PayLinkPanel from '@/components/billing/PayLinkPanel'
import type { PayLinkView } from '@/lib/billingTypes'
import type { QuotePayState } from '@/lib/quotePayLinks'
import { inr } from '@/lib/sales/calc'
import { quotePayBlock } from '@/lib/sales/quotePay'
import type { Quote } from '@/lib/sales/quotes'

// The school pays the quote's first payment online when it says yes (#657): the Cashfree pay link and QR for what is
// left, and every payment made with the quote and where it went (the plan bill, or a credit on the next bill).

type State = Omit<QuotePayState, 'link'> & { link: PayLinkView | null }

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export default function QuoteOnlinePay({ quote, mayAct, onPaid, onLink }: {
  quote: Quote
  mayAct: boolean
  onPaid: () => void                       // a payment turned the quote Won: load the quote again
  onLink: (url: string | null) => void     // the live link, for the quote's WhatsApp message
}) {
  const [state, setState] = useState<State | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const show = useCallback((d: State) => {
    setState(d)
    onLink(d.link?.url ?? null)
    if (d.payments.length && quote.status !== 'won' && quote.status !== 'lost') onPaid()
  }, [onLink, onPaid, quote.status])

  useEffect(() => {
    let stop = false
    fetch(`/api/platform/sales/quotes/${quote.id}/online-pay`, { cache: 'no-store' })
      .then(async r => { const d = await r.json().catch(() => ({})) as State & { error?: string }; if (!r.ok) throw new Error(d.error ?? 'Could not check online payment'); if (!stop) show(d) })
      .catch(e => { if (!stop) setError(e instanceof Error ? e.message : 'Could not check online payment') })
    return () => { stop = true }
  }, [quote.id, quote.updatedAt, show])

  async function getLink() {
    setBusy(true); setError('')
    try {
      const res = await fetch(`/api/platform/sales/quotes/${quote.id}/online-pay`, { method: 'POST' })
      const d = await res.json().catch(() => ({})) as State & { error?: string }
      if (!res.ok) throw new Error(d.error ?? 'Could not get the pay link')
      show(d)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not get the pay link') } finally { setBusy(false) }
  }

  if (!state) return error ? <p className="text-xs text-red-700" data-testid="quote-online-error">{error}</p> : null
  const block = quotePayBlock({ status: quote.status, needsApproval: quote.totals.needsApproval, planSetAt: quote.planSetAt, contactPhone: quote.contactPhone })
  const canPay = state.payOnline && state.left > 0 && !block
  if (!state.payments.length && !(canPay && mayAct)) return null

  return (
    <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-4 text-sm" data-testid="quote-online-pay">
      <h2 className="font-semibold text-gray-900">
        Pay online when they say yes{state.mode === 'test' && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-normal text-amber-900" data-testid="quote-online-test">Test mode</span>}
      </h2>

      {state.payments.map(p => (
        <div key={p.orderId} className="rounded-lg bg-green-50 px-3 py-2 text-green-900" data-testid="quote-online-payment">
          <p>Paid {inr(p.amount)} online on {when(p.paidAt)}.</p>
          <p className="text-xs text-green-800">{p.appliedAt
            ? [p.applied > 0 && `${inr(p.applied)} on plan bill ${p.billNumber ?? ''}`.trim(), p.credited > 0 && `${inr(p.credited)} credited to the next bill`].filter(Boolean).join(', ') + '.'
            : 'It goes on the first plan bill once the school is added and its plan is set from this quote.'}</p>
          <p className="break-all text-xs text-green-700">Cashfree order {p.cfOrderId ?? p.orderId}</p>
        </div>
      ))}
      {quote.status === 'lost' && state.paid > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900" data-testid="quote-online-lost-paid">The school paid {inr(state.paid)} with this quote, but it is marked lost. Reopen it, or refund the payment in Cashfree.</p>)}

      {canPay && mayAct && <>
        <p className="text-gray-600">{state.paid > 0
          ? `${inr(state.left)} of the first payment is still to pay.`
          : `The school pays the first payment, ${inr(state.left)} with GST, by UPI. Paying marks the quote won, and the money goes on the school’s first plan bill.`}</p>
        {state.link
          ? <PayLinkPanel link={state.link} billTitle={`First payment for quote ${quote.number}`} school={quote.schoolName} testid="quote-accept-link" />
          : <Button className="w-full" variant="outline" disabled={busy} onClick={getLink} data-testid="quote-get-accept-link">Get pay link and QR</Button>}
      </>}
      {error && <p role="alert" className="text-xs text-red-700" data-testid="quote-online-error">{error}</p>}
    </div>
  )
}
