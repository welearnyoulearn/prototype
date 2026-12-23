'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PAID_TIERS, type Addon, type OneTime, type SalesSettings } from '@/lib/sales/settings'

// Platform Admin → Sales → Quote settings (#597), for founders and senior managers: GST, term discounts, how much discount
// sales can give, add-ons and one-time charges. Plan prices are set in Plans & Pricing. Quotes already made keep their prices.

const NUMBERS: [keyof SalesSettings, string, string][] = [
  ['gstPct', 'GST %', 'Added to every quote'],
  ['yearlyPct', 'Yearly discount %', 'On top of the plan’s yearly price'],
  ['threeYearPct', '3-year discount %', 'For paying 3 years at once'],
  ['approvalAbovePct', 'Approval needed above %', 'A bigger special discount waits for a sales manager'],
  ['maxDiscountPct', 'Highest special discount %', 'Nobody can quote more'],
  ['validDays', 'Quote valid for (days)', 'Counted from when it is sent'],
]
const num = (v: string) => (v.trim() === '' ? 0 : Number(v))

export default function SalesSettingsPage() {
  const [s, setS] = useState<SalesSettings | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    fetch('/api/platform/sales/settings', { cache: 'no-store' }).then(async r => { if (!r.ok) throw new Error(); const d = await r.json() as SalesSettings; if (live) setS(d) })
      .catch(() => { if (live) setError('Could not load the settings. Refresh to try again.') })
    return () => { live = false }
  }, [])

  const change = (patch: Partial<SalesSettings>) => { setS(p => p && ({ ...p, ...patch })); setSaved(false); setError('') }
  const setAddon = (i: number, patch: Partial<Addon>) => s && change({ addons: s.addons.map((a, j) => (j === i ? { ...a, ...patch } : a)) })
  const setOnce = (i: number, patch: Partial<OneTime>) => s && change({ oneTime: s.oneTime.map((a, j) => (j === i ? { ...a, ...patch } : a)) })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!s) return
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/platform/sales/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) })
      const d = await res.json().catch(() => ({})) as SalesSettings & { error?: string }
      if (!res.ok) throw new Error(d.error ?? 'Could not save')
      setS(d); setSaved(true)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save') } finally { setBusy(false) }
  }

  return (
    <div className="max-w-4xl p-6" data-testid="sales-settings-page">
      <Link href="/platform-admin/sales" className="text-sm text-purple-700 hover:underline">← Sales</Link>
      <h1 className="mt-2 text-xl font-bold text-gray-900">Quote settings</h1>
      <p className="mt-1 text-sm text-gray-500">Plan prices come from <Link href="/platform-admin/plans" className="text-purple-700 hover:underline">Plans &amp; Pricing</Link>. Quotes already made keep the prices they were made with.</p>
      {error && <p role="alert" data-testid="sales-settings-error" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && <p role="status" data-testid="sales-settings-saved" className="mt-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">Saved. New quotes use these settings.</p>}
      {!s ? !error && <p className="mt-6 text-sm text-gray-500">Loading…</p> : (
        <form onSubmit={save} className="mt-5 space-y-6">
          <section className="grid gap-4 rounded-xl border border-gray-200 bg-white p-5 sm:grid-cols-2">
            {NUMBERS.map(([k, label, help]) => (
              <label key={k} className="block text-sm">{label}
                <Input inputMode="decimal" className="mt-1" value={String(s[k])} data-testid={`sales-settings-${k}`}
                  onChange={e => change({ [k]: num(e.target.value.replace(/[^\d.]/g, '')) } as Partial<SalesSettings>)} />
                <span className="mt-1 block text-xs text-gray-500">{help}</span></label>))}
          </section>

          <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="font-semibold text-gray-900">Add-ons (billed with the plan)</h2>
            <p className="text-xs text-gray-500">“staff” is added by itself when a school needs more staff logins than its plan has.</p>
            {s.addons.map((a, i) => (
              <div key={i} className="space-y-2 rounded-lg border border-gray-100 p-3" data-testid={`sales-settings-addon-${i}`}>
                <div className="grid gap-2 sm:grid-cols-4">
                  <label className="text-xs">Id<Input className="mt-1" value={a.id} onChange={e => setAddon(i, { id: e.target.value })} /></label>
                  <label className="text-xs sm:col-span-2">Name<Input className="mt-1" value={a.name} onChange={e => setAddon(i, { name: e.target.value })} /></label>
                  <label className="text-xs">Pack size<Input inputMode="numeric" className="mt-1" value={String(a.packSize)} onChange={e => setAddon(i, { packSize: num(e.target.value.replace(/\D/g, '')) })} /></label>
                  <label className="text-xs sm:col-span-2">What a pack is<Input className="mt-1" value={a.unit} onChange={e => setAddon(i, { unit: e.target.value })} /></label>
                  <label className="text-xs">₹ a month<Input inputMode="decimal" className="mt-1" value={String(a.monthly)} onChange={e => setAddon(i, { monthly: num(e.target.value.replace(/[^\d.]/g, '')) })} /></label>
                  <label className="text-xs">₹ a year<Input inputMode="decimal" className="mt-1" value={String(a.yearly)} onChange={e => setAddon(i, { yearly: num(e.target.value.replace(/[^\d.]/g, '')) })} /></label>
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  {PAID_TIERS.map(t => (
                    <span key={t} className="flex items-center gap-2 capitalize">{t}:
                      <select className="rounded border border-gray-200 px-1 py-0.5" value={a.includedIn.includes(t) ? 'included' : a.availableIn.includes(t) ? 'extra' : 'no'}
                        onChange={e => setAddon(i, {
                          includedIn: e.target.value === 'included' ? [...a.includedIn.filter(x => x !== t), t] : a.includedIn.filter(x => x !== t),
                          availableIn: e.target.value === 'extra' ? [...a.availableIn.filter(x => x !== t), t] : a.availableIn.filter(x => x !== t),
                        })}>
                        <option value="no">Not offered</option><option value="extra">Extra cost</option><option value="included">Included</option>
                      </select></span>))}
                  <Button type="button" size="sm" variant="ghost" onClick={() => change({ addons: s.addons.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              </div>))}
            <Button type="button" size="sm" variant="outline" data-testid="sales-settings-add-addon"
              onClick={() => change({ addons: [...s.addons, { id: '', name: '', unit: '', packSize: 1, monthly: 0, yearly: 0, availableIn: [], includedIn: [] }] })}>Add an add-on</Button>
          </section>

          <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="font-semibold text-gray-900">One-time charges (first bill only, no discounts)</h2>
            {s.oneTime.map((c, i) => (
              <div key={i} className="grid items-end gap-2 sm:grid-cols-[8rem_1fr_1fr_7rem_auto]" data-testid={`sales-settings-once-${i}`}>
                <label className="text-xs">Id<Input className="mt-1" value={c.id} onChange={e => setOnce(i, { id: e.target.value })} /></label>
                <label className="text-xs">Name<Input className="mt-1" value={c.name} onChange={e => setOnce(i, { name: e.target.value })} /></label>
                <label className="text-xs">Unit<Input className="mt-1" value={c.unit} onChange={e => setOnce(i, { unit: e.target.value })} /></label>
                <label className="text-xs">₹<Input inputMode="decimal" className="mt-1" value={String(c.price)} onChange={e => setOnce(i, { price: num(e.target.value.replace(/[^\d.]/g, '')) })} /></label>
                <div className="flex items-center gap-2 pb-2 text-xs">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={c.perUnit} onChange={e => setOnce(i, { perUnit: e.target.checked })} />Count</label>
                  <Button type="button" size="sm" variant="ghost" onClick={() => change({ oneTime: s.oneTime.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              </div>))}
            <Button type="button" size="sm" variant="outline" data-testid="sales-settings-add-once"
              onClick={() => change({ oneTime: [...s.oneTime, { id: '', name: '', unit: '', price: 0, perUnit: false }] })}>Add a charge</Button>
          </section>

          <Button type="submit" disabled={busy} data-testid="sales-settings-save">{busy ? 'Saving…' : 'Save settings'}</Button>
        </form>
      )}
    </div>
  )
}
