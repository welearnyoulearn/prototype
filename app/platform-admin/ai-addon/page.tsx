'use client'

// Platform Admin → AI Tutor Add-on (#697). A parent pays WLYL for the AI tutor for one child, even when the child's
// school has no AI plan. Here WLYL sets the price, how long it lasts and how many questions a child can ask each
// period; sees what it took; and chooses which schools' parents can buy it.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { inr } from '@/lib/billingFormat'
import { CAP_PERIODS, settingsProblem, type CapPeriod } from '@/lib/aiAddon/rules'
import type { AddonOverview, FullAddonSettings } from '@/lib/aiAddon/store'

const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm'
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const PERIOD_LABEL: Record<CapPeriod, string> = { day: 'Each day', week: 'Each week (Monday to Sunday)', month: 'Each month' }
const PERIOD_DAYS: Record<CapPeriod, number> = { day: 1, week: 7, month: 30.44 }
const TIER_LABEL = { none: 'No AI', ai_basic: 'AI Basic', ai_pro: 'AI Pro' } as const

async function send<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, cache: 'no-store', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) throw new Error(typeof data.error === 'string' && data.error !== 'Unauthorized' ? data.error : res.status === 401 || res.status === 403 ? 'Your role can’t do this.' : `Something went wrong (${res.status})`)
  return data as T
}

export default function AiAddonAdmin() {
  const [view, setView] = useState<AddonOverview | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const done = useCallback((msg: string) => { setNotice(msg); setError(''); setReloadKey(k => k + 1) }, [])

  useEffect(() => {
    let live = true
    send<AddonOverview>('/api/platform/ai-addon').then(v => { if (live) setView(v) }).catch(e => live && setError((e as Error).message))
    return () => { live = false }
  }, [reloadKey])

  return (
    <div className="min-h-screen bg-gray-50" data-testid="ai-addon-admin">
      <div className="border-b border-gray-200 bg-white px-6 py-4">
        <h1 className="text-lg font-bold text-gray-900">AI Tutor Add-on</h1>
        <p className="text-sm text-gray-500">Parents buy the AI tutor for one child and pay WLYL. The price, how long it lasts and the question limit are set here.</p>
      </div>
      <div className="p-6 space-y-6">
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="ai-addon-admin-error">{error}</p>}
        {notice && <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800" data-testid="ai-addon-admin-notice">{notice}</p>}
        {!view ? (!error && <p className="text-sm text-gray-500">Loading…</p>) : <>
          {!view.payOnline && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="ai-addon-admin-payments-off">
              Online payment is off (no Cashfree keys on WLYL’s account), so parents can’t buy the add-on yet.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-4" data-testid="ai-addon-admin-stats">
            <Stat label="Children with the add-on now" value={view.activeStudents.toLocaleString('en-IN')} />
            <Stat label="Taken this month" value={inr(view.takings.monthAmount)} sub={`${view.takings.monthOrders} purchases`} />
            <Stat label="Taken in all" value={inr(view.takings.allAmount)} sub={`${view.takings.allOrders} purchases`} />
            <Stat label="GST inside that" value={inr(view.takings.gstAll)} />
          </div>
          <Settings key={view.settings.updatedAt} settings={view.settings} onDone={done} onError={setError} />
          <Schools schools={view.schools} onDone={done} onError={setError} />
          <Purchases recent={view.recent} />
        </>}
      </div>
    </div>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-xl font-semibold text-gray-900">{value}</p>
      {sub && <p className="text-xs text-gray-500">{sub}</p>}
    </div>
  )
}

type Handlers = { onDone: (msg: string) => void; onError: (msg: string) => void }

function Settings({ settings, onDone, onError }: { settings: FullAddonSettings } & Handlers) {
  const [s, setS] = useState(settings)
  const [busy, setBusy] = useState(false)
  const problem = settingsProblem(s)
  const most = problem ? 0 : s.questionCap * Math.ceil(s.days / PERIOD_DAYS[s.capPeriod])

  async function save() {
    setBusy(true)
    try {
      const { updatedBy: _by, updatedAt: _at, ...body } = s // eslint-disable-line @typescript-eslint/no-unused-vars
      await send('/api/platform/ai-addon', 'PUT', body)
      onDone('Saved. New purchases and question limits use these now.')
    } catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  const num = (k: 'priceRupees' | 'gstPercent' | 'days' | 'questionCap', label: string, step = '1') => (
    <label className="text-sm">{label}<input type="number" step={step} value={String(s[k])} onChange={e => setS({ ...s, [k]: Number(e.target.value) })} className={input} data-testid={`ai-addon-admin-${k}`} /></label>
  )

  return (
    <div className="space-y-3 max-w-3xl" data-testid="ai-addon-admin-settings">
      <h2 className="text-sm font-semibold text-gray-900">Price and limits</h2>
      <div className="rounded-lg border border-gray-200 bg-white p-4 grid gap-3 sm:grid-cols-3">
        {num('priceRupees', 'Price a parent pays, GST included (₹)', '0.01')}
        {num('gstPercent', 'GST %', '0.01')}
        {num('days', 'Lasts (days)')}
        {num('questionCap', 'Questions a child can ask')}
        <label className="text-sm">How often the limit starts again
          <select value={s.capPeriod} onChange={e => setS({ ...s, capPeriod: e.target.value as CapPeriod })} className={input} data-testid="ai-addon-admin-capPeriod">
            {CAP_PERIODS.map(p => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm self-end"><input type="checkbox" checked={s.salesOpen} onChange={e => setS({ ...s, salesOpen: e.target.checked })} data-testid="ai-addon-admin-salesOpen" /> Parents can buy it</label>
      </div>
      <p className="text-xs text-gray-500" data-testid="ai-addon-admin-reach">
        A child who uses every question asks about {most.toLocaleString('en-IN')} over the {s.days} days. The tutor also stops a child at 60 questions in one day. Children keep what they bought when these change.
      </p>
      {problem && <p className="text-sm text-red-700" data-testid="ai-addon-admin-problem">{problem}</p>}
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={busy || !!problem} data-testid="ai-addon-admin-save">Save</Button>
        {settings.updatedBy && <span className="text-xs text-gray-500">Last changed by {settings.updatedBy} on {day(settings.updatedAt)}</span>}
      </div>
    </div>
  )
}

function Schools({ schools, onDone, onError }: { schools: AddonOverview['schools'] } & Handlers) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<number | null>(null)
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (t ? schools.filter(s => s.name.toLowerCase().includes(t)) : schools).slice(0, 100)
  }, [q, schools])

  async function toggle(id: number, allowed: boolean, name: string) {
    setBusy(id)
    try {
      await send(`/api/platform/ai-addon/schools/${id}`, 'PATCH', { allowed })
      onDone(allowed ? `Parents at ${name} can buy the add-on.` : `New purchases stopped at ${name}. Children who have it keep it until it ends.`)
    } catch (e) { onError((e as Error).message) }
    finally { setBusy(null) }
  }

  return (
    <div className="space-y-3" data-testid="ai-addon-admin-schools">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Schools</h2>
          <p className="text-xs text-gray-500">Every school offers the add-on unless you stop it here. A school on AI Pro already gives every student the tutor, so its parents aren’t offered it.</p>
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a school" className="rounded-md border border-gray-300 px-3 py-2 text-sm w-64" data-testid="ai-addon-admin-school-search" />
      </div>
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500">
            <tr><th className="px-3 py-2">School</th><th className="px-3 py-2">School’s AI plan</th><th className="px-3 py-2">Children with the add-on</th><th className="px-3 py-2">Parents can buy</th></tr>
          </thead>
          <tbody>
            {shown.map(s => (
              <tr key={s.id} className="border-t border-gray-100" data-testid={`ai-addon-admin-school-${s.id}`}>
                <td className="px-3 py-2">{s.name}</td>
                <td className="px-3 py-2 text-gray-600">{TIER_LABEL[s.tier]}</td>
                <td className="px-3 py-2">{s.active}</td>
                <td className="px-3 py-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={s.allowed} disabled={busy === s.id} onChange={e => void toggle(s.id, e.target.checked, s.name)} data-testid={`ai-addon-admin-school-${s.id}-allowed`} />
                    {s.allowed ? 'Yes' : 'No'}
                  </label>
                </td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={4} className="px-3 py-4 text-center text-gray-500">No school matches.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Purchases({ recent }: { recent: AddonOverview['recent'] }) {
  return (
    <div className="space-y-3" data-testid="ai-addon-admin-purchases">
      <h2 className="text-sm font-semibold text-gray-900">Purchases</h2>
      {!recent.length ? <p className="text-sm text-gray-500">No purchases yet.</p> : (
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr><th className="px-3 py-2">Child</th><th className="px-3 py-2">School</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">State</th><th className="px-3 py-2">Date</th></tr>
            </thead>
            <tbody>
              {recent.map(r => (
                <tr key={r.id} className="border-t border-gray-100" data-testid={`ai-addon-admin-order-${r.id}`}>
                  <td className="px-3 py-2">{r.studentName}</td>
                  <td className="px-3 py-2 text-gray-600">{r.schoolName}</td>
                  <td className="px-3 py-2">{inr(r.amount)}</td>
                  <td className="px-3 py-2">{r.status === 'paid' ? 'Paid' : r.status === 'pending' ? 'Link sent, not paid' : 'Not paid, closed'}</td>
                  <td className="px-3 py-2 text-gray-600">{day(r.paidAt ?? r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
