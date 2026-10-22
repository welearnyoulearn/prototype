'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { inr } from '@/lib/billingFormat'
import { INDIAN_MOBILE_ERROR, normalizeIndianMobile, sanitizeMobileTyping } from '@/lib/phone'
import { stateName } from '@/lib/gst'
import type { PlanRow } from '@/lib/billingTypes'
import type { OnboardingStatus } from '@/lib/planOnboarding'
import SchoolDetailsFields, { EMPTY_DETAILS, sectionProblem, toInput, type DetailsForm, type Section } from '@/components/school/SchoolDetailsFields'

// Platform Admin → Add School, step by step (DOCS/SCHOOL-ONBOARDING.md §1, DOCS/PAYMENTS-WORKFLOW.md §2.5):
//   School → Tax → Profile → Contacts → Size & needs → Plan → Price → Review & send → Live status.
// A paid yearly plan creates a payment request; the school is locked until it pays; the pay link goes to
// the admin's (and accountant's) WhatsApp and email; this screen then follows the payment live.

type Created = { id: number; name: string; email: string; emailSent: boolean }
type Form = {
  name: string; type: string; adminName: string; email: string; mobile: string
  tier: '' | 'none' | 'basic' | 'standard' | 'premium'; period: 'yearly' | 'monthly'
  discountType: 'none' | 'percent' | 'amount'; discountValue: string; discountReason: string; discountRenews: boolean
}
const EMPTY: Form = {
  name: '', type: 'Private', adminName: '', email: '', mobile: '',
  tier: '', period: 'yearly', discountType: 'none', discountValue: '', discountReason: '', discountRenews: false,
}
const STEPS = ['School', 'Tax', 'Profile', 'Contacts', 'Size & needs', 'Plan', 'Price', 'Review & send'] as const
const STEP_SECTIONS: Record<number, Section[]> = { 0: ['school'], 1: ['tax'], 2: ['profile'], 3: ['contacts'], 4: ['size', 'needs'] }
const field = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-300'
const label = 'block text-sm font-medium text-gray-700 mb-1'
const paise = (n: number) => Math.round(n * 100)
const PLAN_STEP = 5, PRICE_STEP = 6, REVIEW_STEP = 7

export default function AddSchoolWizard({ onClose, onCreated }: { onClose: () => void; onCreated: (s: Created) => void }) {
  const [step, setStep] = useState(0)
  const [f, setF] = useState<Form>(EMPTY)
  const [d, setD] = useState<DetailsForm>(EMPTY_DETAILS)
  const [plans, setPlans] = useState<PlanRow[] | null>(null)
  const [owners, setOwners] = useState<{ id: number; name: string }[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<{ schoolId: number; name: string; total: number } | null>(null)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF(p => ({ ...p, [k]: v })); setError('') }
  const setDetails = (v: DetailsForm) => { setD(v); setError('') }

  useEffect(() => {
    fetch('/api/platform/plans', { cache: 'no-store' }).then(r => r.ok ? r.json() : []).then((p: PlanRow[]) => setPlans(Array.isArray(p) ? p : [])).catch(() => setPlans([]))
    fetch('/api/platform/admins', { cache: 'no-store' }).then(r => r.ok ? r.json() : [])
      .then((a: { id: number; full_name: string | null; email: string; status?: string }[]) => setOwners(Array.isArray(a) ? a.filter(x => x.status !== 'inactive').map(x => ({ id: x.id, name: x.full_name || x.email })) : []))
      .catch(() => setOwners([]))
  }, [])

  const plan = plans?.find(p => p.tier === f.tier) ?? null
  const listPrice = plan ? (f.period === 'yearly' ? plan.yearly : plan.monthly) : null
  // Same numbers as the server (lib/planOnboarding.ts quotePlan).
  const quote = useMemo(() => {
    if (listPrice == null) return null
    const v = Number(f.discountValue)
    const discount = f.discountType === 'percent' && v > 0 ? Math.round(listPrice * Math.min(v, 100)) / 100
      : f.discountType === 'amount' && v > 0 ? Math.min(Math.round(v * 100) / 100, listPrice) : 0
    const price = (paise(listPrice) - paise(discount)) / 100
    const gst = Math.round(paise(price) * 18 / 100) / 100
    return { discount, price, gst, total: (paise(price) + paise(gst)) / 100 }
  }, [listPrice, f.discountType, f.discountValue])
  const paidPlan = f.tier !== '' && f.tier !== 'none'
  const payNow = paidPlan && f.period === 'yearly' && !!quote && quote.total > 0
  const staffOver = plan?.staffLimit != null && Number(d.approxStaff) > plan.staffLimit

  function check(s: number): string {
    if (s === 0 && !f.name.trim()) return 'Enter the school name'
    if (STEP_SECTIONS[s]) { const p = sectionProblem(d, STEP_SECTIONS[s]); if (p) return p }
    if (s === 3) {
      if (f.adminName.trim().length < 2) return 'Enter the school admin’s name'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return 'Enter a valid admin email (their login)'
      if (!normalizeIndianMobile(f.mobile)) return `Admin WhatsApp mobile: ${INDIAN_MOBILE_ERROR}`
    }
    if (s === PLAN_STEP) {
      if (!f.tier) return 'Choose a plan'
      if (paidPlan && listPrice == null) return `Set a ${f.period} price for ${plan?.name ?? 'this plan'} on Plans & Pricing first`
    }
    if (s === PRICE_STEP && paidPlan && f.discountType !== 'none') {
      const v = Number(f.discountValue)
      if (f.discountType === 'percent' && !(v > 0 && v <= 100)) return 'Discount must be between 1% and 100%'
      if (f.discountType === 'amount' && !(v > 0 && listPrice != null && v <= listPrice)) return `Discount must be between ₹1 and ${inr(listPrice ?? 0)}`
      if (f.discountReason.trim().length < 3) return 'Give a reason for the discount'
    }
    return ''
  }
  function next() {
    const e = check(step)
    if (e) return setError(e)
    setStep(s => Math.min(s + 1, STEPS.length - 1))
  }

  async function send() {
    for (let s = 0; s < REVIEW_STEP; s++) { const e = check(s); if (e) { setStep(s); return setError(e) } }
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/schools', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: f.name.trim(), type: f.type, email: f.email.trim(), admin_name: f.adminName.trim(), admin_mobile: normalizeIndianMobile(f.mobile),
          details: toInput(d),
          plan: paidPlan ? {
            tier: f.tier, billingPeriod: f.period,
            discount: { type: f.discountType, value: f.discountType === 'none' ? 0 : Number(f.discountValue), reason: f.discountReason.trim(), renews: f.discountRenews },
          } : undefined,
        }),
      })
      const r = await res.json().catch(() => ({})) as { id?: number; name?: string; email?: string; error?: string; bill_id?: number | null; setup_email_sent?: boolean; plan_error?: string | null; quote?: { total: number } | null }
      if (!res.ok || !r.id) throw new Error(r.error ?? 'Could not create the school')
      if (r.bill_id) setSent({ schoolId: r.id, name: r.name ?? f.name, total: r.quote?.total ?? quote?.total ?? 0 })
      else {
        if (r.plan_error) setError(`School created, but the plan was not set: ${r.plan_error}. Set it on the school's page.`)
        onCreated({ id: r.id, name: r.name ?? f.name, email: r.email ?? f.email, emailSent: r.setup_email_sent === true })
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create the school') }
    finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" data-testid="add-school-wizard">
      <div className="bg-white rounded-lg w-full max-w-4xl shadow-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
          <div>
            <h3 className="font-semibold text-gray-900">{sent ? `Payment link sent — ${sent.name}` : 'Add New School'}</h3>
            {!sent && (
              <ol className="flex flex-wrap gap-1.5 mt-2 text-xs" aria-label="Steps">
                {STEPS.map((s, i) => (
                  <li key={s} data-testid={`wizard-step-${i}`} aria-current={i === step ? 'step' : undefined}
                    className={`px-2 py-0.5 rounded-full border ${i === step ? 'bg-purple-600 text-white border-purple-600' : i < step ? 'bg-purple-50 text-purple-700 border-purple-200' : 'text-gray-500 border-gray-200'}`}>
                    {i + 1}. {s}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <button onClick={onClose} aria-label="Close" data-testid="wizard-close" className="text-muted-foreground hover:text-gray-600 text-xl leading-none">✕</button>
        </div>

        {sent ? <LiveStatus schoolId={sent.schoolId} total={sent.total} onClose={onClose} /> : (
          <div className="grid md:grid-cols-[1fr_16rem]">
            <div className="px-6 py-5 space-y-4">
              {error && <p className="text-red-600 text-sm bg-red-50 border border-red-200 rounded-lg px-3 py-2" role="alert" data-testid="wizard-error">{error}</p>}

              {step === 0 && <div className="grid sm:grid-cols-[1fr_10rem] gap-3">
                <div><label className={label} htmlFor="w-name">School name *</label>
                  <input id="w-name" data-testid="wizard-name" value={f.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Greenwood High School" className={field} /></div>
                <div><label className={label} htmlFor="w-type">Type</label>
                  <select id="w-type" value={f.type} onChange={e => set('type', e.target.value)} className={field}><option>Private</option><option>Public</option><option>Charter</option><option>International</option></select></div>
              </div>}

              {step === 3 && <fieldset className="space-y-3"><legend className="text-sm font-semibold text-gray-800 mb-1">School admin (gets the login)</legend>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div><label className={label} htmlFor="w-admin">Name *</label>
                    <input id="w-admin" data-testid="wizard-admin-name" value={f.adminName} onChange={e => set('adminName', e.target.value)} className={field} /></div>
                  <div><label className={label} htmlFor="w-email">Email * (login)</label>
                    <input id="w-email" data-testid="wizard-email" type="email" value={f.email} onChange={e => set('email', e.target.value)} placeholder="admin@school.in" className={field} /></div>
                  <div><label className={label} htmlFor="w-phone">WhatsApp mobile *</label>
                    <input id="w-phone" data-testid="wizard-phone" inputMode="numeric" value={f.mobile} onChange={e => set('mobile', sanitizeMobileTyping(e.target.value))} placeholder="98765 43210" className={field} /></div>
                </div>
              </fieldset>}

              {STEP_SECTIONS[step] && <SchoolDetailsFields value={d} onChange={setDetails} sections={STEP_SECTIONS[step]} owners={owners} />}

              {step === PLAN_STEP && <>
                <div><span className={label}>Plan *</span>
                  {!plans ? <p className="text-sm text-muted-foreground">Loading plans…</p> : (
                    <div className="grid sm:grid-cols-2 gap-2" role="radiogroup">
                      {plans.filter(p => !p.retired).map(p => (
                        <button key={p.tier} type="button" role="radio" aria-checked={f.tier === p.tier} data-testid={`wizard-plan-${p.tier}`} onClick={() => set('tier', p.tier as Form['tier'])}
                          className={`text-left rounded-lg border p-3 ${f.tier === p.tier ? 'border-purple-600 ring-2 ring-purple-200' : 'border-gray-200 hover:border-gray-300'}`}>
                          <span className="font-semibold text-gray-900">{p.name}</span>
                          <span className="block text-xs text-muted-foreground">{p.yearly != null ? `${inr(p.yearly)} / year` : 'No yearly price'}{p.monthly != null ? ` · ${inr(p.monthly)} / month` : ''}{p.staffLimit != null ? ` · ${p.staffLimit} staff logins` : ' · unlimited staff'}</span>
                        </button>
                      ))}
                      <button type="button" role="radio" aria-checked={f.tier === 'none'} data-testid="wizard-plan-none" onClick={() => set('tier', 'none')}
                        className={`text-left rounded-lg border p-3 ${f.tier === 'none' ? 'border-purple-600 ring-2 ring-purple-200' : 'border-gray-200 hover:border-gray-300'}`}>
                        <span className="font-semibold text-gray-900">No plan yet</span>
                        <span className="block text-xs text-muted-foreground">Create the account now, set the plan later</span>
                      </button>
                    </div>
                  )}</div>
                {staffOver && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="wizard-staff-warning">
                  About {d.approxStaff} staff, but {plan?.name} allows {plan?.staffLimit} staff logins. Consider a bigger plan.</p>}
                {paidPlan && (
                  <div><label className={label} htmlFor="w-period">Billing</label>
                    <select id="w-period" data-testid="wizard-period" value={f.period} onChange={e => set('period', e.target.value as Form['period'])} className={field}>
                      <option value="yearly">Yearly — paid now, before the plan starts</option>
                      <option value="monthly">Monthly — billed at the end of each month</option>
                    </select></div>
                )}
              </>}

              {step === PRICE_STEP && (!paidPlan ? <p className="text-sm text-gray-600">No plan: nothing to pay. You can set the plan later on the school’s page.</p> : <>
                <div><span className={label}>Discount</span>
                  <div className="flex flex-wrap gap-2">
                    {([['none', 'No discount'], ['percent', '% off'], ['amount', '₹ off']] as const).map(([k, l]) => (
                      <button key={k} type="button" data-testid={`wizard-discount-${k}`} aria-pressed={f.discountType === k} onClick={() => set('discountType', k)}
                        className={`px-3 py-1.5 rounded-lg text-sm border ${f.discountType === k ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{l}</button>
                    ))}
                  </div></div>
                {f.discountType !== 'none' && <>
                  <div className="grid grid-cols-[8rem_1fr] gap-3">
                    <div><label className={label} htmlFor="w-dv">{f.discountType === 'percent' ? 'Percent' : 'Amount (₹)'}</label>
                      <input id="w-dv" data-testid="wizard-discount-value" type="number" min={0} step="0.01" value={f.discountValue} onChange={e => set('discountValue', e.target.value)} className={field} /></div>
                    <div><label className={label} htmlFor="w-dr">Reason * <span className="text-xs font-normal text-muted-foreground">(on the invoice)</span></label>
                      <input id="w-dr" data-testid="wizard-discount-reason" maxLength={200} value={f.discountReason} onChange={e => set('discountReason', e.target.value)} placeholder="e.g. Launch offer" className={field} /></div>
                  </div>
                  <label className="flex items-start gap-2 text-sm text-gray-700">
                    <input type="checkbox" data-testid="wizard-discount-renews" checked={f.discountRenews} onChange={e => set('discountRenews', e.target.checked)} className="mt-0.5" />
                    <span>Keep this price at renewal too <span className="block text-xs text-muted-foreground">Off: the renewal is billed at the list price of that time (first term only).</span></span>
                  </label>
                </>}
                <p className="text-xs text-muted-foreground">Full payment only. If the school pays in parts offline, record each part in Billing — the plan starts when it is fully paid.</p>
              </>)}

              {step === REVIEW_STEP && (
                <div className="space-y-3" data-testid="wizard-review">
                  <dl className="grid grid-cols-[9rem_1fr] gap-y-1 text-sm">
                    <dt className="text-gray-500">School</dt><dd>{f.name} · {d.board}, {d.medium} · classes {d.classesFrom}–{d.classesTo}</dd>
                    <dt className="text-gray-500">Invoice to</dt><dd>{d.legalName}, {d.address}, {d.city} {d.pin} · {stateName(d.stateCode)}{d.gstin ? ` · GSTIN ${d.gstin}` : ''}</dd>
                    <dt className="text-gray-500">Admin</dt><dd>{f.adminName} · {f.email} · +91 {normalizeIndianMobile(f.mobile)}</dd>
                    {d.accountant.name && <><dt className="text-gray-500">Accountant</dt><dd>{d.accountant.name}{d.accountant.mobile ? ` · ${d.accountant.mobile}` : ''}</dd></>}
                    <dt className="text-gray-500">Academic year</dt><dd>starts in {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(d.academicStartMonth) - 1]}</dd>
                  </dl>
                  {payNow ? <>
                    <p className="text-sm font-medium text-gray-800">The admin{d.accountant.mobile ? ' and the accountant receive' : ' receives'} on WhatsApp:</p>
                    <div className="rounded-lg bg-[#e7fbe0] border border-[#cdeec2] p-3 text-sm text-gray-800 max-w-sm" data-testid="wizard-wa-preview">
                      Hello {f.name}, your WeLearnYouLearn bill for Plan · {plan?.name} is ready. Please pay <strong>{inr(quote?.total ?? 0)}</strong> to activate your account. Tap Pay now — UPI, cards or net banking.
                      <span className="mt-2 block text-center rounded-md bg-white/70 py-1 font-semibold text-[#027eb5]">Pay now</span>
                    </div>
                    <p className="text-xs text-muted-foreground">…and the same by email. The school accepts our Terms on the payment page. Once paid: the tax invoice (PDF), then the welcome with the setup checklist, then the admin’s login details and the website link — automatically.</p>
                  </> : <p className="text-sm text-gray-700">{paidPlan && f.period === 'monthly' ? 'Monthly plan: nothing to pay now — the plan fee is on each monthly bill.' : paidPlan ? 'Complimentary (100% off): nothing to pay — the plan is active at once.' : 'No plan yet.'} The admin’s login details are emailed now.</p>}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                {step > 0 && <button type="button" data-testid="wizard-back" onClick={() => { setError(''); setStep(s => s - 1) }} className="px-4 border border-gray-200 text-gray-600 py-2.5 rounded-lg text-sm hover:bg-gray-50">Back</button>}
                {step < REVIEW_STEP
                  ? <button type="button" data-testid="wizard-next" onClick={next} className="ml-auto px-5 bg-primary hover:bg-primary/90 text-white py-2.5 rounded-lg text-sm font-medium">Next</button>
                  : <button type="button" data-testid="wizard-send" onClick={send} disabled={busy} className="ml-auto px-5 bg-[#245b46] hover:bg-[#1d4a39] text-white py-2.5 rounded-lg text-sm font-semibold disabled:opacity-60">
                      {busy ? 'Creating…' : payNow ? `Create school & send payment link (${inr(quote?.total ?? 0)})` : 'Create school'}
                    </button>}
              </div>
            </div>

            <aside className="border-t md:border-t-0 md:border-l border-gray-100 bg-gray-50 px-5 py-5 text-sm space-y-2" data-testid="wizard-summary">
              <p className="font-semibold text-gray-800">Summary</p>
              <p className="text-gray-600">{f.name || 'New school'}{d.city ? ` · ${d.city}` : ''}</p>
              {paidPlan && plan && listPrice != null && quote ? <div className="space-y-1 tabular-nums">
                <div className="flex justify-between"><span className="text-gray-500">{plan.name}, {f.period}</span><span>{inr(listPrice)}</span></div>
                {quote.discount > 0 && <div className="flex justify-between text-green-700"><span>Discount</span><span>−{inr(quote.discount)}</span></div>}
                <div className="flex justify-between"><span className="text-gray-500">GST 18%</span><span>{inr(quote.gst)}</span></div>
                <div className="flex justify-between font-semibold border-t border-gray-200 pt-1" data-testid="wizard-total"><span>{payNow ? 'To pay now' : 'Total'}</span><span>{inr(payNow ? quote.total : 0)}</span></div>
                {quote.discount > 0 && <p className="text-xs text-gray-500">{f.discountRenews ? 'Same price at renewal' : 'Renews at list price'}</p>}
              </div> : <p className="text-xs text-gray-500">Choose a plan to see the price.</p>}
            </aside>
          </div>
        )}
      </div>
    </div>
  )
}

// After "send": follows the payment live (every 5 s) until the plan is active.
function LiveStatus({ schoolId, total, onClose }: { schoolId: number; total: number; onClose: () => void }) {
  const [s, setS] = useState<OnboardingStatus | null>(null)
  const [started] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null)
  const [copied, setCopied] = useState(false)
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/platform/schools/${schoolId}/onboarding`, { cache: 'no-store' })
      if (r.ok) setS(((await r.json()) as { status: OnboardingStatus | null }).status)
    } catch { /* next tick */ }
  }, [schoolId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first read, then poll
    void load()
    const t = setInterval(() => { setNow(Date.now()); if (!s?.active || !s.receiptMessage) void load() }, 5000)
    return () => clearInterval(t)
  }, [load, s?.active, s?.receiptMessage])

  async function resend() {
    if (!s) return
    setMsg(null)
    const r = await fetch(`/api/platform/billing/${s.billId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'send_link' }) })
    const d = await r.json().catch(() => ({})) as { error?: string; whatsapp?: string; email?: boolean }
    setMsg(r.ok ? { text: `Sent again — WhatsApp: ${d.whatsapp === 'sent' ? 'sent' : d.whatsapp === 'queued' ? 'not connected yet (email only)' : d.whatsapp}, email: ${d.email ? 'sent' : 'not sent'}.`, error: false } : { text: d.error ?? 'Could not send', error: true })
    void load()
  }
  async function copy() {
    if (!s?.payUrl) return
    try { await navigator.clipboard.writeText(s.payUrl); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { setMsg({ text: 'Copy failed — select the link.', error: true }) }
  }

  const secs = Math.floor((now - started) / 1000)
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
  const wa = s?.linkMessage?.status
  const waLabel = !s?.linkMessage ? 'Not sent' : wa === 'read' ? 'Read' : wa === 'delivered' ? 'Delivered' : wa === 'sent' ? 'Sent' : wa === 'queued' ? 'WhatsApp not connected — email only' : `Failed${s.linkMessage.failureReason ? ` (${s.linkMessage.failureReason})` : ''}`
  const steps: { key: string; label: string; done: boolean; detail?: string }[] = [
    { key: 'link', label: 'Payment link sent', done: !!s?.linkSentAt || !!s?.linkMessage, detail: `WhatsApp: ${waLabel} · email sent` },
    { key: 'opened', label: 'School started paying', done: !!s?.lastAttempt || !!s?.active, detail: s?.lastAttempt ? `last attempt: ${s.lastAttempt.status === 'created' ? 'in progress / not completed' : s.lastAttempt.status}` : undefined },
    { key: 'paid', label: 'Paid — verified with Cashfree', done: !!s?.active },
    { key: 'active', label: 'Plan active · tax invoice issued', done: !!s?.active && !s.isRequest, detail: s?.active && !s.isRequest ? s.number ?? undefined : undefined },
    { key: 'sent', label: 'Invoice sent, then welcome + checklist + login details (WhatsApp and email)', done: !!s?.active && !!s.welcomeSent },
  ]
  return (
    <div className="px-6 py-6 space-y-4" data-testid="wizard-live">
      <div className={`rounded-xl border p-4 ${s?.active ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`} data-testid="wizard-live-banner">
        {s?.active
          ? <p className="font-semibold text-green-800">Paid and verified. The plan is active and the school has its invoice and login details.</p>
          : <p className="font-semibold text-amber-800">Waiting for payment of {inr(total)}… <span className="tabular-nums font-normal" data-testid="wizard-live-clock">{clock}</span></p>}
        {!s?.active && <p className="text-xs text-amber-800 mt-1">This turns green within seconds of payment. You can close it — the school stays “awaiting payment” and the link keeps working.</p>}
      </div>
      <ol className="space-y-2">
        {steps.map(x => (
          <li key={x.key} className="flex items-start gap-2 text-sm" data-testid={`wizard-live-${x.key}`} data-done={x.done}>
            <span className={`mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-xs ${x.done ? 'bg-green-600 text-white' : 'border border-gray-300 text-gray-400'}`}>{x.done ? '✓' : ''}</span>
            <span><span className={x.done ? 'text-gray-900' : 'text-gray-500'}>{x.label}</span>{x.detail && <span className="block text-xs text-gray-500">{x.detail}</span>}</span>
          </li>
        ))}
      </ol>
      {msg && <p className={`text-xs ${msg.error ? 'text-red-700' : 'text-green-700'}`} role={msg.error ? 'alert' : 'status'}>{msg.text}</p>}
      <div className="flex flex-wrap gap-2">
        {!s?.active && <button onClick={resend} data-testid="wizard-live-resend" className="px-3 py-1.5 rounded-lg text-xs border border-gray-300 text-gray-700 hover:bg-gray-50">Send link again</button>}
        {!s?.active && s?.payUrl && <button onClick={copy} data-testid="wizard-live-copy" className="px-3 py-1.5 rounded-lg text-xs border border-gray-300 text-gray-700 hover:bg-gray-50">{copied ? 'Copied' : 'Copy pay link'}</button>}
        {!s?.active && <Link href="/platform-admin/billing" className="px-3 py-1.5 rounded-lg text-xs border border-gray-300 text-gray-700 hover:bg-gray-50">Paid offline? Record it in Billing</Link>}
        {s?.invoiceUrl && <a href={s.invoiceUrl} target="_blank" rel="noreferrer" data-testid="wizard-live-invoice" className="px-3 py-1.5 rounded-lg text-xs border border-gray-300 text-gray-700 hover:bg-gray-50">{s.isRequest ? 'View payment request (PDF)' : 'View tax invoice (PDF)'}</a>}
        <button onClick={onClose} data-testid="wizard-live-close" className="ml-auto px-4 py-1.5 rounded-lg text-sm bg-gray-900 text-white hover:bg-gray-800">{s?.active ? 'Done' : 'Close — keep waiting in the background'}</button>
      </div>
    </div>
  )
}
