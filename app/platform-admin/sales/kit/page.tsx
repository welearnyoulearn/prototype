'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { inr, type QuotePlan } from '@/lib/sales/calc'
import { KIT_KINDS, KIT_LABEL, type KitItem, type KitKind } from '@/lib/sales/kit'
import type { SalesSettings } from '@/lib/sales/settings'
import { useStaff } from '../../components/StaffContext'

// Platform Admin → Sales → Sales kit (#597): the deck, leaflet, posters, videos and playbook sales shows and hands out,
// and a price sheet made from today's prices. A sales manager and above add and change items.

type Draft = { id?: number; kind: KitKind; title: string; description: string; url: string; sortOrder: number }
const EMPTY: Draft = { kind: 'deck', title: '', description: '', url: '', sortOrder: 0 }

async function upload(file: File): Promise<string> {
  const signRes = await fetch('/api/upload/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder: 'sales-kit' }) })
  const sign = await signRes.json() as { signature?: string; timestamp?: number; cloud_name?: string; api_key?: string; error?: string }
  if (!signRes.ok || !sign.signature) throw new Error(sign.error ?? 'Could not start the upload')
  const form = new FormData()
  form.append('file', file)
  form.append('api_key', sign.api_key ?? '')
  form.append('timestamp', String(sign.timestamp))
  form.append('signature', sign.signature)
  form.append('folder', 'sales-kit')
  // Pictures and videos as themselves; PDFs and everything else as plain files, so they download as they are.
  const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'raw'
  const res = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloud_name}/${type}/upload`, { method: 'POST', body: form })
  const out = await res.json() as { secure_url?: string; error?: { message?: string } }
  if (!res.ok || !out.secure_url) throw new Error(out.error?.message ?? 'Upload failed')
  return out.secure_url
}

export default function SalesKitPage() {
  const { can } = useStaff()
  const editor = can('sales.kit.edit')
  const [items, setItems] = useState<KitItem[] | null>(null)
  const [config, setConfig] = useState<{ settings: SalesSettings; plans: QuotePlan[] } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState(false)

  useEffect(() => {
    let live = true
    fetch('/api/platform/sales/kit', { cache: 'no-store' }).then(async r => { if (!r.ok) throw new Error(); const d = await r.json() as KitItem[]; if (live) setItems(d) })
      .catch(() => { if (live) setError('Could not load the sales kit. Refresh to try again.') })
    fetch('/api/platform/sales/config', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(c => { if (live) setConfig(c) }).catch(() => {})
    return () => { live = false }
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!draft) return
    setBusy(true); setError('')
    try {
      const res = await fetch(draft.id ? `/api/platform/sales/kit/${draft.id}` : '/api/platform/sales/kit', {
        method: draft.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: draft.kind, title: draft.title, description: draft.description, url: draft.url, sortOrder: draft.sortOrder }),
      })
      const d = await res.json().catch(() => ({})) as KitItem & { error?: string }
      if (!res.ok || !d.id) throw new Error(d.error ?? 'Could not save')
      setItems(list => [...(list ?? []).filter(i => i.id !== d.id), d])
      setDraft(null)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save') } finally { setBusy(false) }
  }
  async function remove(item: KitItem) {
    setBusy(true); setError('')
    try {
      const res = await fetch(`/api/platform/sales/kit/${item.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not remove')
      setItems(list => (list ?? []).filter(i => i.id !== item.id))
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not remove') } finally { setBusy(false) }
  }
  async function pickFile(file: File | undefined) {
    if (!file || !draft) return
    setBusy(true); setError('')
    try { const url = await upload(file); setDraft(d => d && ({ ...d, url, title: d.title || file.name.replace(/\.[^.]+$/, '') })) }
    catch (err) { setError(err instanceof Error ? err.message : 'Upload failed') } finally { setBusy(false) }
  }

  const sorted = [...(items ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title))
  const s = config?.settings
  return (
    <div className="max-w-5xl p-6" data-testid="sales-kit-page">
      <style>{`@media print { body * { visibility: hidden !important } #price-sheet, #price-sheet * { visibility: visible !important } #price-sheet { position: absolute; inset: 0; padding: 32px } }`}</style>
      {can(['sales.quotes', 'sales.quotes.all']) && <Link href="/platform-admin/sales" className="text-sm text-primary hover:underline">← Sales</Link>}
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Sales kit</h1>
          <p className="mt-1 text-sm text-gray-500">Everything to show a school and leave behind. Open it on your phone in a meeting, or download and share it.</p>
        </div>
        {editor && !draft && <Button onClick={() => setDraft({ ...EMPTY })} data-testid="kit-add">Add to the kit</Button>}
      </div>
      {error && <p role="alert" data-testid="kit-error" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {draft && <form onSubmit={save} className="mt-5 space-y-3 rounded-xl border border-gray-200 bg-white p-5" data-testid="kit-form">
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <label className="block text-sm">Kind<select className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm" value={draft.kind}
            onChange={e => setDraft({ ...draft, kind: e.target.value as KitKind })} data-testid="kit-kind">{KIT_KINDS.map(k => <option key={k} value={k}>{KIT_LABEL[k]}</option>)}</select></label>
          <label className="block text-sm">Title<Input required className="mt-1" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} data-testid="kit-title" /></label>
        </div>
        <label className="block text-sm">Link (https://), or upload a file below<Input className="mt-1" placeholder="https://" value={draft.url} onChange={e => setDraft({ ...draft, url: e.target.value })} data-testid="kit-url" /></label>
        <label className="block text-sm">Upload a file (PDF, picture or video)
          <input type="file" className="mt-1 block text-sm" accept="application/pdf,image/*,video/*,.pptx,.docx" disabled={busy} onChange={e => void pickFile(e.target.files?.[0])} data-testid="kit-file" /></label>
        <label className="block text-sm">What it’s for (optional)<Textarea rows={2} maxLength={500} className="mt-1" value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} data-testid="kit-description" /></label>
        <label className="block w-32 text-sm">Order<Input inputMode="numeric" className="mt-1" value={String(draft.sortOrder)} onChange={e => setDraft({ ...draft, sortOrder: Number(e.target.value.replace(/\D/g, '') || 0) })} data-testid="kit-order" /></label>
        <div className="flex gap-2"><Button type="submit" disabled={busy || !draft.url} data-testid="kit-save">{busy ? 'Working…' : 'Save'}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)} data-testid="kit-cancel">Cancel</Button></div>
      </form>}

      {config && s && <section className="mt-6 rounded-xl border border-primary/25 bg-primary-soft p-4" data-testid="kit-price-sheet">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="font-semibold text-gray-900">Price sheet</h2><p className="text-sm text-gray-600">Made from today’s plan prices, so it is always up to date.</p></div>
          <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setSheet(v => !v)} data-testid="kit-price-sheet-toggle">{sheet ? 'Hide' : 'Show'}</Button>
            {sheet && <Button size="sm" variant="outline" onClick={() => window.print()} data-testid="kit-price-sheet-print">Print or save as PDF</Button>}</div>
        </div>
        {sheet && <div id="price-sheet" className="mt-4 rounded-lg bg-white p-5 text-sm">
          <p className="text-lg font-bold text-primary-strong">WLYL plans</p>
          <table className="mt-3 w-full"><thead className="text-left text-xs text-gray-500"><tr><th className="py-1">Plan</th><th className="py-1">Staff logins</th><th className="py-1 text-right">Monthly</th><th className="py-1 text-right">Yearly</th><th className="py-1 text-right">3 years</th></tr></thead>
            <tbody>{config.plans.map(p => <tr key={p.tier} className="border-t border-gray-100">
              <td className="py-1.5 font-medium">{p.name}</td><td className="py-1.5">{p.staffLimit == null ? 'Unlimited' : p.staffLimit}</td>
              <td className="py-1.5 text-right">{inr(p.monthly)}</td><td className="py-1.5 text-right">{inr(Math.round(p.yearly * (1 - s.yearlyPct / 100)))}</td>
              <td className="py-1.5 text-right">{inr(Math.round(p.yearly * 3 * (1 - s.threeYearPct / 100)))}</td></tr>)}</tbody></table>
          {s.addons.length > 0 && <><p className="mt-4 font-semibold">Add-ons</p><ul className="mt-1 list-disc pl-5">{s.addons.map(a => <li key={a.id}>{a.name} ({a.unit}): {inr(a.monthly)} a month or {inr(a.yearly)} a year{a.includedIn.length ? `. Included in ${a.includedIn.join(', ')}` : ''}</li>)}</ul></>}
          {s.oneTime.some(c => c.price > 0) && <><p className="mt-4 font-semibold">One-time</p><ul className="mt-1 list-disc pl-5">{s.oneTime.filter(c => c.price > 0).map(c => <li key={c.id}>{c.name}{c.unit ? ` (${c.unit})` : ''}: {inr(c.price)}</li>)}</ul></>}
          <p className="mt-4 text-xs text-gray-500">Prices before GST ({s.gstPct}%).</p>
        </div>}
      </section>}

      {!items ? !error && <p className="mt-6 text-sm text-gray-500">Loading…</p> : items.length === 0 ? (
        <p className="mt-6 text-sm text-gray-600" data-testid="kit-empty">Nothing in the kit yet.{editor ? ' Add the deck, leaflet, posters and videos.' : ' Your sales manager adds it.'}</p>
      ) : KIT_KINDS.filter(k => sorted.some(i => i.kind === k)).map(k => (
        <section key={k} className="mt-6" data-testid={`kit-group-${k}`}>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">{KIT_LABEL[k]}</h2>
          <ul className="mt-2 grid gap-3 sm:grid-cols-2">{sorted.filter(i => i.kind === k).map(i => (
            <li key={i.id} className="rounded-xl border border-gray-200 bg-white p-4 text-sm" data-testid={`kit-item-${i.id}`}>
              <p className="font-semibold text-gray-900">{i.title}</p>
              {i.description && <p className="mt-1 text-gray-600">{i.description}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button asChild size="sm"><a href={i.url} target="_blank" rel="noreferrer" data-testid={`kit-open-${i.id}`}>Open</a></Button>
                {editor && <><Button size="sm" variant="outline" onClick={() => setDraft({ id: i.id, kind: i.kind, title: i.title, description: i.description, url: i.url, sortOrder: i.sortOrder })} data-testid={`kit-edit-${i.id}`}>Change</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove(i)} data-testid={`kit-remove-${i.id}`}>Remove</Button></>}
              </div>
            </li>))}</ul>
        </section>))}
    </div>
  )
}
