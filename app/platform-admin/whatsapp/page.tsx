'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { currentMonthIST, fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'
import WaDashboardView, { MonthPicker } from '@/components/whatsapp/WaDashboardView'
import { BalanceState, CategoryBreakdown, DailyBars, WaVizStyle } from '@/components/whatsapp/charts'
import type { WaAlertState, WaCategory, WaDashboard, WaPlatformResponse, WaRechargeRow, WaSchoolRow } from '@/lib/whatsappTypes'
import TemplatesPanel from './TemplatesPanel'

// Platform Admin → WhatsApp: every school's prepaid credit, what each category cost us against what we
// billed, and the tools to credit a recharge. Schools recharge online; a recharge (or a correction) lands
// here as a ledger entry and clears any negative balance first.

type StateFilter = 'all' | WaAlertState
type PageTab = 'overview' | 'schools' | 'recharges' | 'settings' | 'templates'
const PAGE_TABS: { key: PageTab; label: string; help: string }[] = [
  { key: 'overview', label: 'Overview', help: 'This month across all schools: what we billed, what Meta cost us, credit we hold, and what schools owe.' },
  { key: 'schools', label: 'Schools', help: 'Every school\'s credit balance. Open a school to see its usage, add credit, or turn WhatsApp on or off for it.' },
  { key: 'recharges', label: 'Recharges', help: 'Online recharges paid by schools through Cashfree, and the 5% fee WLYL kept.' },
  { key: 'settings', label: 'Settings', help: 'The prices: what each type of message costs, the free credit each plan gets every month, and the fee on recharges.' },
  { key: 'templates', label: 'Templates', help: 'The ready-made messages schools can send. Each is approved by Meta once; Meta also decides its type (Utility or Marketing), which sets its price.' },
]
type SortKey = 'attention' | 'name' | 'balance' | 'messages' | 'spent'
const field = 'block mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white'
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const tierName = (t: string | null) => (!t || t === 'none' ? 'No plan' : t.charAt(0).toUpperCase() + t.slice(1))
const dateIN = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const PAGE = 50

function Tile({ label, value, sub, testId, tone }: { label: string; value: string; sub?: string; testId: string; tone?: 'crit' }) {
  return (
    <div className="wa-card p-4" data-testid={testId}>
      <p className="text-xs" style={{ color: 'var(--wa-muted)' }}>{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: tone === 'crit' ? 'var(--wa-crit)' : 'var(--wa-ink)' }}>{value}</p>
      {sub && <p className="mt-0.5 text-xs" style={{ color: 'var(--wa-ink-2)' }}>{sub}</p>}
    </div>
  )
}

// The tab can be opened directly (?tab=settings, e.g. from Plans & Pricing). Reading it with
// useSearchParams inside Suspense keeps the server render and the browser render the same.
export default function PlatformWhatsAppPage() {
  return <Suspense fallback={null}><WhatsAppPage /></Suspense>
}

function WhatsAppPage() {
  const params = useSearchParams()
  const [month, setMonth] = useState(currentMonthIST)
  const [data, setData] = useState<WaPlatformResponse | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<StateFilter>('all')
  const [sort, setSort] = useState<SortKey>('attention')
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<WaSchoolRow | null>(null)
  const [tab, setTab] = useState<PageTab>(() => {
    const t = params.get('tab')
    return PAGE_TABS.some(x => x.key === t) ? t as PageTab : 'overview'
  })

  const load = useCallback(async () => {
    setError('')
    try { setData(await fetchJSON<WaPlatformResponse>(`/api/platform/whatsapp?month=${month}`)) }
    catch (e) { console.error('[whatsapp] overview', e); setError(errMsg(e)) }
  }, [month])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / month change
  useEffect(() => { load() }, [load])

  const rows = useMemo(() => {
    if (!data) return []
    const q = search.trim().toLowerCase()
    const order: Record<WaAlertState, number> = { negative: 0, low: 1, ok: 2 }
    return data.schools
      .filter(s => !s.deactivated || s.messages > 0 || s.balance !== 0)
      .filter(s => filter === 'all' || s.alertState === filter)
      .filter(s => !q || s.schoolName.toLowerCase().includes(q) || (s.schoolCode ?? '').toLowerCase().includes(q))
      .sort((a, b) => {
        switch (sort) {
          case 'name': return a.schoolName.localeCompare(b.schoolName)
          case 'balance': return a.balance - b.balance
          case 'messages': return b.messages - a.messages
          case 'spent': return b.spent - a.spent
          default: return order[a.alertState] - order[b.alertState] || a.balance - b.balance
        }
      })
  }, [data, search, filter, sort])

  return (
    <div className="wa-viz mx-auto max-w-6xl space-y-4 p-4" data-testid="platform-whatsapp">
      <WaVizStyle />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">WhatsApp credits</h1>
          <p className="text-sm text-muted-foreground">Prepaid credit per school, what each message type cost us, and what we billed.</p>
        </div>
        <div className="flex items-center gap-2">
          {(tab === 'overview' || tab === 'schools' || tab === 'recharges') && <MonthPicker month={month} onChange={m => { setMonth(m); setLimit(PAGE) }} testId="pwa-month" />}
        </div>
      </div>

      <div role="tablist" aria-label="WhatsApp" className="flex flex-wrap gap-1 border-b border-gray-200">
        {PAGE_TABS.map(x => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)} data-testid={`pwa-tab-${x.key}`}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === x.key ? 'border-gray-900 font-semibold text-gray-900' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>{x.label}</button>
        ))}
      </div>
      <p className="text-sm text-gray-600" data-testid="pwa-tab-help">{PAGE_TABS.find(x => x.key === tab)!.help}</p>

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="pwa-error">
          Couldn&apos;t load WhatsApp credits. <span className="text-xs">({error})</span>{' '}
          <button data-testid="pwa-retry" onClick={load} className="font-medium underline">Try again</button>
        </p>
      )}
      {!data && !error && <div className="space-y-3" data-testid="pwa-loading"><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /><Skeleton className="h-64 w-full" /></div>}

      {data && (
        <>
          {tab === 'settings' && <RatesPanel data={data} onSaved={load} />}
          {tab === 'templates' && <TemplatesPanel />}
          {tab === 'recharges' && <RechargesPanel data={data.recharges} onChanged={load} />}

          {tab === 'overview' && <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile testId="pwa-tile-billed" label="Billed to schools" value={inr(data.totals.spent)} sub={`${data.totals.messages.toLocaleString('en-IN')} messages`} />
            <Tile testId="pwa-tile-cost" label="Our Meta cost" value={inr(data.totals.ourCost)} sub="at your prices in Settings" />
            <Tile testId="pwa-tile-margin" label="WLYL earnings" value={inr(Math.round((data.totals.margin + data.recharges.fee) * 100) / 100)}
              sub={`${inr(data.totals.margin)} on messages + ${inr(data.recharges.fee)} recharge fees · before Cashfree fees`} />
            <Tile testId="pwa-tile-credit" label="Paid credit held" value={inr(data.totals.credit)} sub={`owed to schools as service · + ${inr(data.totals.planCredit)} free plan credit (expires)`} />
            <Tile testId="pwa-tile-owed" label="Owed by schools" value={inr(data.totals.owed)} tone={data.totals.owed > 0 ? 'crit' : undefined}
              sub={`${data.totals.negativeSchools} out of credit · ${data.totals.lowSchools} running low`} />
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-5">
            <div className="lg:col-span-3"><DailyBars data={data.daily} title="Messages per day, all schools" testId="pwa-daily" /></div>
            <div className="lg:col-span-2"><CategoryBreakdown testId="pwa-categories" showCost
              rows={data.byCategory.map(c => ({ ...c, price: data.rates[c.category].price }))} /></div>
          </div>

          </>}

          {tab === 'schools' && <div className="wa-card p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <p className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>Schools</p>
              <div className="flex flex-wrap items-center gap-2">
                <input value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE) }} placeholder="Search school or code" aria-label="Search schools"
                  data-testid="pwa-search" className="w-52 rounded-lg border border-gray-300 px-3 py-1.5 text-sm" />
                <select value={filter} onChange={e => { setFilter(e.target.value as StateFilter); setLimit(PAGE) }} aria-label="Filter by balance"
                  data-testid="pwa-filter" className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
                  <option value="all">All balances</option><option value="negative">Out of credit</option><option value="low">Running low</option><option value="ok">Healthy</option>
                </select>
                <select value={sort} onChange={e => setSort(e.target.value as SortKey)} aria-label="Sort schools" data-testid="pwa-sort"
                  className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
                  <option value="attention">Needs attention first</option><option value="balance">Lowest balance</option>
                  <option value="spent">Most billed</option><option value="messages">Most messages</option><option value="name">Name</option>
                </select>
              </div>
            </div>

            {rows.length === 0 ? (
              <p className="py-10 text-center text-sm" style={{ color: 'var(--wa-muted)' }} data-testid="pwa-empty">No schools match.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm" data-testid="pwa-schools">
                  <thead><tr className="text-xs" style={{ color: 'var(--wa-muted)' }}>
                    <th className="py-2 font-medium">School</th><th className="py-2 font-medium">Plan</th>
                    <th className="py-2 text-right font-medium">Balance</th><th className="py-2 font-medium pl-4">Status</th>
                    <th className="py-2 text-right font-medium">Messages</th><th className="py-2 text-right font-medium">Billed</th>
                    <th className="py-2 font-medium pl-4">Last recharge</th><th className="py-2" /></tr></thead>
                  <tbody>{rows.slice(0, limit).map(s => (
                    <tr key={s.schoolId} style={{ borderTop: '1px solid var(--wa-grid)', color: 'var(--wa-ink)' }} data-testid={`pwa-school-${s.schoolId}`}>
                      <td className="py-2.5">{s.schoolName}{s.deactivated && <span className="ml-1.5 text-xs" style={{ color: 'var(--wa-muted)' }}>(inactive)</span>}</td>
                      <td className="py-2.5">{tierName(s.tier)}</td>
                      <td className="py-2.5 text-right tabular-nums font-medium" style={{ color: s.balance < 0 ? 'var(--wa-crit)' : undefined }}>{s.balance < 0 ? '−' : ''}{inr(Math.abs(s.balance))}</td>
                      <td className="py-2.5 pl-4"><BalanceState state={s.alertState} testId={`pwa-state-${s.schoolId}`} /></td>
                      <td className="py-2.5 text-right tabular-nums">{s.messages.toLocaleString('en-IN')}</td>
                      <td className="py-2.5 text-right tabular-nums">{inr(s.spent)}</td>
                      <td className="py-2.5 pl-4" style={{ color: 'var(--wa-ink-2)' }}>{s.lastRechargeAt ? dateIN(s.lastRechargeAt) : '—'}</td>
                      <td className="py-2.5 text-right"><button type="button" onClick={() => setOpen(s)} data-testid={`pwa-open-${s.schoolId}`}
                        className="rounded-md border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50">Open</button></td>
                    </tr>))}</tbody>
                </table>
                {rows.length > limit && (
                  <button type="button" onClick={() => setLimit(l => l + PAGE)} data-testid="pwa-more" className="mt-3 text-sm font-medium text-gray-700 underline">
                    Show more ({rows.length - limit} left)
                  </button>
                )}
              </div>
            )}
          </div>}
        </>
      )}

      <Sheet open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl" data-testid="pwa-drawer">
          {open && <SchoolDrawer school={open} initialMonth={month} onChanged={load} />}
        </SheetContent>
      </Sheet>
    </div>
  )
}

// ── One school: the same dashboard the school sees, plus the recharge / correction form ──────────────────

function SchoolDrawer({ school, initialMonth, onChanged }: { school: WaSchoolRow; initialMonth: string; onChanged: () => void }) {
  const [month, setMonth] = useState(initialMonth)
  const [data, setData] = useState<(WaDashboard & { schoolName: string; tier: string | null }) | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try { setData(await fetchJSON(`/api/platform/whatsapp/${school.schoolId}?month=${month}`)) }
    catch (e) { console.error('[whatsapp] school', e); setError(errMsg(e)) }
  }, [school.schoolId, month])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open / month change
  useEffect(() => { load() }, [load])

  return (
    <>
      <SheetHeader>
        <SheetTitle>{school.schoolName}</SheetTitle>
        <SheetDescription>{tierName(school.tier)} plan · WhatsApp credit</SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-8">
        {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="pwa-drawer-error">{error}</p>}
        {!data && !error && <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-40 w-full" /></div>}
        {data && (
          <WaDashboardView data={data} month={month} onMonthChange={setMonth} testId="pwa-school-view"
            actions={<>
              <AddCreditForm schoolId={school.schoolId} balance={data.balance} onDone={() => { load(); onChanged() }} />
              <WhatsAppSwitch schoolId={school.schoolId} on={data.inPlan} onDone={() => { load(); onChanged() }} />
              <ClosurePanel schoolId={school.schoolId} onDone={() => { load(); onChanged() }} />
            </>} />
        )}
      </div>
    </>
  )
}

function AddCreditForm({ schoolId, balance, onDone }: { schoolId: number; balance: number; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<'topup' | 'adjustment'>('topup')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const value = Number(amount)
  const valid = Number.isFinite(value) && value !== 0 && (type === 'adjustment' ? note.trim().length >= 3 : value > 0 && reference.trim().length > 0)
  const after = balance + (Number.isFinite(value) ? value : 0)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true); setErr('')
    try {
      await fetchJSON(`/api/platform/whatsapp/${schoolId}`, {
        method: 'POST',
        body: JSON.stringify(type === 'topup'
          ? { type, amount: value, reference: reference.trim(), ...(note.trim() ? { note: note.trim() } : {}) }
          : { type, amount: value, note: note.trim(), ...(reference.trim() ? { reference: reference.trim() } : {}) }),
      })
      setAmount(''); setReference(''); setNote(''); setOpen(false); onDone()
    } catch (x) { setErr(errMsg(x)) } finally { setBusy(false) }
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} data-testid="pwa-credit-open" className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white" title="For payments made outside Cashfree (bank transfer, cheque, cash) or a correction. Online recharges are credited automatically.">Add credit manually</button>
  return (
    <form onSubmit={submit} className="w-72 space-y-2 rounded-lg border border-gray-200 bg-white p-3 text-left" data-testid="pwa-credit-form">
      <div className="flex gap-1" role="radiogroup" aria-label="Type of entry">
        {([['topup', 'Recharge'], ['adjustment', 'Correction']] as const).map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={type === k} onClick={() => setType(k)} data-testid={`pwa-credit-type-${k}`}
            className={`flex-1 rounded-md px-2 py-1.5 text-sm ${type === k ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700'}`}>{label}</button>
        ))}
      </div>
      <label className="block text-xs text-gray-600">{type === 'topup' ? 'Amount paid (₹)' : 'Amount (₹, negative to take away)'}
        <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" data-testid="pwa-credit-amount" className={field} /></label>
      <label className="block text-xs text-gray-600">{type === 'topup' ? 'Payment reference (UTR / payment id)' : 'Reference (optional)'}
        <input value={reference} onChange={e => setReference(e.target.value)} data-testid="pwa-credit-reference" className={field} /></label>
      <label className="block text-xs text-gray-600">{type === 'topup' ? 'Note (optional)' : 'Why? (required)'}
        <input value={note} onChange={e => setNote(e.target.value)} data-testid="pwa-credit-note" className={field} /></label>
      {Number.isFinite(value) && value !== 0 && (
        <p className="text-xs text-gray-600" data-testid="pwa-credit-preview">
          Balance {balance < 0 ? '−' : ''}{inr(Math.abs(balance))} → <strong>{after < 0 ? '−' : ''}{inr(Math.abs(after))}</strong>
          {balance < 0 && value > 0 ? ' (the amount owed is cleared first)' : ''}
        </p>
      )}
      {err && <p className="text-xs text-red-700" role="alert" data-testid="pwa-credit-error">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={!valid || busy} data-testid="pwa-credit-submit" className="flex-1 rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={() => setOpen(false)} data-testid="pwa-credit-cancel" className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700">Cancel</button>
      </div>
    </form>
  )
}

// ── Prices (what a message costs us / a school) and the credit each plan includes ────────────────────────

const CATEGORY_NAME: Record<WaCategory, string> = { utility: 'Utility', authentication: 'Authentication', marketing: 'Marketing' }
const CATEGORY_USED_FOR: Record<WaCategory, string> = {
  authentication: 'Parent password-reset codes (OTP).',
  utility: 'Login details, password-reset links, account changes, and templates Meta approved as Utility.',
  marketing: 'Templates Meta approved as Marketing (e.g. Event / celebration).',
}

function RatesPanel({ data, onSaved }: { data: WaPlatformResponse; onSaved: () => void }) {
  const cats = Object.keys(CATEGORY_NAME) as WaCategory[]
  const [rates, setRates] = useState(() => Object.fromEntries(cats.map(c => [c, { ourCost: String(data.rates[c].ourCost), price: String(data.rates[c].price) }])))
  const [grants, setGrants] = useState(() => Object.fromEntries(data.grants.map(g => [g.tier, String(g.monthlyCredit)])))
  const [feePct, setFeePct] = useState(String(data.recharges.feePercent))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const nums = cats.every(c => Number.isFinite(Number(rates[c].ourCost)) && Number.isFinite(Number(rates[c].price)) && Number(rates[c].price) >= 0)
    && Object.values(grants).every(v => Number.isFinite(Number(v)) && Number(v) >= 0)
    && feePct.trim() !== '' && Number(feePct) >= 0 && Number(feePct) <= 50

  async function save() {
    setBusy(true); setMsg(null)
    try {
      await fetchJSON('/api/platform/whatsapp/rates', {
        method: 'PUT',
        body: JSON.stringify({
          rates: Object.fromEntries(cats.map(c => [c, { ourCost: Number(rates[c].ourCost), price: Number(rates[c].price) }])),
          grants: Object.entries(grants).map(([tier, v]) => ({ tier, monthlyCredit: Number(v) })),
          rechargeFeePercent: Number(feePct),
        }),
      })
      setMsg({ ok: true, text: 'Saved. New prices apply to messages sent from now on.' }); onSaved()
    } catch (e) { setMsg({ ok: false, text: errMsg(e) }) } finally { setBusy(false) }
  }

  return (
    <div className="wa-card p-4" data-testid="pwa-rates">
      <p className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>1. Price of each type of message</p>
      <p className="text-xs" style={{ color: 'var(--wa-muted)' }}>Meta charges by message type. &quot;Our cost&quot; = what Meta charges WLYL (from Meta&apos;s India rate card). &quot;School pays&quot; = what is taken from the school&apos;s credit per message. Set them equal if the 5% recharge fee is your only profit.</p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {cats.map(c => (
          <div key={c} className="rounded-lg border p-3" style={{ borderColor: 'var(--wa-ring)' }}>
            <p className="text-sm font-medium" style={{ color: 'var(--wa-ink)' }}>{CATEGORY_NAME[c]}</p>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--wa-muted)' }} data-testid={`pwa-rate-used-${c}`}>{CATEGORY_USED_FOR[c]}</p>
            <label className="mt-2 block text-xs text-gray-600">Our cost (₹)
              <input value={rates[c].ourCost} onChange={e => setRates(r => ({ ...r, [c]: { ...r[c], ourCost: e.target.value } }))} inputMode="decimal" data-testid={`pwa-rate-cost-${c}`} className={field} /></label>
            <label className="mt-2 block text-xs text-gray-600">School pays (₹)
              <input value={rates[c].price} onChange={e => setRates(r => ({ ...r, [c]: { ...r[c], price: e.target.value } }))} inputMode="decimal" data-testid={`pwa-rate-price-${c}`} className={field} /></label>
          </div>
        ))}
      </div>
      <p className="mt-5 text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>2. Free credit each plan gets on the 1st of every month (₹)</p>
      <p className="text-xs" style={{ color: 'var(--wa-muted)' }}>Added automatically to every school on that plan. 0 = no free credit (the school can still recharge).</p>
      <div className="mt-2 grid grid-cols-3 gap-3">
        {data.grants.map(g => (
          <label key={g.tier} className="block text-xs text-gray-600">{tierName(g.tier)}
            <input value={grants[g.tier] ?? ''} onChange={e => setGrants(x => ({ ...x, [g.tier]: e.target.value }))} inputMode="decimal" data-testid={`pwa-grant-${g.tier}`} className={field} /></label>
        ))}
      </div>
      <p className="mt-5 text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>3. WLYL fee on every online recharge</p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="block w-40 text-xs text-gray-600">Fee (%)
          <input value={feePct} onChange={e => setFeePct(e.target.value)} inputMode="decimal" data-testid="pwa-recharge-fee" className={field} /></label>
        <p className="pb-2 text-xs" style={{ color: 'var(--wa-ink-2)' }} data-testid="pwa-recharge-fee-example">
          {Number(feePct) >= 0 && Number(feePct) <= 50 ? `A ₹100 recharge gives the school ₹${(100 - Number(feePct)).toFixed(2)} of credit; ₹${Number(feePct).toFixed(2)} is WLYL's.` : 'Between 0 and 50.'}
        </p>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button type="button" onClick={save} disabled={!nums || busy} data-testid="pwa-rates-save" className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save prices'}</button>
        {msg && <span className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-700'}`} role="status" data-testid="pwa-rates-msg">{msg.text}</span>}
      </div>
    </div>
  )
}

// ── Online recharges (Cashfree → WLYL's account) ─────────────────────────────────────────────────────────

const RECHARGE_STATUS: Record<WaRechargeRow['status'], string> = { paid: 'Paid', created: 'Waiting for payment', failed: 'Failed', expired: 'Expired' }
const dateTimeIN = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

function RechargesPanel({ data, onChanged }: { data: WaPlatformResponse['recharges']; onChanged: () => void }) {
  const [checking, setChecking] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  async function check(orderId: string) {
    setChecking(orderId); setMsg('')
    try {
      const r = await fetchJSON<{ status: string }>('/api/platform/whatsapp/recharge-check', { method: 'POST', body: JSON.stringify({ orderId }) })
      setMsg(r.status === 'paid' ? 'Paid — credit added.' : r.status === 'created' ? 'Still waiting for payment.' : `Order is ${r.status}.`)
      onChanged()
    } catch (e) { setMsg(errMsg(e)) } finally { setChecking(null) }
  }
  return (
    <div className="wa-card p-4" data-testid="pwa-recharges">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>Online recharges</p>
        <p className="text-xs tabular-nums" style={{ color: 'var(--wa-ink-2)' }} data-testid="pwa-recharges-totals">
          {data.paidCount} paid · collected <strong style={{ color: 'var(--wa-ink)' }}>{inr(data.collected)}</strong> ({inr(data.amount)} recharged + {inr(data.gst)} GST)
          {' · '}WLYL fee <strong style={{ color: 'var(--wa-ink)' }} data-testid="pwa-recharges-fee">{inr(data.fee)}</strong> · credit given {inr(data.credit)}
          {data.pendingCount > 0 ? ` · ${data.pendingCount} waiting` : ''}
        </p>
      </div>
      {msg && <p className="mt-2 text-xs" role="status" style={{ color: 'var(--wa-ink-2)' }} data-testid="pwa-recharge-check-msg">{msg}</p>}
      {data.recent.length === 0 ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--wa-muted)' }} data-testid="pwa-recharges-empty">No online recharges this month.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm [&_td]:px-2 [&_th]:px-2" data-testid="pwa-recharges-table">
            <thead><tr className="text-xs" style={{ color: 'var(--wa-muted)' }}>
              <th className="py-2 font-medium">When</th><th className="py-2 font-medium">School</th><th className="py-2 font-medium">By</th>
              <th className="py-2 text-right font-medium">Recharge</th><th className="py-2 text-right font-medium">Fee</th><th className="py-2 text-right font-medium">Credit</th><th className="py-2 text-right font-medium">Paid</th>
              <th className="py-2 pl-4 font-medium">Status</th><th className="py-2 font-medium">Payment</th><th className="py-2 font-medium">Invoice</th><th className="py-2" /></tr></thead>
            <tbody>{data.recent.map(r => (
              <tr key={r.orderId} style={{ borderTop: '1px solid var(--wa-grid)', color: 'var(--wa-ink)' }} data-testid={`pwa-recharge-${r.orderId}`}>
                <td className="py-2 whitespace-nowrap">{dateTimeIN(r.createdAt)}</td>
                <td className="py-2">{r.schoolName}</td>
                <td className="py-2" style={{ color: 'var(--wa-ink-2)' }}>{r.createdBy ?? '—'}</td>
                <td className="py-2 text-right tabular-nums">{inr(r.amount)}</td>
                <td className="py-2 text-right tabular-nums">{inr(r.fee)}</td>
                <td className="py-2 text-right tabular-nums">{inr(r.credit)}</td>
                <td className="py-2 text-right tabular-nums">{inr(r.total)}</td>
                <td className="py-2 pl-4" title={r.failureReason ?? undefined}>{RECHARGE_STATUS[r.status]}</td>
                <td className="py-2 text-xs" style={{ color: 'var(--wa-ink-2)' }}>{r.paymentId ? `${r.paymentId}${r.method ? ` · ${r.method.replace('_', ' ')}` : ''}` : <span title={`Order ${r.orderId}`}>—</span>}</td>
                <td className="py-2 text-xs" style={{ color: 'var(--wa-ink-2)' }} data-testid={`pwa-recharge-invoice-${r.orderId}`}>{r.invoiceNumber ?? (r.status === 'paid' ? 'Being issued' : '—')}</td>
                <td className="py-2 text-right">{r.status === 'created' && (
                  <button type="button" onClick={() => check(r.orderId)} disabled={checking === r.orderId} data-testid={`pwa-recharge-check-${r.orderId}`}
                    className="rounded-md border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50">{checking === r.orderId ? 'Checking…' : 'Check now'}</button>
                )}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Turns WhatsApp on or off for one school (a per-school override of its plan). Off stops every message,
// including password resets, so it asks first.
function WhatsAppSwitch({ schoolId, on, onDone }: { schoolId: number; on: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function flip() {
    if (on && !window.confirm('Turn WhatsApp off for this school? No messages will be sent for it at all — including login details and password resets — until it is turned back on.')) return
    setBusy(true); setErr('')
    try {
      await fetchJSON(`/api/platform/schools/${schoolId}/feature-overrides`, { method: 'POST', body: JSON.stringify({ feature_key: 'whatsapp', enabled: !on }) })
      onDone()
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" onClick={flip} disabled={busy} data-testid="pwa-whatsapp-switch"
        className={`rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${on ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-green-300 text-green-800 hover:bg-green-50'}`}>
        {busy ? 'Saving…' : on ? 'Turn WhatsApp off for this school' : 'Turn WhatsApp on for this school'}
      </button>
      {err && <span className="text-xs text-red-700" role="alert">{err}</span>}
    </span>
  )
}

// Close this school's WhatsApp account: shows exactly what will happen, then does it in one step —
// WhatsApp off, messages stopped, plan credit expires, paid credit refunded to the original payments
// through Cashfree (offline credit: bank transfer reference). Also lists earlier refunds and their status.
type ClosurePlan = {
  balance: number; planCredit: number; paidCredit: number; debt: number; totalRefund: number; pendingRefunds: number; whatsappOn: boolean
  cashfree: { orderId: string; paidOn: string | null; paid: number; credit: number; amount: number }[]
  manualCredit: number; manualAmount: number
  refunds: { refundId: string; orderId: string | null; method: 'cashfree' | 'manual'; amount: number; status: string; reference: string | null; failureReason: string | null; createdAt: string }[]
}
const REFUND_STATUS: Record<string, string> = { pending: 'Processing at Cashfree', success: 'Refunded', failed: 'Failed — credit restored' }

function ClosurePanel({ schoolId, onDone }: { schoolId: number; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [plan, setPlan] = useState<ClosurePlan | null>(null)
  const [manualRef, setManualRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const loadPlan = useCallback(async () => {
    setErr('')
    try { setPlan(await fetchJSON<ClosurePlan>(`/api/platform/whatsapp/${schoolId}/closure`)) } catch (e) { setErr(errMsg(e)) }
  }, [schoolId])
  async function close() {
    if (!plan || busy) return
    if (!window.confirm(`Close this school's WhatsApp account and refund ${inr(plan.totalRefund)}? This cannot be undone.`)) return
    setBusy(true); setErr('')
    try {
      const out = await fetchJSON<{ refunded: { amount: number; status: string; error?: string }[] }>(`/api/platform/whatsapp/${schoolId}/closure`, {
        method: 'POST', body: JSON.stringify(plan.manualCredit > 0 ? { manualReference: manualRef.trim() } : {}),
      })
      const failed = out.refunded.filter(r => r.status === 'failed')
      setDone(failed.length
        ? `Closed. ${failed.length} refund(s) failed at Cashfree — that credit is back on the balance; retry the closure or refund by bank transfer.`
        : `Closed. Refunds started: ${inr(out.refunded.reduce((a, r) => a + r.amount, 0))}. Cashfree usually completes them in 5–7 working days.`)
      await loadPlan(); onDone()
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  if (!open) return (
    <button type="button" onClick={() => { setOpen(true); loadPlan() }} data-testid="pwa-closure-open" className="text-xs text-gray-600 underline">Close WhatsApp account (refund)</button>
  )
  const needsRef = !!plan && plan.manualCredit > 0
  return (
    <div className="w-80 space-y-2 rounded-lg border border-red-200 bg-white p-3 text-left text-xs" data-testid="pwa-closure-panel">
      <p className="text-sm font-semibold text-gray-900">Close WhatsApp account</p>
      {!plan && !err && <Skeleton className="h-20 w-full" />}
      {plan && (
        <>
          <ul className="space-y-1 text-gray-700">
            <li>• WhatsApp is turned off for this school and unfinished messages stop.</li>
            {plan.planCredit > 0 && <li data-testid="pwa-closure-plan">• {inr(plan.planCredit)} of plan credit expires.</li>}
            {plan.debt > 0 && <li className="text-red-700" data-testid="pwa-closure-debt">• The school owes {inr(plan.debt)} — collect it outside the app.</li>}
            {plan.paidCredit <= 0 && <li data-testid="pwa-closure-nothing">• No paid credit to refund.</li>}
          </ul>
          {plan.cashfree.length > 0 && (
            <div data-testid="pwa-closure-cashfree">
              <p className="font-medium text-gray-800">Back to the original payments (Cashfree)</p>
              {plan.cashfree.map(l => (
                <p key={l.orderId} className="flex justify-between gap-2 text-gray-700">
                  <span>{l.paidOn ?? '—'} · {inr(l.credit)} credit</span><span className="tabular-nums">{inr(l.amount)}</span>
                </p>
              ))}
            </div>
          )}
          {needsRef && (
            <label className="block text-gray-700" data-testid="pwa-closure-manual">
              {inr(plan.manualAmount)} came in offline — pay it by bank transfer, then enter the reference
              <input value={manualRef} onChange={e => setManualRef(e.target.value)} data-testid="pwa-closure-reference" className={field} />
            </label>
          )}
          {plan.paidCredit > 0 && <p className="flex justify-between border-t border-gray-100 pt-1 font-semibold text-gray-900"><span>Total refund (incl. GST)</span><span data-testid="pwa-closure-total">{inr(plan.totalRefund)}</span></p>}
          <p className="text-gray-500">WLYL keeps the platform fee already charged. The refund includes the GST share of the unused credit.</p>
          {plan.refunds.length > 0 && (
            <div className="border-t border-gray-100 pt-1" data-testid="pwa-closure-history">
              <p className="font-medium text-gray-800">Refunds</p>
              {plan.refunds.map(r => (
                <p key={r.refundId} className="flex justify-between gap-2 text-gray-700">
                  <span>{r.method === 'manual' ? `Bank transfer ${r.reference ?? ''}` : 'Cashfree'}</span>
                  <span className="tabular-nums">{inr(r.amount)} · {REFUND_STATUS[r.status] ?? r.status}</span>
                </p>
              ))}
            </div>
          )}
        </>
      )}
      {done && <p className="text-green-800" role="status" data-testid="pwa-closure-done">{done}</p>}
      {err && <p className="text-red-700" role="alert" data-testid="pwa-closure-error">{err}</p>}
      <div className="flex gap-2">
        {plan && (plan.whatsappOn || plan.paidCredit > 0) && (
          <button type="button" onClick={close} disabled={busy || (needsRef && manualRef.trim().length < 3)} data-testid="pwa-closure-submit"
            className="flex-1 rounded-md bg-red-700 px-3 py-1.5 text-white disabled:opacity-50">{busy ? 'Closing…' : plan.paidCredit > 0 ? `Close and refund ${inr(plan.totalRefund)}` : 'Close WhatsApp account'}</button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-gray-300 px-3 py-1.5 text-gray-700">Done</button>
      </div>
    </div>
  )
}
