'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { inr } from '@/lib/billingFormat'
import { INDIAN_MOBILE_ERROR, normalizeIndianMobile, sanitizeMobileTyping } from '@/lib/phone'
import { openCashfreeCheckout } from '@/components/payments/cashfreeCheckout'
import type { PublicBill } from '@/lib/billPayments'
import { INDIAN_STATES, stateName } from '@/lib/gst'

// One bill, its amount left, and a Pay button. Coming back from Cashfree (?order=…) the server checks the
// order with Cashfree first, then this page says exactly what happened — paid, refunded, not completed, or
// still being confirmed. It never decides that itself.

type View = {
  bill: PublicBill; checkFailed: boolean
  payment: { status: 'created' | 'paid' | 'failed' | 'expired'; refunded: boolean; attempt?: 'none' | 'failed' | 'pending' } | null
}
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export default function PayBill({ token }: { token: string }) {
  const router = useRouter()
  const order = useSearchParams().get('order')
  const [view, setView] = useState<View | null>(null)
  const [loadError, setLoadError] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Acceptance of the terms (until this school has accepted the current version) and, for a payment
  // request, the billing details printed on the tax invoice.
  const [acceptedBy, setAcceptedBy] = useState('')
  const [accept, setAccept] = useState(false)
  const [billing, setBilling] = useState<NonNullable<PublicBill['billing']> | null>(null)
  const [editBilling, setEditBilling] = useState(false)
  const setB = (k: keyof NonNullable<PublicBill['billing']>, v: string) => { setBilling(x => x ? { ...x, [k]: v } : x); setError('') }

  const load = useCallback(async (withOrder: string | null) => {
    setLoadError('')
    try {
      const res = await fetch(`/api/pay/${encodeURIComponent(token)}${withOrder ? `?order=${encodeURIComponent(withOrder)}` : ''}`, { cache: 'no-store' })
      const body = await res.json().catch(() => null) as (View & { error?: string }) | null
      if (!res.ok || !body?.bill) throw new Error(body?.error ?? 'This payment link is not valid.')
      setView(body)
      setBilling(prev => prev ?? body.bill.billing)
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'Something went wrong') }
  }, [token])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / return from checkout
  useEffect(() => { void load(order) }, [load, order])

  // Still being confirmed: ask again a few times (Cashfree can take a few seconds after the redirect).
  const pending = (view?.payment?.status === 'created' && view.payment.attempt === 'pending') || view?.checkFailed
  useEffect(() => {
    if (!pending || !order) return
    let n = 0
    const t = setInterval(() => { if (++n > 6) clearInterval(t); else void load(order) }, 5000)
    return () => clearInterval(t)
  }, [pending, order, load])

  async function pay() {
    const p = normalizeIndianMobile(phone)
    if (!p) return setError(INDIAN_MOBILE_ERROR)
    const needsTerms = !view?.bill.termsAccepted
    if (needsTerms && acceptedBy.trim().length < 2) return setError('Enter your name.')
    if (needsTerms && !accept) return setError('Please accept the Terms, Refund Policy and Privacy Policy to continue.')
    if (billing && !billing.stateCode) return setError('Choose the state for the invoice.')
    setBusy(true); setError('')
    try {
      const res = await fetch(`/api/pay/${encodeURIComponent(token)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: p, acceptedBy: acceptedBy.trim(), accept, ...(billing ? { billing: { ...billing, stateCode: billing.stateCode ?? '' } } : {}) }),
      })
      const body = await res.json().catch(() => null) as { paymentSessionId?: string; mode?: 'sandbox' | 'production'; error?: string } | null
      if (!res.ok || !body?.paymentSessionId || !body.mode) throw new Error(body?.error ?? 'Could not start the payment. Please try again.')
      await openCashfreeCheckout(body.paymentSessionId, body.mode)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(false)
      void load(null)
    }
  }

  const b = view?.bill
  const outcome = view?.payment
  return (
    <div className="min-h-screen bg-[#f7f5f0] text-[#202a25]" data-testid="pay-page">
      <header className="border-b border-[#dce2db] bg-white">
        <div className="mx-auto max-w-lg px-4 py-4 text-base font-semibold tracking-tight">WeLearnYouLearn</div>
      </header>
      <main className="mx-auto max-w-lg px-4 py-8">
        {!view && !loadError && <p className="text-sm text-[#626e66]" data-testid="pay-loading">Loading your bill…</p>}
        {loadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800" role="alert" data-testid="pay-load-error">
            <p className="font-semibold">{loadError}</p>
            <p className="mt-1">Check that you opened the full link from the email, or ask your school administrator to send it again.</p>
          </div>
        )}

        {b && <>
          {(outcome || view.checkFailed) && <Outcome payment={outcome ?? { status: 'created', refunded: false, attempt: 'pending' }} checkFailed={view.checkFailed} paidInFull={b.state === 'paid'} onRetry={() => router.replace(`/pay/${token}`)} />}

          <section className="rounded-2xl border border-[#dce2db] bg-white p-6 shadow-sm" data-testid="pay-bill">
            <p className="text-sm text-[#626e66]">{b.schoolName}</p>
            <h1 className="mt-1 text-xl font-semibold">{b.title}</h1>
            <p className="mt-1 text-xs text-[#626e66]">{b.isRequest ? 'Payment request' : 'Bill'} {b.number} · dated {day(b.billDate)}{b.isRequest ? ' · the tax invoice is issued when it is paid' : ''}</p>
            <div className="mt-5 space-y-2 text-sm tabular-nums">
              {b.lines.map((l, i) => <div key={i} className="flex justify-between gap-3"><span>{l.description}</span><span>{inr(l.amount)}</span></div>)}
              {b.gstLines.map(g => <div key={g.label} className="flex justify-between border-t border-[#e1e0d9] pt-2 text-[#626e66] first-of-type:border-t"><span>{g.label}</span><span>{inr(g.amount)}</span></div>)}
              <div className="flex justify-between font-semibold"><span>Total</span><span>{inr(b.total)}</span></div>
              {b.paid > 0 && <div className="flex justify-between text-green-700"><span>Received</span><span>{inr(b.paid)}</span></div>}
            </div>

            {b.state === 'paid' && <p className="mt-5 rounded-lg bg-green-50 px-3 py-2 text-sm font-medium text-green-800" data-testid="pay-state-paid">This bill is fully paid. Thank you!{b.invoiceUrl && <> <a href={b.invoiceUrl} target="_blank" rel="noreferrer" className="underline" data-testid="pay-invoice">Download the tax invoice (PDF)</a></>}</p>}
            {b.state === 'cancelled' && <p className="mt-5 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700" data-testid="pay-state-cancelled">This bill was cancelled, so there is nothing to pay. Questions? Write to <a className="underline" href={`mailto:${b.supportEmail}`}>{b.supportEmail}</a>.</p>}
            {b.state === 'expired_offer' && <p className="mt-5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="pay-state-expired">The plan period this bill was for has ended, so it can no longer be paid online. Please write to <a className="underline" href={`mailto:${b.supportEmail}`}>{b.supportEmail}</a>.</p>}

            {b.state === 'due' && <>
              <div className="mt-5 flex items-baseline justify-between border-t border-[#e1e0d9] pt-4">
                <span className="text-sm font-medium">To pay now</span>
                <span className="text-2xl font-semibold tabular-nums" data-testid="pay-amount">{inr(b.left)}</span>
              </div>
              {b.note && <p className="mt-2 text-sm text-[#52514e]" data-testid="pay-note">{b.note}</p>}
              {billing && (
                <div className="mt-5 rounded-lg border border-[#e1e0d9] p-3 text-sm" data-testid="pay-billing">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">Invoice to</p>
                      <p className="text-[#52514e]">{billing.legalName}<br />{[billing.address, billing.city, billing.pin].filter(Boolean).join(', ')}<br />
                        {stateName(billing.stateCode) ?? 'State not set'}{billing.gstin ? ` · GSTIN ${billing.gstin}` : ' · no GSTIN'}</p>
                    </div>
                    <button type="button" data-testid="pay-billing-edit" onClick={() => setEditBilling(e => !e)} className="text-xs underline">{editBilling ? 'Done' : 'Correct'}</button>
                  </div>
                  {editBilling && (
                    <div className="mt-3 grid gap-2">
                      <input aria-label="Legal name" data-testid="pay-billing-name" value={billing.legalName} onChange={e => setB('legalName', e.target.value)} placeholder="Legal name (trust / society / company)" className="rounded-lg border border-[#c9cfc8] px-3 py-2" />
                      <input aria-label="Address" value={billing.address} onChange={e => setB('address', e.target.value)} placeholder="Address" className="rounded-lg border border-[#c9cfc8] px-3 py-2" />
                      <div className="grid grid-cols-2 gap-2">
                        <input aria-label="City" value={billing.city} onChange={e => setB('city', e.target.value)} placeholder="City" className="rounded-lg border border-[#c9cfc8] px-3 py-2" />
                        <input aria-label="PIN code" inputMode="numeric" maxLength={6} value={billing.pin} onChange={e => setB('pin', e.target.value.replace(/\D/g, ''))} placeholder="PIN" className="rounded-lg border border-[#c9cfc8] px-3 py-2" />
                      </div>
                      <select aria-label="State" data-testid="pay-billing-state" value={billing.stateCode ?? ''} onChange={e => setB('stateCode', e.target.value)} className="rounded-lg border border-[#c9cfc8] px-3 py-2">
                        <option value="">Choose state</option>{INDIAN_STATES.map(st => <option key={st.code} value={st.code}>{st.name}</option>)}
                      </select>
                      <input aria-label="GSTIN" data-testid="pay-billing-gstin" maxLength={15} value={billing.gstin} onChange={e => setB('gstin', e.target.value.toUpperCase())} placeholder="GSTIN (if registered)" className="rounded-lg border border-[#c9cfc8] px-3 py-2" />
                      <p className="text-xs text-[#626e66]">These go on your tax invoice, which is issued once you pay.</p>
                    </div>
                  )}
                </div>
              )}
              {b.onlineReady ? <>
                {!b.termsAccepted && <>
                  <label className="mt-5 block text-sm font-medium" htmlFor="pay-name">Your name</label>
                  <input id="pay-name" data-testid="pay-name" value={acceptedBy} disabled={busy} onChange={e => { setAcceptedBy(e.target.value); setError('') }} placeholder="e.g. R. Sharma, Correspondent"
                    className="mt-1 w-full rounded-lg border border-[#c9cfc8] bg-white px-3 py-2.5 text-base" />
                </>}
                <label className="mt-5 block text-sm font-medium" htmlFor="pay-phone">Mobile number for the payment receipt</label>
                <input id="pay-phone" data-testid="pay-phone" inputMode="numeric" autoComplete="tel" value={phone} disabled={busy}
                  onChange={e => { setPhone(sanitizeMobileTyping(e.target.value)); setError('') }} placeholder="98765 43210"
                  className="mt-1 w-full rounded-lg border border-[#c9cfc8] bg-white px-3 py-2.5 text-base" />
                {!b.termsAccepted && (
                  <label className="mt-4 flex items-start gap-2 text-sm" data-testid="pay-terms">
                    <input type="checkbox" data-testid="pay-accept" checked={accept} disabled={busy} onChange={e => { setAccept(e.target.checked); setError('') }} className="mt-1" />
                    <span>On behalf of {b.schoolName}, I accept the <a href="/terms" target="_blank" className="underline">Terms &amp; Conditions</a> (including automatic yearly renewal and the pause of access if a bill is unpaid), the <a href="/refund-policy" target="_blank" className="underline">Refund &amp; Cancellation Policy</a> and the <a href="/privacy" target="_blank" className="underline">Privacy Policy</a> (how WLYL processes the school&apos;s data).</span>
                  </label>
                )}
                {error && <p className="mt-2 text-sm text-red-700" role="alert" data-testid="pay-error">{error}</p>}
                <button data-testid="pay-button" onClick={pay} disabled={busy}
                  className="mt-4 w-full rounded-lg bg-[#245b46] px-4 py-3 text-base font-semibold text-white hover:bg-[#1d4a39] disabled:opacity-60">
                  {busy ? 'Opening secure payment…' : `Pay ${inr(b.left)}`}
                </button>
                <p className="mt-2 text-center text-xs text-[#626e66]">UPI, cards and net banking · processed securely by Cashfree Payments. WLYL never sees your card or bank details.</p>
              </> : <p className="mt-5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status" data-testid="pay-offline-only">Online payment is not available right now. Please pay by bank transfer (below).</p>}
            </>}
          </section>

          {b.state === 'due' && b.bank && (
            <section className="mt-4 rounded-xl border border-[#dce2db] bg-white p-5 text-sm" data-testid="pay-bank">
              <p className="font-semibold">Prefer bank transfer (NEFT / RTGS / IMPS)?</p>
              <dl className="mt-2 grid grid-cols-[7rem_1fr] gap-y-1">
                <dt className="text-[#626e66]">Account name</dt><dd>{b.bank.name}</dd>
                <dt className="text-[#626e66]">Account no.</dt><dd className="font-mono">{b.bank.account}</dd>
                <dt className="text-[#626e66]">IFSC</dt><dd className="font-mono">{b.bank.ifsc}</dd>
                {b.bank.bank && <><dt className="text-[#626e66]">Bank</dt><dd>{b.bank.bank}</dd></>}
              </dl>
              <p className="mt-2 text-[#52514e]">Write <strong>{b.number}</strong> as the payment reference and email the UTR to <a className="underline" href={`mailto:${b.supportEmail}`}>{b.supportEmail}</a>. We record it within one working day.</p>
            </section>
          )}
          {b.state === 'due' && !b.bank && !b.onlineReady && (
            <p className="mt-4 text-sm text-[#52514e]" data-testid="pay-contact">Write to <a className="underline" href={`mailto:${b.supportEmail}`}>{b.supportEmail}</a> for our bank details.</p>
          )}
          <p className="mt-6 text-center text-xs text-[#626e66]">
            <Link href="/terms" className="underline">Terms</Link> · <Link href="/refund-policy" className="underline">Refund policy</Link> · <Link href="/contact" className="underline">Contact</Link>
          </p>
        </>}
      </main>
    </div>
  )
}

function Outcome({ payment, checkFailed, paidInFull, onRetry }: { payment: NonNullable<View['payment']>; checkFailed: boolean; paidInFull: boolean; onRetry: () => void }) {
  if (payment.status === 'paid' && payment.refunded) {
    return <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status" data-testid="pay-outcome-refunded">
      <p className="font-semibold">This bill had already been paid, so your payment is being refunded in full.</p>
      <p className="mt-1">The money goes back to the same UPI, card or bank account, usually within 5–7 working days. Nothing else is needed from you.</p>
    </div>
  }
  if (payment.status === 'paid') {
    return <div className="mb-4 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900" role="status" data-testid="pay-outcome-paid">
      <p className="font-semibold">Payment received. Thank you!</p>
      <p className="mt-1">{paidInFull ? 'The bill is paid. If your school’s access was paused, it is back within a minute.' : 'It is recorded on the bill.'} A confirmation email is on its way to your school administrators.</p>
    </div>
  }
  if ((payment.status === 'created' && payment.attempt === 'pending') || checkFailed) {
    return <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900" role="status" data-testid="pay-outcome-pending">
      <p className="font-semibold">Confirming your payment with the bank…</p>
      <p className="mt-1">This page updates by itself. If money left your account, it is recorded automatically as soon as the bank confirms — please don’t pay again.</p>
    </div>
  }
  if (payment.status === 'failed') {
    return <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert" data-testid="pay-outcome-review">
      <p className="font-semibold">We could not confirm this payment automatically.</p>
      <p className="mt-1">If money left your account, it is safe: our team checks it and either records it on the bill or refunds it in full. Please don’t pay again — contact WLYL support if you have questions.</p>
    </div>
  }
  return <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert" data-testid="pay-outcome-failed">
    <p className="font-semibold">The payment was not completed.</p>
    <p className="mt-1">No money was taken. If your bank shows a deduction, it is returned by the bank within 5–7 working days.</p>
    <button onClick={onRetry} data-testid="pay-retry" className="mt-2 underline font-medium">Try again</button>
  </div>
}
