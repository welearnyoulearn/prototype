'use client'

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { BOARDS } from '@/lib/schoolDetails'
import { INDIAN_STATES } from '@/lib/gst'
import { sanitizeMobileTyping } from '@/lib/phone'
import { priceQuote, type QuotePlan } from '@/lib/sales/calc'
import { QUOTE_TERMS, TERM_INFO, type QuoteTerm, type SalesSettings } from '@/lib/sales/settings'
import type { Quote } from '@/lib/sales/quotes'
import QuoteSummary from './QuoteSummary'

// The quote builder (#597): who the quote is for, then the plan, term, staff, extras and discount, with the price worked
// out as you type. The server prices it again when it is saved.

type Config = { settings: SalesSettings; plans: QuotePlan[] }
type Form = {
  schoolName: string; contactName: string; contactPhone: string; contactEmail: string; city: string; stateCode: string; board: string
  approxStudents: string; notes: string
  tier: QuotePlan['tier'] | ''; term: QuoteTerm; staff: string; addons: Record<string, string>; oneTime: Record<string, string>; discountPct: string
}
const fromQuote = (q?: Quote): Form => ({
  schoolName: q?.schoolName ?? '', contactName: q?.contactName ?? '', contactPhone: q?.contactPhone ?? '', contactEmail: q?.contactEmail ?? '',
  city: q?.city ?? '', stateCode: q?.stateCode ?? '', board: q?.board ?? '', approxStudents: q?.approxStudents ? String(q.approxStudents) : '', notes: q?.notes ?? '',
  tier: q?.tier ?? '', term: q?.term ?? 'yearly', staff: String(q?.input.staff ?? 5),
  addons: Object.fromEntries(Object.entries(q?.input.addons ?? {}).map(([k, v]) => [k, String(v)])),
  oneTime: Object.fromEntries(Object.entries(q?.input.oneTime ?? {}).map(([k, v]) => [k, String(v)])),
  discountPct: String(q?.input.discountPct ?? 0),
})
const n = (v: string | undefined) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0 }
const select = 'mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm'

export default function QuoteForm({ quote, onSaved, onCancel }: { quote?: Quote; onSaved: (q: Quote) => void; onCancel: () => void }) {
  const [config, setConfig] = useState<Config | null>(null)
  const [f, setF] = useState<Form>(() => fromQuote(quote))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF(p => ({ ...p, [k]: v })); setError('') }

  useEffect(() => {
    let live = true
    fetch('/api/platform/sales/config', { cache: 'no-store' }).then(async r => { if (!r.ok) throw new Error(); const c = await r.json() as Config; if (live) setConfig(c) })
      .catch(() => { if (live) setError('Could not load prices. Refresh to try again.') })
    return () => { live = false }
  }, [])

  const input = useMemo(() => f.tier ? {
    tier: f.tier, term: f.term, staff: Math.max(1, Math.round(n(f.staff))),
    addons: Object.fromEntries(Object.entries(f.addons).map(([k, v]) => [k, Math.round(n(v))])),
    oneTime: Object.fromEntries(Object.entries(f.oneTime).map(([k, v]) => [k, Math.round(n(v))])),
    discountPct: Math.round(n(f.discountPct) * 100) / 100,
  } : null, [f])
  const plan = config?.plans.find(p => p.tier === f.tier)
  const totals = config && plan && input ? priceQuote(config.settings, plan, input) : null

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!input) return setError('Choose a plan')
    setBusy(true); setError('')
    try {
      const res = await fetch(quote ? `/api/platform/sales/quotes/${quote.id}` : '/api/platform/sales/quotes', {
        method: quote ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName: f.schoolName, contactName: f.contactName, contactPhone: f.contactPhone, contactEmail: f.contactEmail, city: f.city,
          stateCode: f.stateCode, board: f.board, approxStudents: n(f.approxStudents) ? Math.round(n(f.approxStudents)) : null, notes: f.notes, input,
        }),
      })
      const d = await res.json().catch(() => ({})) as Quote & { error?: string }
      if (!res.ok || !d.id) throw new Error(d.error ?? 'Could not save the quote')
      onSaved(d)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the quote') } finally { setBusy(false) }
  }

  const s = config?.settings
  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-[1fr_22rem]" data-testid="quote-form">
      <div className="space-y-5">
        {error && <p role="alert" data-testid="quote-form-error" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <fieldset className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold text-gray-800">School</legend>
          <label className="block text-sm">School name *<Input required className="mt-1" value={f.schoolName} onChange={e => set('schoolName', e.target.value)} data-testid="quote-school" /></label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">City<Input className="mt-1" value={f.city} onChange={e => set('city', e.target.value)} data-testid="quote-city" /></label>
            <label className="block text-sm">State<select className={select} value={f.stateCode} onChange={e => set('stateCode', e.target.value)} data-testid="quote-state">
              <option value="">Choose</option>{INDIAN_STATES.map(st => <option key={st.code} value={st.code}>{st.name}</option>)}</select></label>
            <label className="block text-sm">Board<select className={select} value={f.board} onChange={e => set('board', e.target.value)} data-testid="quote-board">
              <option value="">Choose</option>{BOARDS.map(b => <option key={b}>{b}</option>)}</select></label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">Contact name<Input className="mt-1" value={f.contactName} onChange={e => set('contactName', e.target.value)} data-testid="quote-contact" /></label>
            <label className="block text-sm">Mobile (WhatsApp)<Input inputMode="numeric" className="mt-1" placeholder="98765 43210" value={f.contactPhone} onChange={e => set('contactPhone', sanitizeMobileTyping(e.target.value))} data-testid="quote-phone" /></label>
            <label className="block text-sm">Email<Input type="email" className="mt-1" value={f.contactEmail} onChange={e => set('contactEmail', e.target.value)} data-testid="quote-email" /></label>
          </div>
          <label className="block text-sm sm:w-1/3">About how many students<Input inputMode="numeric" className="mt-1" value={f.approxStudents} onChange={e => set('approxStudents', e.target.value.replace(/\D/g, ''))} data-testid="quote-students" /></label>
        </fieldset>

        <fieldset className="space-y-4 rounded-xl border border-gray-200 bg-white p-5">
          <legend className="px-1 text-sm font-semibold text-gray-800">Price</legend>
          {!config ? !error && <p className="text-sm text-gray-500">Loading prices…</p> : <>
            <div><span className="text-sm">Plan *</span>
              <div className="mt-1 grid gap-2 sm:grid-cols-3" role="radiogroup">{config.plans.map(p => (
                <button key={p.tier} type="button" role="radio" aria-checked={f.tier === p.tier} onClick={() => set('tier', p.tier)} data-testid={`quote-plan-${p.tier}`}
                  className={`rounded-lg border p-3 text-left text-sm ${f.tier === p.tier ? 'border-purple-600 ring-2 ring-purple-200' : 'border-gray-200 hover:border-gray-300'}`}>
                  <span className="font-semibold text-gray-900">{p.name}</span>
                  <span className="block text-xs text-gray-500">₹{p.monthly.toLocaleString('en-IN')} a month · ₹{p.yearly.toLocaleString('en-IN')} a year</span>
                  <span className="block text-xs text-gray-500">{p.staffLimit == null ? 'Unlimited staff logins' : `${p.staffLimit} staff logins`}</span>
                </button>))}</div>
            </div>
            <div><span className="text-sm">Pays</span>
              <div className="mt-1 flex flex-wrap gap-2">{QUOTE_TERMS.map(t => (
                <Button key={t} type="button" size="sm" variant={f.term === t ? 'default' : 'outline'} onClick={() => set('term', t)} data-testid={`quote-term-${t}`}>
                  {TERM_INFO[t].label}{t === 'three' && s?.threeYearPct ? ` (−${s.threeYearPct}%)` : t === 'yearly' && s?.yearlyPct ? ` (−${s.yearlyPct}%)` : ''}
                </Button>))}</div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">Staff logins needed<Input inputMode="numeric" className="mt-1" value={f.staff} onChange={e => set('staff', e.target.value.replace(/\D/g, ''))} data-testid="quote-staff" /></label>
              <label className="block text-sm">Special discount %<Input inputMode="decimal" className="mt-1" value={f.discountPct} onChange={e => set('discountPct', e.target.value.replace(/[^\d.]/g, ''))} data-testid="quote-discount" />
                <span className="mt-1 block text-xs text-gray-500">Up to {s!.approvalAbovePct}% without approval; {s!.maxDiscountPct}% at most.</span></label>
            </div>
            {s!.addons.filter(a => a.id !== 'staff' && plan && a.availableIn.includes(plan.tier) && !a.includedIn.includes(plan.tier)).map(a => (
              <label key={a.id} className="block text-sm sm:w-1/2">{a.name} ({a.unit}): packs
                <Input inputMode="numeric" className="mt-1" value={f.addons[a.id] ?? ''} placeholder="0" data-testid={`quote-addon-${a.id}`}
                  onChange={e => set('addons', { ...f.addons, [a.id]: e.target.value.replace(/\D/g, '') })} /></label>))}
            {s!.oneTime.length > 0 && <div><span className="text-sm">One-time charges</span>
              <div className="mt-1 space-y-2">{s!.oneTime.map(c => c.perUnit ? (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <Input inputMode="numeric" className="w-20" value={f.oneTime[c.id] ?? ''} placeholder="0" data-testid={`quote-once-${c.id}`}
                    onChange={e => set('oneTime', { ...f.oneTime, [c.id]: e.target.value.replace(/\D/g, '') })} />
                  {c.name} ({c.unit || 'each'}, ₹{c.price.toLocaleString('en-IN')})</label>
              ) : (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={n(f.oneTime[c.id]) > 0} data-testid={`quote-once-${c.id}`}
                    onChange={e => set('oneTime', { ...f.oneTime, [c.id]: e.target.checked ? '1' : '0' })} />
                  {c.name}{c.unit ? ` (${c.unit})` : ''}: {c.price ? `₹${c.price.toLocaleString('en-IN')}` : 'free'}</label>
              ))}</div></div>}
          </>}
        </fieldset>

        <label className="block text-sm">Notes for the team (not on the quote)<Textarea rows={3} maxLength={2000} className="mt-1" value={f.notes} onChange={e => set('notes', e.target.value)} data-testid="quote-notes" /></label>
      </div>

      <aside className="h-fit space-y-4 rounded-xl border border-gray-200 bg-white p-5 lg:sticky lg:top-4">
        <h2 className="font-semibold text-gray-900">Quote</h2>
        {totals ? <>
          <QuoteSummary t={totals} />
          {totals.overMax && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">The highest discount is {s!.maxDiscountPct}%.</p>}
          {!totals.overMax && totals.needsApproval && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="quote-needs-approval">A sales manager approves this discount before you send the quote.</p>}
        </> : <p className="text-sm text-gray-500">Choose a plan to see the price.</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || !totals || totals.overMax} data-testid="quote-save">{quote ? 'Save changes' : 'Save quote'}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel} data-testid="quote-cancel">Cancel</Button>
        </div>
      </aside>
    </form>
  )
}
