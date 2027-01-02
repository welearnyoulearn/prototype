'use client'

// Platform Admin → WhatsApp Credits (#696). Schools buy WhatsApp credits from WLYL and spend them on approved message
// templates. Here WLYL sets the price of a credit, the packs and how many credits each kind of message costs; sees
// what it took and what Meta charged; gives a school credits it paid for another way; and keeps the template library,
// including the templates schools ask for, which go to Meta for approval from here.
import { useCallback, useEffect, useState, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/use-confirm'
import TemplateEditor, { EMPTY_TEMPLATE, KIND_LABEL, draftProblem, templateBody, type TemplateDraft } from '@/components/whatsapp/TemplateEditor'
import { inr } from '@/lib/billingFormat'
import type { FullCreditSettings, LedgerEntry, Recharge } from '@/lib/whatsappCredits/store'
import type { SchoolWallet, Takings } from '@/lib/whatsappCredits/overview'
import type { AdminTemplate } from '@/lib/whatsappCredits/templates'
import type { CampaignSummary } from '@/lib/whatsappCredits/campaigns'

type View = {
  settings: FullCreditSettings; wallets: SchoolWallet[]; recharges: Recharge[]; takings: Takings
  ready: { sending: boolean; templates: boolean; payOnline: boolean }
}
type Tab = 'overview' | 'schools' | 'recharges' | 'templates' | 'pricing'

const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm'
const n = (x: number) => x.toLocaleString('en-IN')
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

async function send<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, cache: 'no-store', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) throw new Error(typeof data.error === 'string' && data.error !== 'Unauthorized' ? data.error : res.status === 401 || res.status === 403 ? 'Your role can’t do this.' : `Something went wrong (${res.status})`)
  return data as T
}

const STATUS: Record<AdminTemplate['status'], { label: string; tone: string }> = {
  requested: { label: 'School asked', tone: 'bg-amber-100 text-amber-800' },
  draft: { label: 'Draft', tone: 'bg-gray-100 text-gray-700' },
  submitted: { label: 'With Meta', tone: 'bg-blue-100 text-blue-800' },
  approved: { label: 'Approved', tone: 'bg-green-100 text-green-800' },
  rejected: { label: 'Rejected', tone: 'bg-red-100 text-red-700' },
  paused: { label: 'Paused by Meta', tone: 'bg-orange-100 text-orange-800' },
}

export default function WhatsAppCreditsAdmin() {
  const { confirm, ConfirmDialog } = useConfirm()
  const [view, setView] = useState<View | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  const done = useCallback((msg: string) => { setNotice(msg); setError(''); setReloadKey(k => k + 1) }, [])

  useEffect(() => {
    let live = true
    send<View>('/api/platform/whatsapp').then(v => { if (live) setView(v) }).catch(e => live && setError((e as Error).message))
    return () => { live = false }
  }, [reloadKey])

  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Overview' }, { key: 'schools', label: 'Schools' }, { key: 'recharges', label: 'Recharges' },
    { key: 'templates', label: 'Templates' }, { key: 'pricing', label: 'Pricing' },
  ]

  return (
    <div className="min-h-screen bg-gray-50" data-testid="wa-admin">
      {ConfirmDialog}
      <div className="border-b border-gray-200 bg-white px-6 py-4">
        <h1 className="text-lg font-bold text-gray-900">WhatsApp Credits</h1>
        <p className="text-sm text-gray-500">Schools buy credits from WLYL and spend them on approved WhatsApp templates. Prices, packs and templates are set here.</p>
      </div>
      <div className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="wa-admin-error">{error}</p>}
        {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800" data-testid="wa-admin-notice">{notice}</p>}
        <div className="flex flex-wrap gap-1 border-b border-gray-200" role="tablist">
          {tabs.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => { setTab(t.key); setNotice(''); setError('') }}
              className={`px-3 py-2 text-sm border-b-2 -mb-px ${tab === t.key ? 'border-primary text-primary font-semibold' : 'border-transparent text-gray-600 hover:text-gray-900'}`}
              data-testid={`wa-admin-tab-${t.key}`}>{t.label}</button>
          ))}
          <Button variant="ghost" size="sm" className="ml-auto" onClick={reload} data-testid="wa-admin-refresh">Refresh</Button>
        </div>
        {!view ? <p className="text-sm text-gray-500" data-testid="wa-admin-loading">{error ? '' : 'Loading…'}</p> : (
          <>
            {tab === 'overview' && <Overview view={view} />}
            {tab === 'schools' && <Schools view={view} onDone={done} onError={setError} confirm={confirm} />}
            {tab === 'recharges' && <Recharges recharges={view.recharges} />}
            {tab === 'templates' && <Templates ready={view.ready.templates} onDone={done} onError={setError} confirm={confirm} reloadKey={reloadKey} />}
            {tab === 'pricing' && <Pricing settings={view.settings} onDone={done} onError={setError} />}
          </>
        )}
      </div>
    </div>
  )
}

type Confirm = ReturnType<typeof useConfirm>['confirm']
type Handlers = { onDone: (msg: string) => void; onError: (e: string) => void }

// ── Overview ────────────────────────────────────────────────────────────────────────────────────────────────────────

function TakingsRow({ label, v }: { label: string; v: Takings['month'] }) {
  return (
    <tr className="border-t border-gray-100">
      <td className="py-2 text-gray-700">{label}</td>
      <td className="py-2 text-right">{inr(v.revenue)}</td>
      <td className="py-2 text-right text-gray-500">{inr(v.gst)}</td>
      <td className="py-2 text-right">{n(v.messages)}</td>
      <td className="py-2 text-right text-gray-500">{inr(v.metaCost)}</td>
      <td className={`py-2 text-right font-semibold ${v.margin >= 0 ? 'text-green-700' : 'text-red-700'}`}>{inr(v.margin)}</td>
    </tr>
  )
}

function ReadyCheck({ ok, label, fix }: { ok: boolean; label: string; fix: string }) {
  return <li className="flex gap-2 text-sm"><span className={ok ? 'text-green-700' : 'text-amber-700'}>{ok ? 'Ready' : 'Not set'}</span><span className="text-gray-700">{label}{ok ? '' : `: ${fix}`}</span></li>
}

function Overview({ view }: { view: View }) {
  const { takings: t, ready } = view
  return (
    <div className="space-y-6" data-testid="wa-admin-overview">
      <ul className="rounded-lg border border-gray-200 bg-white p-4 space-y-1" data-testid="wa-admin-ready">
        <ReadyCheck ok={ready.sending} label="Sending messages" fix="set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Vercel" />
        <ReadyCheck ok={ready.templates} label="Sending templates to Meta" fix="set WHATSAPP_WABA_ID too" />
        <ReadyCheck ok={ready.payOnline} label="Schools paying online" fix="Cashfree payment links need to be switched on" />
      </ul>
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <table className="w-full text-sm" data-testid="wa-admin-takings">
          <thead><tr className="text-xs text-gray-500"><th className="text-left font-normal">Period</th><th className="text-right font-normal">Credits sold (before GST)</th><th className="text-right font-normal">GST</th><th className="text-right font-normal">Messages</th><th className="text-right font-normal">Meta’s cost (estimate)</th><th className="text-right font-normal">Margin</th></tr></thead>
          <tbody><TakingsRow label="This month" v={t.month} /><TakingsRow label="All time" v={t.allTime} /></tbody>
        </table>
        <p className="mt-3 text-xs text-gray-500">Schools hold {n(t.creditsOutstanding)} unused credits. Meta’s cost uses the per-message costs on the Pricing tab.</p>
      </div>
    </div>
  )
}

// ── Schools ─────────────────────────────────────────────────────────────────────────────────────────────────────────

type Detail = { balance: number; entries: LedgerEntry[]; recharges: Recharge[]; campaigns: CampaignSummary[] }

function Schools({ view, onDone, onError, confirm }: { view: View; confirm: Confirm } & Handlers) {
  const [open, setOpen] = useState<number | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState<'manual' | 'adjust'>('manual')
  const [form, setForm] = useState({ credits: '', bonus: '0', totalPaid: '', paymentRef: '', note: '', delta: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open === null) return
    let live = true
    send<Detail>(`/api/platform/whatsapp/schools/${open}`).then(d => { if (live) setDetail(d) }).catch(e => live && onError((e as Error).message))
    return () => { live = false }
  }, [open, onError, view])

  const rows = view.wallets.filter(w => !search.trim() || w.schoolName.toLowerCase().includes(search.trim().toLowerCase()))
  const school = view.wallets.find(w => w.schoolId === open)

  async function save() {
    if (open === null || !school) return
    const body = mode === 'manual'
      ? { mode, credits: Number(form.credits), bonus: Number(form.bonus || 0), totalPaid: Number(form.totalPaid), paymentRef: form.paymentRef, note: form.note || null }
      : { mode, delta: Number(form.delta), note: form.note }
    const what = mode === 'manual'
      ? `${school.schoolName} gets ${n(Number(form.credits) + Number(form.bonus || 0))} credits, recorded as ${inr(Number(form.totalPaid))} paid (ref ${form.paymentRef}).`
      : `${school.schoolName}’s balance changes by ${n(Number(form.delta))} credits.`
    if (!await confirm(what, { title: mode === 'manual' ? 'Record this payment?' : 'Change the balance?', confirmText: 'Confirm' })) return
    setBusy(true)
    try {
      await send(`/api/platform/whatsapp/schools/${open}/credits`, 'POST', body)
      setForm({ credits: '', bonus: '0', totalPaid: '', paymentRef: '', note: '', delta: '' })
      onDone(mode === 'manual' ? `Recorded the payment and added the credits to ${school.schoolName}.` : `Changed ${school.schoolName}’s balance.`)
    } catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  const KIND: Record<LedgerEntry['kind'], string> = { recharge: 'Recharge', bonus: 'Free credits', send: 'Sent', refund: 'Given back', adjust: 'Correction' }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]" data-testid="wa-admin-schools">
      <div className="space-y-2">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search a school" className={input} data-testid="wa-admin-school-search" />
        <div className="rounded-lg border border-gray-200 bg-white divide-y divide-gray-100">
          {rows.length === 0 && <p className="p-3 text-sm text-gray-500">No schools.</p>}
          {rows.map(w => (
            <button key={w.schoolId} type="button" onClick={() => { setOpen(w.schoolId); setDetail(null) }}
              className={`w-full text-left p-3 text-sm hover:bg-gray-50 ${open === w.schoolId ? 'bg-primary/5' : ''}`} data-testid={`wa-admin-school-${w.schoolId}`}>
              <div className="flex gap-2"><span className="font-semibold mr-auto">{w.schoolName}</span><span className={w.low ? 'text-amber-700' : 'text-gray-900'}>{n(w.balance)} credits</span></div>
              <p className="text-xs text-gray-500">{n(w.messagesThisMonth)} messages this month ({n(w.creditsUsedThisMonth)} credits). Paid {inr(w.paidTotal)} in all{w.lastRechargeAt ? `, last on ${day(w.lastRechargeAt)}` : ''}.</p>
            </button>
          ))}
        </div>
      </div>
      {school && (
        <div className="space-y-4" data-testid="wa-admin-school-detail">
          <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-gray-900">{school.schoolName}: {n(detail?.balance ?? school.balance)} credits</p>
            <div className="flex gap-3 text-sm">
              <label className="flex items-center gap-1"><input type="radio" checked={mode === 'manual'} onChange={() => setMode('manual')} data-testid="wa-admin-mode-manual" /> Paid another way</label>
              <label className="flex items-center gap-1"><input type="radio" checked={mode === 'adjust'} onChange={() => setMode('adjust')} data-testid="wa-admin-mode-adjust" /> Free credits or a correction</label>
            </div>
            {mode === 'manual' ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm">Credits<input type="number" value={form.credits} onChange={e => setForm({ ...form, credits: e.target.value })} className={input} data-testid="wa-admin-credits" /></label>
                <label className="text-sm">Free extra<input type="number" value={form.bonus} onChange={e => setForm({ ...form, bonus: e.target.value })} className={input} data-testid="wa-admin-bonus" /></label>
                <label className="text-sm">Total paid, with GST (₹)<input type="number" value={form.totalPaid} onChange={e => setForm({ ...form, totalPaid: e.target.value })} className={input} data-testid="wa-admin-total" /></label>
                <label className="text-sm">Payment reference<input value={form.paymentRef} onChange={e => setForm({ ...form, paymentRef: e.target.value })} className={input} data-testid="wa-admin-ref" /></label>
                <label className="text-sm sm:col-span-2">Note (optional)<input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} className={input} data-testid="wa-admin-note" /></label>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm">Credits (minus to take away)<input type="number" value={form.delta} onChange={e => setForm({ ...form, delta: e.target.value })} className={input} data-testid="wa-admin-delta" /></label>
                <label className="text-sm">Reason<input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} className={input} data-testid="wa-admin-reason" /></label>
              </div>
            )}
            <Button onClick={save} disabled={busy || (mode === 'manual' ? !form.credits || !form.totalPaid || form.paymentRef.trim().length < 3 : !form.delta || form.note.trim().length < 3)} data-testid="wa-admin-save-credits">
              {mode === 'manual' ? 'Record payment and add credits' : 'Change balance'}
            </Button>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-4">
            <p className="text-sm font-semibold mb-2">Credit history</p>
            {!detail ? <p className="text-xs text-gray-500">Loading…</p> : detail.entries.length === 0 ? <p className="text-xs text-gray-500">Nothing yet.</p> : (
              <ul className="text-xs divide-y divide-gray-100" data-testid="wa-admin-ledger">
                {detail.entries.map(e => (
                  <li key={e.id} className="py-1.5 flex gap-2">
                    <span className="mr-auto">{KIND[e.kind]}{e.note ? `: ${e.note}` : ''} <span className="text-gray-400">{e.by}</span></span>
                    <span className={e.delta > 0 ? 'text-green-700' : ''}>{e.delta > 0 ? '+' : ''}{n(e.delta)}</span>
                    <span className="w-16 text-right text-gray-500">{n(e.balanceAfter)}</span>
                    <span className="w-24 text-right text-gray-400">{day(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Recharges ───────────────────────────────────────────────────────────────────────────────────────────────────────

function Recharges({ recharges }: { recharges: Recharge[] }) {
  if (recharges.length === 0) return <p className="text-sm text-gray-500" data-testid="wa-admin-recharges-empty">No recharges yet.</p>
  return (
    <div className="rounded-lg border border-gray-200 bg-white overflow-x-auto">
      <table className="w-full text-sm" data-testid="wa-admin-recharges">
        <thead><tr className="text-xs text-gray-500 text-left"><th className="p-2 font-normal">School</th><th className="p-2 font-normal">Credits</th><th className="p-2 font-normal text-right">Before GST</th><th className="p-2 font-normal text-right">Total</th><th className="p-2 font-normal">How</th><th className="p-2 font-normal">Status</th><th className="p-2 font-normal">Date</th></tr></thead>
        <tbody>
          {recharges.map(r => (
            <tr key={r.id} className="border-t border-gray-100">
              <td className="p-2">{r.schoolName ?? `#${r.schoolId}`}</td>
              <td className="p-2">{n(r.credits)}{r.bonus ? ` + ${n(r.bonus)}` : ''}</td>
              <td className="p-2 text-right">{inr(r.amount)}</td>
              <td className="p-2 text-right">{inr(r.total)}</td>
              <td className="p-2 text-gray-600">{r.mode === 'online' ? 'Online' : `Manual${r.paymentRef ? ` (${r.paymentRef})` : ''}`}</td>
              <td className={`p-2 ${r.status === 'paid' ? 'text-green-700' : r.status === 'pending' ? 'text-amber-700' : 'text-gray-500'}`}>{r.status === 'paid' ? 'Paid' : r.status === 'pending' ? 'Waiting' : 'Cancelled'}</td>
              <td className="p-2 text-gray-500">{day(r.paidAt ?? r.at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Templates ───────────────────────────────────────────────────────────────────────────────────────────────────────

function Templates({ ready, onDone, onError, confirm, reloadKey }: { ready: boolean; confirm: Confirm; reloadKey: number } & Handlers) {
  const [list, setList] = useState<AdminTemplate[] | null>(null)
  const [editing, setEditing] = useState<{ id: number | null; draft: TemplateDraft } | null>(null)
  const [decline, setDecline] = useState<{ id: number; reason: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    send<{ templates: AdminTemplate[] }>('/api/platform/whatsapp/templates').then(r => { if (live) setList(r.templates) }).catch(e => live && onError((e as Error).message))
    return () => { live = false }
  }, [reloadKey, onError])

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true)
    try { await fn(); setEditing(null); setDecline(null); onDone(msg) }
    catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  const edit = (t: AdminTemplate) => setEditing({ id: t.id, draft: {
    label: t.label, kind: t.kind, category: t.category, language: t.language, header: t.header ?? '', body: t.body, footer: t.footer ?? '', variables: t.variables,
  } })
  const saveDraft = () => editing && run(
    () => editing.id === null ? send('/api/platform/whatsapp/templates', 'POST', templateBody(editing.draft)) : send(`/api/platform/whatsapp/templates/${editing.id}`, 'PUT', templateBody(editing.draft)),
    'Saved.')
  const submit = async (t: AdminTemplate) => {
    if (!await confirm(`“${t.label}” goes to Meta for approval as ${t.category === 'MARKETING' ? 'a promotional' : 'an information'} template. Its words can’t change once Meta has it.`, { title: 'Send to Meta?', confirmText: 'Send to Meta' })) return
    run(() => send(`/api/platform/whatsapp/templates/${t.id}/submit`, 'POST', {}), `Sent “${t.label}” to Meta.`)
  }
  const remove = async (t: AdminTemplate) => {
    if (!await confirm(`“${t.label}” will be deleted.`, { title: 'Delete template?', confirmText: 'Delete', destructive: true })) return
    run(() => send(`/api/platform/whatsapp/templates/${t.id}`, 'DELETE'), 'Deleted.')
  }

  const canEdit = (t: AdminTemplate) => ['draft', 'requested', 'rejected'].includes(t.status)
  const sorted = (list ?? []).slice().sort((a, b) => Number(b.status === 'requested') - Number(a.status === 'requested'))

  return (
    <div className="space-y-4" data-testid="wa-admin-templates">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEditing({ id: null, draft: EMPTY_TEMPLATE })} data-testid="wa-admin-template-new">New template</Button>
        <Button variant="outline" disabled={!ready || busy} onClick={() => run(() => send('/api/platform/whatsapp/templates/sync', 'POST', {}), 'Checked Meta for answers.')} data-testid="wa-admin-template-sync">Check Meta for answers</Button>
        {!ready && <span className="text-xs text-gray-500 self-center">Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_WABA_ID to send templates to Meta.</span>}
      </div>
      {editing && (
        <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-3" data-testid="wa-admin-template-editor">
          <TemplateEditor value={editing.draft} onChange={draft => setEditing({ ...editing, draft })} testid="wa-admin-template-form" />
          <div className="flex gap-2">
            <Button onClick={saveDraft} disabled={busy || !!draftProblem(editing.draft)} data-testid="wa-admin-template-save">Save</Button>
            <Button variant="ghost" onClick={() => setEditing(null)} data-testid="wa-admin-template-cancel">Cancel</Button>
          </div>
        </div>
      )}
      {!list ? <p className="text-sm text-gray-500">Loading…</p> : (
        <div className="space-y-2">
          {sorted.map(t => (
            <div key={t.id} className="rounded-lg border border-gray-200 bg-white p-3 text-sm space-y-2" data-testid={`wa-admin-template-${t.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold mr-auto">{t.label} <span className="font-normal text-gray-500">{KIND_LABEL[t.kind]}, {t.category === 'MARKETING' ? 'promotional' : 'information'}, {t.language}{t.schoolName ? `, for ${t.schoolName}` : ''}</span></span>
                <span className={`rounded px-2 py-0.5 text-xs ${STATUS[t.status].tone}`}>{STATUS[t.status].label}</span>
                {t.status === 'approved' && !t.active && <span className="rounded px-2 py-0.5 text-xs bg-gray-100 text-gray-600">Off</span>}
              </div>
              <p className="text-gray-700 whitespace-pre-wrap">{t.body}</p>
              <p className="text-xs text-gray-500 font-mono">{t.name}</p>
              {t.rejectionReason && <p className="text-xs text-red-600">{t.rejectionReason}</p>}
              <div className="flex flex-wrap gap-2">
                {canEdit(t) && <Button size="sm" variant="outline" onClick={() => edit(t)} data-testid={`wa-admin-template-${t.id}-edit`}>Edit</Button>}
                {canEdit(t) && <Button size="sm" disabled={!ready || busy} onClick={() => submit(t)} data-testid={`wa-admin-template-${t.id}-submit`}>Send to Meta</Button>}
                {t.status === 'requested' && <Button size="sm" variant="ghost" onClick={() => setDecline({ id: t.id, reason: '' })} data-testid={`wa-admin-template-${t.id}-decline`}>Turn down</Button>}
                {['approved', 'paused'].includes(t.status) && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => send(`/api/platform/whatsapp/templates/${t.id}`, 'PATCH', { active: !t.active }), t.active ? 'Switched off.' : 'Switched on.')} data-testid={`wa-admin-template-${t.id}-toggle`}>
                    {t.active ? 'Switch off' : 'Switch on'}
                  </Button>
                )}
                {canEdit(t) && <Button size="sm" variant="ghost" onClick={() => remove(t)} data-testid={`wa-admin-template-${t.id}-delete`}>Delete</Button>}
              </div>
              {decline?.id === t.id && (
                <div className="flex gap-2">
                  <input value={decline.reason} onChange={e => setDecline({ ...decline, reason: e.target.value })} placeholder="Why, so the school can fix it" className={input} data-testid={`wa-admin-template-${t.id}-reason`} />
                  <Button size="sm" disabled={busy || decline.reason.trim().length < 3} onClick={() => run(() => send(`/api/platform/whatsapp/templates/${t.id}/decline`, 'POST', { reason: decline.reason }), 'Turned down.')} data-testid={`wa-admin-template-${t.id}-decline-save`}>Turn down</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Pricing ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function Pricing({ settings, onDone, onError }: { settings: FullCreditSettings } & Handlers) {
  const [s, setS] = useState(settings)
  const [busy, setBusy] = useState(false)
  const num = (k: keyof FullCreditSettings) => (e: ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) })
  const marginU = s.pricePerCredit * s.creditsUtility - s.metaCostUtility
  const marginM = s.pricePerCredit * s.creditsMarketing - s.metaCostMarketing

  async function save() {
    setBusy(true)
    try {
      const { updatedBy: _by, updatedAt: _at, ...body } = s // eslint-disable-line @typescript-eslint/no-unused-vars
      await send('/api/platform/whatsapp/settings', 'PUT', body)
      onDone('Prices saved. New recharges and sends use them now.')
    } catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  const field = (k: keyof FullCreditSettings, label: string, step = '1') => (
    <label className="text-sm">{label}<input type="number" step={step} value={String(s[k])} onChange={num(k)} className={input} data-testid={`wa-admin-price-${k}`} /></label>
  )

  return (
    <div className="space-y-4 max-w-3xl" data-testid="wa-admin-pricing">
      <div className="rounded-lg border border-gray-200 bg-white p-4 grid gap-3 sm:grid-cols-3">
        {field('pricePerCredit', 'Price of a credit (₹)', '0.01')}
        {field('gstPercent', 'GST %', '0.01')}
        {field('lowBalanceCredits', 'Warn schools below (credits)')}
        {field('creditsUtility', 'Credits per information message')}
        {field('creditsMarketing', 'Credits per promotional message')}
        <span />
        {field('metaCostUtility', 'Meta’s cost, information message (₹)', '0.0001')}
        {field('metaCostMarketing', 'Meta’s cost, promotional message (₹)', '0.0001')}
        <span />
        {field('minRechargeCredits', 'Smallest recharge (credits)')}
        {field('maxRechargeCredits', 'Largest recharge (credits)')}
        <label className="flex items-center gap-2 text-sm self-end"><input type="checkbox" checked={s.salesOpen} onChange={e => setS({ ...s, salesOpen: e.target.checked })} data-testid="wa-admin-price-salesOpen" /> Schools can buy credits</label>
      </div>
      <p className="text-xs text-gray-500" data-testid="wa-admin-price-margin">
        Margin before GST: {inr(marginU)} on each information message, {inr(marginM)} on each promotional one.
      </p>
      <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-2">
        <p className="text-sm font-semibold">Packs</p>
        {s.packs.map((p, i) => (
          <div key={i} className="flex gap-2 items-end">
            <label className="text-sm">Credits<input type="number" value={p.credits} onChange={e => setS({ ...s, packs: s.packs.map((x, j) => j === i ? { ...x, credits: Number(e.target.value) } : x) })} className={input} data-testid={`wa-admin-pack-${i}-credits`} /></label>
            <label className="text-sm">Free extra<input type="number" value={p.bonus} onChange={e => setS({ ...s, packs: s.packs.map((x, j) => j === i ? { ...x, bonus: Number(e.target.value) } : x) })} className={input} data-testid={`wa-admin-pack-${i}-bonus`} /></label>
            <span className="text-xs text-gray-500 pb-2 w-40">{inr(p.credits * s.pricePerCredit * (1 + s.gstPercent / 100))} with GST</span>
            <Button variant="ghost" size="sm" onClick={() => setS({ ...s, packs: s.packs.filter((_, j) => j !== i) })} data-testid={`wa-admin-pack-${i}-remove`}>Remove</Button>
          </div>
        ))}
        {s.packs.length < 8 && <Button variant="outline" size="sm" onClick={() => setS({ ...s, packs: [...s.packs, { credits: s.minRechargeCredits, bonus: 0 }] })} data-testid="wa-admin-pack-add">Add a pack</Button>}
      </div>
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={busy} data-testid="wa-admin-price-save">Save prices</Button>
        {settings.updatedBy && <span className="text-xs text-gray-500">Last changed by {settings.updatedBy} on {day(settings.updatedAt)}</span>}
      </div>
    </div>
  )
}
