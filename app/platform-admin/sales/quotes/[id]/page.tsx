'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import PayLinkPanel from '@/components/billing/PayLinkPanel'
import type { PayLinkView } from '@/lib/billingTypes'
import { stateName } from '@/lib/gst'
import { inr } from '@/lib/sales/calc'
import { STATUS_LABEL, quoteMessage, type Quote, type QuoteAction } from '@/lib/sales/quotes'
import AddSchoolWizard, { type WizardPrefill } from '../../../components/AddSchoolWizard'
import { useStaff } from '../../../components/StaffContext'
import QuoteForm from '../../components/QuoteForm'
import QuoteOnlinePay from '../../components/QuoteOnlinePay'
import QuoteSummary from '../../components/QuoteSummary'
import { STATUS_STYLE } from '../../components/status'

// Platform Admin → Sales → one quote (#597): share it (PDF or WhatsApp), get a discount approved, mark it won or lost,
// add the school from it, and set the school's plan from it. The school can pay the first payment online when it says
// yes (#657): the pay link goes in the WhatsApp message, and paying marks the quote won.

const longDate = (d: string) => new Date(d.length === 10 ? d + 'T00:00:00Z' : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: d.length === 10 ? 'UTC' : 'Asia/Kolkata' })

export default function QuotePage() {
  const id = String(useParams<{ id: string }>().id)
  const router = useRouter()
  const staff = useStaff()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [editing, setEditing] = useState(false)
  const [ask, setAsk] = useState<'reject' | 'lost' | 'approve' | null>(null)
  const [why, setWhy] = useState('')
  const [onboarding, setOnboarding] = useState(false)
  const [confirmPlan, setConfirmPlan] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [payLink, setPayLink] = useState<(PayLinkView & { billId: number; billTitle: string }) | null>(null)
  const [acceptUrl, setAcceptUrl] = useState<string | null>(null)

  const load = useCallback(() => fetch(`/api/platform/sales/quotes/${id}`, { cache: 'no-store' })
    .then(async r => { const d = await r.json().catch(() => ({})) as Quote & { error?: string }; if (!r.ok) throw new Error(d.error ?? 'Could not load the quote'); setQuote(d) })
    .catch(e => setError(e instanceof Error ? e.message : 'Could not load the quote')), [id])
  useEffect(() => { void load() }, [load])

  async function call(url: string, init: RequestInit, done?: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice('')
    try {
      const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init })
      const d = await res.json().catch(() => ({})) as Quote & { error?: string }
      if (!res.ok) throw new Error(d.error ?? 'Something went wrong')
      if (d.id) setQuote(d)
      if (done) setNotice(done)
      return true
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); return false } finally { setBusy(false) }
  }
  const act = async (action: QuoteAction, extra: Record<string, string> = {}, done?: string) => {
    if (await call(`/api/platform/sales/quotes/${id}/status`, { method: 'POST', body: JSON.stringify({ action, ...extra }) }, done)) { setAsk(null); setWhy('') }
  }

  if (!quote) return <div className="p-6">{error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="quote-error">{error}</p> : <p className="text-sm text-gray-500">Loading…</p>}</div>
  if (editing) return (
    <div className="max-w-6xl p-6">
      <h1 className="mb-5 text-xl font-bold text-gray-900">Change {quote.number}</h1>
      <QuoteForm quote={quote} onSaved={q => { setQuote(q); setEditing(false); setNotice('Quote saved.') }} onCancel={() => setEditing(false)} />
    </div>
  )

  const t = quote.totals
  const isOwner = quote.createdBy === staff.id && staff.can('sales.quotes')
  const canApprove = staff.can('sales.approve')
  const mayAct = isOwner || canApprove
  const closed = quote.status === 'won' || quote.status === 'lost'
  const shareable = quote.status === 'approved' || quote.status === 'sent' || (quote.status === 'draft' && !t.needsApproval)
  const message = quoteMessage({ number: quote.number, schoolName: quote.schoolName, contactName: quote.contactName, validUntil: quote.validUntil, totals: t, sender: quote.createdByName ?? 'WLYL', payUrl: acceptUrl })
  const waLink = quote.contactPhone ? `https://wa.me/91${quote.contactPhone}?text=${encodeURIComponent(message)}` : null
  const copy = () => void navigator.clipboard.writeText(message).then(() => setNotice('Message copied. Paste it in WhatsApp.')).catch(() => setError('Could not copy. Select the text instead.'))
  const dealNote = `Agreed in quote ${quote.number}: ${t.planName}, ${t.termLabel.toLowerCase()}, ${inr(t.net)} ${t.per} + GST${t.discountPct ? ` (${t.discountPct}% special discount)` : ''}. First payment ${inr(t.firstBill)}.`
  const prefill: WizardPrefill = {
    note: `Filled in from quote ${quote.number}. Check each step before you add the school.`,
    form: { name: quote.schoolName, adminName: quote.contactName, email: quote.contactEmail, mobile: quote.contactPhone, tier: staff.can('schools.plan') ? quote.tier : 'none' },
    details: {
      city: quote.city, stateCode: quote.stateCode, ...(quote.board ? { board: quote.board } : {}),
      approxStudents: quote.approxStudents ? String(quote.approxStudents) : '', approxStaff: String(quote.input.staff),
      salesOwnerId: quote.createdBy ? String(quote.createdBy) : '', notes: dealNote,
    },
  }
  const listPlan = t.lines[0]?.list ?? 0
  const planList = t.term === 'monthly' ? listPlan : t.term === 'three' ? listPlan / 3 : listPlan

  async function getPayLink() {
    if (!quote) return
    setBusy(true); setError('')
    try {
      const res = await fetch(`/api/platform/sales/quotes/${quote.id}/pay-link`, { method: 'POST' })
      const d = await res.json().catch(() => ({})) as PayLinkView & { billId: number; billTitle: string; error?: string }
      if (!res.ok) throw new Error(d.error ?? 'Could not get the pay link')
      setPayLink(d)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not get the pay link') } finally { setBusy(false) }
  }

  async function setPlan() {
    if (!quote?.schoolId) return
    const body = {
      tier: quote.tier, billingPeriod: t.billingPeriod, agreedPrice: t.planPrice,
      ...(t.planPrice < planList ? { discountReason: `Quote ${quote.number}${t.termPct ? `: ${t.termLabel} ${t.termPct}%` : ''}${t.discountPct ? `${t.termPct ? ',' : ':'} special ${t.discountPct}%` : ''}` } : {}),
    }
    const ok = await call(`/api/schools/${quote.schoolId}/subscription`, { method: 'PUT', body: JSON.stringify(body) })
    if (ok && await call(`/api/platform/sales/quotes/${quote.id}/plan`, { method: 'POST' }, 'Plan set on the school.')) setConfirmPlan(false)
  }

  return (
    <div className="max-w-5xl p-6" data-testid="quote-page">
      <style>{`@media print { body * { visibility: hidden !important } #quote-print, #quote-print * { visibility: visible !important } #quote-print { position: absolute; inset: 0; padding: 32px } }`}</style>
      <Link href="/platform-admin/sales" className="text-sm text-primary hover:underline">← Sales</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{quote.schoolName}</h1>
          <p className="mt-1 text-sm text-gray-500">{quote.number} · by {quote.createdByName ?? 'someone who left'} · <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[quote.status]}`} data-testid="quote-status">{STATUS_LABEL[quote.status]}</span></p>
        </div>
        {mayAct && !closed && <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditing(true)} data-testid="quote-edit">Change</Button>
          {(canApprove || quote.status === 'draft') && !quote.schoolId && <Button variant="ghost" disabled={busy} data-testid="quote-delete"
            onClick={async () => { if (await call(`/api/platform/sales/quotes/${quote.id}`, { method: 'DELETE' })) router.replace('/platform-admin/sales') }}>Delete</Button>}
        </div>}
      </div>

      {error && <p role="alert" data-testid="quote-error" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" data-testid="quote-notice" className="mt-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{notice}</p>}

      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section id="quote-print" className="rounded-xl border border-gray-200 bg-white p-6">
          <div className="flex justify-between gap-4">
            <div><p className="text-lg font-bold text-primary-strong">WLYL</p><p className="text-xs text-gray-500">School management, made simple</p></div>
            <div className="text-right text-sm"><p className="font-semibold">Quote {quote.number}</p><p className="text-gray-500">{longDate(quote.sentAt ?? quote.createdAt)}</p>
              {quote.validUntil && <p className="text-gray-500">Valid until {longDate(quote.validUntil)}</p>}</div>
          </div>
          <div className="mt-5 text-sm">
            <p className="font-semibold text-gray-900">{quote.schoolName}</p>
            {(quote.city || quote.stateCode) && <p className="text-gray-600">{[quote.city, stateName(quote.stateCode)].filter(Boolean).join(', ')}</p>}
            {quote.contactName && <p className="text-gray-600">Attn: {quote.contactName}</p>}
          </div>
          <h2 className="mt-5 mb-2 font-semibold text-gray-900">{t.planName} plan, paid {t.termLabel.toLowerCase()}</h2>
          <QuoteSummary t={t} />
          <p className="mt-5 text-xs text-gray-500">Prices in Indian rupees. GST at {t.gstPct}%. Prepared by {quote.createdByName ?? 'WLYL'}.</p>
        </section>

        <aside className="space-y-4">
          {quote.status === 'pending' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">The {t.discountPct}% discount is waiting for a sales manager.</p>}
          {quote.status === 'rejected' && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="quote-review-note">Not approved{quote.reviewedByName ? ` by ${quote.reviewedByName}` : ''}: {quote.reviewNote}</p>}
          {quote.status === 'approved' && quote.reviewNote && <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">Approved{quote.reviewedByName ? ` by ${quote.reviewedByName}` : ''}: {quote.reviewNote}</p>}
          {quote.status === 'lost' && quote.lostReason && <p className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700">Lost: {quote.lostReason}</p>}

          {mayAct && (quote.status === 'draft' || quote.status === 'rejected') && t.needsApproval && (
            <Button className="w-full" disabled={busy} onClick={() => act('submit', {}, 'Sent to your sales manager for approval.')} data-testid="quote-submit">Ask for approval</Button>)}

          {canApprove && quote.status === 'pending' && !ask && <div className="flex gap-2">
            <Button className="flex-1" disabled={busy} onClick={() => setAsk('approve')} data-testid="quote-approve">Approve</Button>
            <Button className="flex-1" variant="outline" disabled={busy} onClick={() => setAsk('reject')} data-testid="quote-reject">Don’t approve</Button>
          </div>}

          {shareable && mayAct && <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-gray-900">Share with the school</h2>
            <Button className="w-full" variant="outline" onClick={() => window.print()} data-testid="quote-print">Print or save as PDF</Button>
            {waLink ? <Button asChild className="w-full" variant="outline"><a href={waLink} target="_blank" rel="noreferrer" data-testid="quote-whatsapp">Send on WhatsApp</a></Button>
              : <p className="text-xs text-gray-500">Add the contact’s mobile to send it on WhatsApp.</p>}
            <Button className="w-full" variant="ghost" onClick={copy} data-testid="quote-copy">Copy message</Button>
            {quote.status !== 'sent' && <Button className="w-full" disabled={busy} onClick={() => act('sent', {}, 'Marked as sent. It is valid for the next few days from today.')} data-testid="quote-mark-sent">Mark as sent</Button>}
          </div>}

          <QuoteOnlinePay quote={quote} mayAct={mayAct} onPaid={load} onLink={setAcceptUrl} />

          {mayAct && !closed && !ask && quote.status !== 'pending' && quote.status !== 'rejected' && (shareable) && <div className="flex gap-2">
            <Button className="flex-1 bg-green-700 hover:bg-green-800" disabled={busy} onClick={() => act('won', {}, 'Won. Add the school next.')} data-testid="quote-won">School said yes</Button>
            <Button className="flex-1" variant="outline" disabled={busy} onClick={() => setAsk('lost')} data-testid="quote-lost">Lost</Button>
          </div>}
          {mayAct && !closed && !ask && (quote.status === 'pending' || quote.status === 'rejected') && (
            <Button className="w-full" variant="outline" disabled={busy} onClick={() => setAsk('lost')} data-testid="quote-lost">Lost</Button>)}

          {ask && <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-4">
            <label className="block text-sm font-medium">{ask === 'lost' ? 'Why did the school say no?' : ask === 'reject' ? 'What should the salesperson change?' : 'Note for the salesperson (optional)'}
              <Textarea rows={3} maxLength={500} className="mt-1" value={why} onChange={e => setWhy(e.target.value)} data-testid="quote-why" /></label>
            <div className="flex gap-2">
              <Button disabled={busy} data-testid="quote-why-save" onClick={() => ask === 'lost' ? act('lost', { reason: why }, 'Marked as lost.') : act(ask, { note: why }, ask === 'approve' ? 'Approved. The salesperson can send it now.' : 'Sent back to the salesperson.')}>
                {ask === 'lost' ? 'Mark as lost' : ask === 'reject' ? 'Send back' : 'Approve'}</Button>
              <Button variant="outline" onClick={() => { setAsk(null); setWhy('') }}>Cancel</Button>
            </div>
          </div>}

          {quote.status === 'won' && <div className="space-y-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm">
            {quote.schoolId ? <>
              <p>School added: <Link href={`/platform-admin/schools/${quote.schoolId}`} className="font-medium text-primary hover:underline" data-testid="quote-school-link">{quote.linkedSchoolName ?? `#${quote.schoolId}`}</Link></p>
              {quote.planSetAt ? <>
                <p data-testid="quote-plan-set">Plan set from this quote on {longDate(quote.planSetAt)}.</p>
                {t.billingPeriod !== 'monthly' && staff.can('schools.plan') && (payLink
                  ? <PayLinkPanel link={payLink} billTitle={payLink.billTitle} school={quote.schoolName} testid="quote-pay-link" />
                  : <Button variant="outline" disabled={busy} onClick={getPayLink} data-testid="quote-get-pay-link">Get pay link and QR for the plan bill</Button>)}
              </>
                : staff.can('schools.plan') ? (confirmPlan ? <div className="space-y-2">
                  <p>This sets {t.planName}, billed {t.billingPeriod === 'monthly' ? 'monthly' : 'yearly'}, at {inr(t.planPrice)} {t.billingPeriod === 'monthly' ? 'a month' : 'a year'} before GST{t.term === 'three' ? '. Renewals keep this price' : ''}. A yearly plan bill is made and emailed to the school. Add-ons and one-time charges are billed separately.</p>
                  <div className="flex gap-2"><Button disabled={busy} onClick={setPlan} data-testid="quote-set-plan-confirm">Set plan</Button><Button variant="outline" onClick={() => setConfirmPlan(false)}>Cancel</Button></div>
                </div> : <Button disabled={busy} onClick={() => setConfirmPlan(true)} data-testid="quote-set-plan">Set plan from this quote</Button>)
                : <p className="text-gray-700">Finance sets the plan. The agreed price is in the school’s notes.</p>}
            </> : mayAct && staff.can('schools.add') ? <>
              <p>Add the school now. The form is filled in from this quote.</p>
              <Button onClick={() => setOnboarding(true)} data-testid="quote-onboard">Add school</Button>
            </> : <p>The school is not added yet.</p>}
          </div>}

          {mayAct && closed && !quote.schoolId && <Button className="w-full" variant="ghost" disabled={busy} onClick={() => act('reopen', {}, 'Reopened.')} data-testid="quote-reopen">Reopen</Button>}

          {quote.notes && <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm"><h2 className="font-semibold text-gray-900">Notes for the team</h2><p className="mt-1 whitespace-pre-wrap text-gray-700">{quote.notes}</p></div>}
          <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700">
            <h2 className="font-semibold text-gray-900">Contact</h2>
            <p className="mt-1">{quote.contactName || '—'}</p>
            {quote.contactPhone && <p>{quote.contactPhone}</p>}
            {quote.contactEmail && <p className="break-all">{quote.contactEmail}</p>}
          </div>
        </aside>
      </div>

      {onboarding && <AddSchoolWizard prefill={prefill} onClose={() => setOnboarding(false)} onCreated={async s => {
        setOnboarding(false)
        await call(`/api/platform/sales/quotes/${quote.id}/school`, { method: 'POST', body: JSON.stringify({ schoolId: s.id }) },
          `${s.name} added.${s.emailSent ? ` The sign-in email went to ${s.email}.` : ''}`)
      }} />}
    </div>
  )
}
