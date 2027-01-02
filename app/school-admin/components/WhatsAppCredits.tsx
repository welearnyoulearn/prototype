'use client'

// School portal → WhatsApp (#696). The school buys WhatsApp credits from WLYL, picks an approved message layout
// (holiday, fees, exams, meetings, notices), fills in the blanks, chooses who gets it and sends. Each message takes
// credits from the balance; a message WhatsApp can't deliver gives its credits back. A school can also ask for a
// layout of its own, which WLYL checks and sends to Meta for approval.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageCircle, RefreshCw, Send, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/use-confirm'
import PayLinkPanel from '@/components/billing/PayLinkPanel'
import TemplateEditor, { EMPTY_TEMPLATE, KIND_LABEL, FILL_LABEL, draftProblem, templateBody, type TemplateDraft } from '@/components/whatsapp/TemplateEditor'
import { inr } from '@/lib/billingFormat'
import type { PayLinkView } from '@/lib/billingTypes'
import { rechargeProblem, rechargeQuote, renderBody, type Audience } from '@/lib/whatsappCredits/rules'
import type { CampaignSummary, Estimate, SchoolTemplate } from '@/lib/whatsappCredits/campaigns'
import type { LedgerEntry, Recharge } from '@/lib/whatsappCredits/store'
import type { SchoolRequest } from '@/lib/whatsappCredits/templates'

type Prices = {
  pricePerCredit: number; gstPercent: number; creditsUtility: number; creditsMarketing: number
  minRechargeCredits: number; maxRechargeCredits: number; packs: { credits: number; bonus: number }[]; salesOpen: boolean
}
type View = {
  balance: number; low: boolean; sendingReady: boolean; payOnline: boolean; prices: Prices
  templates: SchoolTemplate[]; campaigns: CampaignSummary[]; requests: SchoolRequest[]
}
type Tab = 'send' | 'sent' | 'credits' | 'request'
type Scope = 'all' | 'classes' | 'students' | 'staff'

const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm'
const n = (x: number) => x.toLocaleString('en-IN')
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : res.status === 403 ? 'Your role can’t do this. Ask the school admin.' : `Something went wrong (${res.status})`)
  return data as T
}

const STATUS_LABEL: Record<SchoolRequest['status'], string> = {
  requested: 'Waiting for WLYL', draft: 'Being checked', submitted: 'With Meta for approval', approved: 'Approved', rejected: 'Not approved', paused: 'Paused by Meta',
}

export default function WhatsAppCredits() {
  const { confirm, ConfirmDialog } = useConfirm()
  const [view, setView] = useState<View | null>(null)
  const [tab, setTab] = useState<Tab>('send')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])

  useEffect(() => {
    let live = true
    call<View>('/api/school/whatsapp').then(v => { if (live) { setView(v); setError('') } }).catch(e => live && setError((e as Error).message))
    return () => { live = false }
  }, [reloadKey])

  if (!view) {
    return <div className="p-6 text-sm text-gray-500" data-testid="wa-loading">{error || 'Loading WhatsApp…'}</div>
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'send', label: 'Send a message' }, { key: 'sent', label: 'Sent' }, { key: 'credits', label: 'Credits' }, { key: 'request', label: 'Ask for a template' },
  ]

  return (
    <div className="space-y-4 p-4 sm:p-6" data-testid="wa-credits">
      {ConfirmDialog}
      <div className="flex flex-wrap items-center gap-3">
        <MessageCircle className="w-6 h-6 text-green-600" aria-hidden="true" />
        <div className="mr-auto">
          <h1 className="text-xl font-semibold text-gray-900">WhatsApp</h1>
          <p className="text-sm text-gray-500">Send approved messages to parents and staff, paid with WhatsApp credits.</p>
        </div>
        <button type="button" onClick={() => setTab('credits')} className={`rounded-lg border px-3 py-2 text-left ${view.low ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-white'}`} data-testid="wa-balance">
          <span className="block text-xs text-gray-500">Credit balance</span>
          <span className="text-lg font-semibold text-gray-900">{n(view.balance)}</span>
        </button>
        <Button variant="outline" size="sm" onClick={reload} data-testid="wa-refresh"><RefreshCw className="w-4 h-4" aria-hidden="true" /> Refresh</Button>
      </div>

      {view.low && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="wa-low">Your credits are running low. Recharge so your messages keep going out.</p>}
      {!view.sendingReady && <p className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700" data-testid="wa-not-ready">WhatsApp sending isn’t switched on for WLYL yet. You can buy credits and prepare messages, and sending starts once it is.</p>}
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="wa-error">{error}</p>}
      {notice && <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800" role="status" data-testid="wa-notice">{notice}</p>}

      <div className="flex flex-wrap gap-1 border-b border-gray-200" role="tablist">
        {tabs.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => { setTab(t.key); setNotice(''); setError('') }}
            className={`px-3 py-2 text-sm border-b-2 -mb-px ${tab === t.key ? 'border-primary text-primary font-semibold' : 'border-transparent text-gray-600 hover:text-gray-900'}`}
            data-testid={`wa-tab-${t.key}`}>{t.label}</button>
        ))}
      </div>

      {tab === 'send' && <SendTab view={view} confirm={confirm} onSent={(msg) => { setNotice(msg); setTab('sent'); reload() }} onError={setError} goCredits={() => setTab('credits')} />}
      {tab === 'sent' && <SentTab campaigns={view.campaigns} confirm={confirm} onChange={(msg) => { setNotice(msg); reload() }} onError={setError} />}
      {tab === 'credits' && <CreditsTab view={view} onError={setError} reloadKey={reloadKey} />}
      {tab === 'request' && <RequestTab requests={view.requests} onDone={(msg) => { setNotice(msg); reload() }} onError={setError} />}
    </div>
  )
}

type Confirm = ReturnType<typeof useConfirm>['confirm']

// ── Send ────────────────────────────────────────────────────────────────────────────────────────────────────────────

function SendTab({ view, confirm, onSent, onError, goCredits }: {
  view: View; confirm: Confirm; onSent: (msg: string) => void; onError: (e: string) => void; goCredits: () => void
}) {
  const [templateId, setTemplateId] = useState<number | null>(view.templates[0]?.id ?? null)
  const [typed, setTyped] = useState<string[]>([])
  const [scope, setScope] = useState<Scope>('all')
  const [classIds, setClassIds] = useState<number[]>([])
  const [studentIds, setStudentIds] = useState<number[]>([])
  const [search, setSearch] = useState('')
  const [people, setPeople] = useState<{ classes: { id: number; label: string }[]; students: { id: number; name: string; className: string }[] } | null>(null)
  const [consent, setConsent] = useState(false)
  // The cost check answers for one exact send; change anything and it no longer shows.
  const [checked, setChecked] = useState<{ key: string; estimate: Estimate } | null>(null)
  const [busy, setBusy] = useState(false)

  const t = view.templates.find(x => x.id === templateId) ?? null
  function pickTemplate(id: number) { setTemplateId(id); setTyped([]); setConsent(false) }
  useEffect(() => {
    if ((scope === 'classes' || scope === 'students') && !people) {
      call<NonNullable<typeof people>>('/api/school/whatsapp/audience').then(setPeople).catch(e => onError((e as Error).message))
    }
  }, [scope, people, onError])

  const audience: Audience | null = scope === 'all' ? { kind: 'parents', scope: 'all' }
    : scope === 'staff' ? { kind: 'staff' }
    : scope === 'classes' ? (classIds.length ? { kind: 'parents', scope: 'classes', classIds } : null)
    : (studentIds.length ? { kind: 'parents', scope: 'students', studentIds } : null)

  const preview = t ? renderBody(t.body, t.variables.map((v, i) => v.fill === 'typed' ? (typed[i]?.trim() || `[${v.label}]`) : `[${FILL_LABEL[v.fill]}]`)) : ''
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (people?.students ?? []).filter(s => !q || s.name.toLowerCase().includes(q) || s.className.toLowerCase().includes(q)).slice(0, 50)
  }, [people, search])

  if (view.templates.length === 0) {
    return <p className="text-sm text-gray-600" data-testid="wa-no-templates">No approved templates yet. WLYL adds holiday, fee, exam and meeting templates once Meta approves them, and you can ask for your own.</p>
  }

  const body = () => ({ templateId, typed: (t?.variables ?? []).map((_, i) => typed[i] ?? ''), audience, ...(t?.category === 'MARKETING' ? { marketingConsent: consent } : {}) })
  const key = JSON.stringify({ templateId, typed, audience })
  const estimate = checked?.key === key ? checked.estimate : null

  async function check() {
    if (!audience) { onError('Choose who gets the message.'); return }
    setBusy(true); onError('')
    try { setChecked({ key, estimate: await call<Estimate>('/api/school/whatsapp/estimate', body()) }) }
    catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  async function send() {
    if (!estimate || !t) return
    if (!await confirm(`${n(estimate.recipients)} people get “${t.label}”. This uses ${n(estimate.credits)} credits, and a message WhatsApp can’t deliver gives its credits back.`,
      { title: 'Send on WhatsApp?', confirmText: `Send to ${n(estimate.recipients)}` })) return
    setBusy(true); onError('')
    try {
      const out = await call<{ recipients: number; credits: number; balance: number }>('/api/school/whatsapp/send', body())
      onSent(`Sending to ${n(out.recipients)} people. ${n(out.credits)} credits used, ${n(out.balance)} left.`)
    } catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  const toggle = (list: number[], id: number) => list.includes(id) ? list.filter(x => x !== id) : [...list, id]

  return (
    <div className="grid gap-6 lg:grid-cols-2" data-testid="wa-send">
      <div className="space-y-4">
        <label className="text-sm block">
          <span className="text-gray-700">Template</span>
          <select value={templateId ?? ''} onChange={e => pickTemplate(Number(e.target.value))} className={input} data-testid="wa-send-template">
            {view.templates.map(x => (
              <option key={x.id} value={x.id}>{KIND_LABEL[x.kind]}: {x.label}{x.category === 'MARKETING' ? ' (promotional)' : ''}{x.own ? ' (yours)' : ''}</option>
            ))}
          </select>
        </label>
        {t && (
          <p className="text-xs text-gray-500" data-testid="wa-send-cost">
            Each message costs {t.category === 'MARKETING' ? view.prices.creditsMarketing : view.prices.creditsUtility} credit{(t.category === 'MARKETING' ? view.prices.creditsMarketing : view.prices.creditsUtility) === 1 ? '' : 's'}.
            {t.variables.some(v => v.fill !== 'typed') && ' Names and classes are filled in for each person.'}
          </p>
        )}
        {t?.variables.map((v, i) => v.fill === 'typed' && (
          <label key={i} className="text-sm block">
            <span className="text-gray-700">{v.label}</span>
            <input value={typed[i] ?? ''} onChange={e => { const next = [...typed]; next[i] = e.target.value; setTyped(next) }} maxLength={500} placeholder={v.example} className={input} data-testid={`wa-send-field-${i + 1}`} />
          </label>
        ))}

        <fieldset className="space-y-2">
          <legend className="text-sm text-gray-700">Send to</legend>
          {([['all', 'All parents'], ['classes', 'Parents of chosen classes'], ['students', 'Parents of chosen students'], ['staff', 'All staff']] as [Scope, string][]).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input type="radio" name="wa-scope" checked={scope === k} onChange={() => setScope(k)} data-testid={`wa-send-scope-${k}`} /> {label}
            </label>
          ))}
        </fieldset>
        {scope === 'classes' && (
          <div className="max-h-48 overflow-y-auto rounded-md border border-gray-200 p-2 grid grid-cols-2 gap-1" data-testid="wa-send-classes">
            {!people && <span className="text-xs text-gray-500">Loading classes…</span>}
            {people?.classes.map(c => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={classIds.includes(c.id)} onChange={() => setClassIds(toggle(classIds, c.id))} data-testid={`wa-send-class-${c.id}`} /> {c.label}
              </label>
            ))}
          </div>
        )}
        {scope === 'students' && (
          <div className="space-y-2" data-testid="wa-send-students">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search a student or class" className={input} data-testid="wa-send-student-search" />
            <div className="max-h-56 overflow-y-auto rounded-md border border-gray-200 p-2 space-y-1">
              {!people && <span className="text-xs text-gray-500">Loading students…</span>}
              {matches.map(s => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={studentIds.includes(s.id)} onChange={() => setStudentIds(toggle(studentIds, s.id))} data-testid={`wa-send-student-${s.id}`} />
                  {s.name} <span className="text-xs text-gray-500">{s.className}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-500">{studentIds.length} chosen</p>
          </div>
        )}
        {t?.category === 'MARKETING' && (
          <label className="flex items-start gap-2 text-sm" data-testid="wa-send-consent-row">
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1" data-testid="wa-send-consent" />
            <span>These people agreed to get WhatsApp messages from the school. Promotional messages need that agreement.</span>
          </label>
        )}
      </div>

      <div className="space-y-3">
        <p className="text-sm text-gray-700">How it reads</p>
        <div className="rounded-lg bg-[#e7fbe6] p-3 text-sm text-gray-900 whitespace-pre-wrap" data-testid="wa-send-preview">
          {t?.header && <p className="font-semibold">{t.header}</p>}
          <p>{estimate?.preview ?? preview}</p>
          {t?.footer && <p className="text-xs text-gray-500 mt-1">{t.footer}</p>}
        </div>
        {estimate && (
          <div className="rounded-lg border border-gray-200 p-3 text-sm space-y-1" data-testid="wa-send-estimate">
            <p><strong>{n(estimate.recipients)}</strong> people, <strong>{n(estimate.credits)}</strong> credits ({estimate.creditsPerMessage} each).</p>
            {estimate.skipped > 0 && <p className="text-xs text-gray-500">{n(estimate.skipped)} have no usable phone number and are left out.</p>}
            <p className="text-xs text-gray-500">Balance {n(estimate.balance)}{estimate.enough ? `, ${n(estimate.balance - estimate.credits)} after sending.` : '.'}</p>
            {!estimate.enough && (
              <p className="text-amber-700">Not enough credits. <button type="button" onClick={goCredits} className="underline" data-testid="wa-send-recharge">Recharge</button></p>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="outline" onClick={check} disabled={busy || !t || !audience} data-testid="wa-send-check">Check cost</Button>
          <Button onClick={send} disabled={busy || !estimate || !estimate.enough || estimate.recipients === 0 || !view.sendingReady || (t?.category === 'MARKETING' && !consent)} data-testid="wa-send-go">
            <Send className="w-4 h-4" aria-hidden="true" /> Send
          </Button>
        </div>
      </div>
    </div>
  )
}

// ── Sent ────────────────────────────────────────────────────────────────────────────────────────────────────────────

function SentTab({ campaigns, confirm, onChange, onError }: {
  campaigns: CampaignSummary[]; confirm: Confirm; onChange: (msg: string) => void; onError: (e: string) => void
}) {
  const [failures, setFailures] = useState<{ id: number; rows: { name: string | null; phone: string; reason: string | null }[] } | null>(null)

  if (campaigns.length === 0) return <p className="text-sm text-gray-600" data-testid="wa-sent-empty">Nothing sent yet.</p>

  async function cancel(c: CampaignSummary) {
    if (!await confirm(`Messages that haven’t gone yet stop, and their credits come back.`, { title: 'Stop this send?', confirmText: 'Stop sending', destructive: true })) return
    try {
      const out = await call<{ cancelled: number; refunded: number }>(`/api/school/whatsapp/campaigns/${c.id}/cancel`, {})
      onChange(`Stopped ${n(out.cancelled)} messages and gave back ${n(out.refunded)} credits.`)
    } catch (e) { onError((e as Error).message) }
  }
  async function showFailures(c: CampaignSummary) {
    if (failures?.id === c.id) { setFailures(null); return }
    try { setFailures({ id: c.id, rows: (await call<{ failures: { name: string | null; phone: string; reason: string | null }[] }>(`/api/school/whatsapp/campaigns/${c.id}/failures`)).failures }) }
    catch (e) { onError((e as Error).message) }
  }

  return (
    <div className="space-y-3" data-testid="wa-sent">
      {campaigns.map(c => (
        <div key={c.id} className="rounded-lg border border-gray-200 p-3 text-sm space-y-2" data-testid={`wa-sent-${c.id}`}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-gray-900 mr-auto">{c.label} <span className="font-normal text-gray-500">to {c.audience}</span></p>
            <span className="text-xs text-gray-500">{when(c.at)}{c.by ? `, ${c.by}` : ''}</span>
          </div>
          <p className="text-gray-700 line-clamp-2">{c.preview}</p>
          <p className="text-xs text-gray-600">
            {n(c.recipients)} people: {n(c.counts.delivered + c.counts.read)} delivered, {n(c.counts.read)} read, {n(c.counts.sent)} sent, {n(c.counts.pending)} waiting,
            {' '}{n(c.counts.failed)} failed{c.counts.cancelled ? `, ${n(c.counts.cancelled)} stopped` : ''}.
            {' '}{n(c.creditsHeld - c.creditsRefunded)} credits used{c.creditsRefunded ? `, ${n(c.creditsRefunded)} given back` : ''}.
          </p>
          <div className="flex gap-2">
            {c.status === 'sending' && c.counts.pending > 0 && <Button variant="outline" size="sm" onClick={() => cancel(c)} data-testid={`wa-sent-${c.id}-cancel`}>Stop sending</Button>}
            {c.counts.failed > 0 && <Button variant="ghost" size="sm" onClick={() => showFailures(c)} data-testid={`wa-sent-${c.id}-failures`}>{failures?.id === c.id ? 'Hide failed' : 'Show failed'}</Button>}
          </div>
          {failures?.id === c.id && (
            <ul className="text-xs text-gray-600 space-y-1" data-testid={`wa-sent-${c.id}-failure-list`}>
              {failures.rows.map((f, i) => <li key={i}>{f.name ?? 'Unknown'} ({f.phone}): {f.reason ?? 'not delivered'}</li>)}
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}

// ── Credits ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function CreditsTab({ view, onError, reloadKey }: { view: View; onError: (e: string) => void; reloadKey: number }) {
  const p = view.prices
  const [credits, setCredits] = useState<number>(p.packs[0]?.credits ?? p.minRechargeCredits)
  const [custom, setCustom] = useState('')
  const [link, setLink] = useState<PayLinkView | null>(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<{ recharges: Recharge[]; entries: LedgerEntry[] } | null>(null)

  useEffect(() => {
    let live = true
    Promise.all([
      call<{ recharges: Recharge[] }>('/api/plan/whatsapp'),
      call<{ entries: LedgerEntry[] }>('/api/school/whatsapp/ledger').catch(() => ({ entries: [] as LedgerEntry[] })),
    ]).then(([r, l]) => { if (live) setHistory({ recharges: r.recharges, entries: l.entries }) }).catch(e => live && onError((e as Error).message))
    return () => { live = false }
  }, [reloadKey, onError])

  const chosen = custom ? Number(custom) : credits
  const problem = rechargeProblem(chosen, p)
  const quote = problem ? null : rechargeQuote(chosen, p)

  async function recharge() {
    setBusy(true); onError('')
    try { setLink((await call<{ link: PayLinkView }>('/api/plan/whatsapp/recharge', { credits: chosen })).link) }
    catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  const KIND: Record<LedgerEntry['kind'], string> = { recharge: 'Recharge', bonus: 'Free credits', send: 'Sent', refund: 'Given back', adjust: 'Correction' }

  return (
    <div className="grid gap-6 lg:grid-cols-2" data-testid="wa-credits-tab">
      <div className="space-y-4">
        <div>
          <p className="text-sm text-gray-700">Buy credits</p>
          <p className="text-xs text-gray-500">
            {inr(p.pricePerCredit)} a credit plus {p.gstPercent}% GST. An information message (holiday, fees, exams) costs {p.creditsUtility} credit{p.creditsUtility === 1 ? '' : 's'}, a promotional one {p.creditsMarketing}.
          </p>
        </div>
        {!p.salesOpen ? <p className="text-sm text-gray-600" data-testid="wa-credits-closed">Credits aren’t on sale right now. Please contact WLYL.</p> : (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              {p.packs.map(pk => (
                <button key={pk.credits} type="button" onClick={() => { setCredits(pk.credits); setCustom(''); setLink(null) }}
                  className={`rounded-lg border p-3 text-left ${!custom && credits === pk.credits ? 'border-primary bg-primary/5' : 'border-gray-200 bg-white hover:bg-gray-50'}`}
                  data-testid={`wa-pack-${pk.credits}`}>
                  <span className="block font-semibold text-gray-900">{n(pk.credits)} credits</span>
                  {pk.bonus > 0 && <span className="block text-xs text-green-700">+{n(pk.bonus)} free</span>}
                  <span className="block text-xs text-gray-500">{inr(rechargeQuote(pk.credits, p).totalPaise / 100)} with GST</span>
                </button>
              ))}
            </div>
            <label className="text-sm block">
              <span className="text-gray-700">Or another amount ({n(p.minRechargeCredits)} to {n(p.maxRechargeCredits)} credits)</span>
              <input type="number" inputMode="numeric" min={p.minRechargeCredits} max={p.maxRechargeCredits} value={custom} onChange={e => { setCustom(e.target.value); setLink(null) }} className={input} data-testid="wa-recharge-custom" />
            </label>
            {problem && custom && <p className="text-xs text-red-600" data-testid="wa-recharge-problem">{problem}</p>}
            {quote && (
              <div className="rounded-lg border border-gray-200 p-3 text-sm space-y-1" data-testid="wa-recharge-quote">
                <p>{n(quote.credits)} credits{quote.bonus ? ` + ${n(quote.bonus)} free` : ''}</p>
                <p className="text-xs text-gray-500">{inr(quote.basePaise / 100)} + GST {inr(quote.gstPaise / 100)}</p>
                <p className="font-semibold">Total {inr(quote.totalPaise / 100)}</p>
              </div>
            )}
            {!view.payOnline
              ? <p className="text-sm text-gray-600" data-testid="wa-recharge-offline">Online payment isn’t switched on yet. Contact WLYL to recharge by bank transfer.</p>
              : !link && <Button onClick={recharge} disabled={busy || !quote} data-testid="wa-recharge-go"><Wallet className="w-4 h-4" aria-hidden="true" /> Pay {quote ? inr(quote.totalPaise / 100) : ''}</Button>}
            {link && (
              <PayLinkPanel link={link} billTitle="WhatsApp credits" showPay testid="wa-recharge-link"
                note="The credits are added to your balance as soon as Cashfree confirms the payment." />
            )}
          </>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <p className="text-sm text-gray-700 mb-2">Recharges</p>
          {!history ? <p className="text-xs text-gray-500">Loading…</p> : history.recharges.length === 0 ? <p className="text-xs text-gray-500">No recharges yet.</p> : (
            <ul className="text-sm divide-y divide-gray-100" data-testid="wa-recharges">
              {history.recharges.map(r => (
                <li key={r.id} className="py-2 flex gap-2">
                  <span className="mr-auto">{n(r.credits)}{r.bonus ? ` + ${n(r.bonus)}` : ''} credits, {inr(r.total)}</span>
                  <span className={`text-xs ${r.status === 'paid' ? 'text-green-700' : r.status === 'pending' ? 'text-amber-700' : 'text-gray-500'}`}>
                    {r.status === 'paid' ? `Paid ${when(r.paidAt ?? r.at)}` : r.status === 'pending' ? 'Waiting for payment' : 'Cancelled'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="text-sm text-gray-700 mb-2">Credit history</p>
          {history && history.entries.length > 0 && (
            <ul className="text-xs divide-y divide-gray-100" data-testid="wa-ledger">
              {history.entries.map(e => (
                <li key={e.id} className="py-1.5 flex gap-2">
                  <span className="mr-auto">{KIND[e.kind]}{e.note ? `: ${e.note}` : ''}</span>
                  <span className={e.delta > 0 ? 'text-green-700' : 'text-gray-700'}>{e.delta > 0 ? '+' : ''}{n(e.delta)}</span>
                  <span className="w-16 text-right text-gray-500">{n(e.balanceAfter)}</span>
                  <span className="w-28 text-right text-gray-400">{when(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Ask for a template ──────────────────────────────────────────────────────────────────────────────────────────────

function RequestTab({ requests, onDone, onError }: { requests: SchoolRequest[]; onDone: (msg: string) => void; onError: (e: string) => void }) {
  const [draft, setDraft] = useState<TemplateDraft>(EMPTY_TEMPLATE)
  const [busy, setBusy] = useState(false)
  const problem = draftProblem(draft)

  async function submit() {
    setBusy(true); onError('')
    try {
      await call('/api/school/whatsapp/requests', templateBody(draft))
      setDraft(EMPTY_TEMPLATE)
      onDone('Sent to WLYL. We check it and send it to Meta for approval, which usually takes a day.')
    } catch (e) { onError((e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2" data-testid="wa-request">
      <div className="space-y-3">
        <p className="text-sm text-gray-600">Need a message the library doesn’t have? Write it here. WhatsApp only lets schools send layouts Meta has approved, so WLYL checks it and sends it to Meta for you.</p>
        <TemplateEditor value={draft} onChange={setDraft} testid="wa-request-form" />
        <Button onClick={submit} disabled={busy || !!problem} data-testid="wa-request-submit">Send for approval</Button>
      </div>
      <div>
        <p className="text-sm text-gray-700 mb-2">Your requests</p>
        {requests.length === 0 ? <p className="text-xs text-gray-500">None yet.</p> : (
          <ul className="space-y-2" data-testid="wa-requests">
            {requests.map(r => (
              <li key={r.id} className="rounded-lg border border-gray-200 p-3 text-sm" data-testid={`wa-request-${r.id}`}>
                <div className="flex gap-2"><span className="font-semibold mr-auto">{r.label}</span><span className="text-xs text-gray-500">{STATUS_LABEL[r.status]}</span></div>
                <p className="text-xs text-gray-600 line-clamp-2">{r.body}</p>
                {r.rejectionReason && <p className="text-xs text-red-600">{r.rejectionReason}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
