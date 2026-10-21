'use client'

import { useCallback, useEffect, useState } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useConfirm } from '@/components/ui/use-confirm'
import { fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'

// School Admin → WhatsApp → Sent messages: each message the school sent, its progress (refreshed every few
// seconds while sending — which also keeps the sending going), and every recipient's outcome.

type Counts = { pending: number; sent: number; delivered: number; read: number; failed: number; skipped: number }
type Campaign = {
  id: number; title: string; status: 'sending' | 'paused' | 'done' | 'cancelled'; pauseReason: string | null
  audience: string; classes: { grade: string; section: string | null }[] | null; total: number; price: number
  counts: Counts; spent: number; createdBy: string | null; createdAt: string; mediaName: string | null
}
type Recipient = { name: string | null; role: string; phone: string; status: string; reason: string | null; delivery: string | null }

const dateTimeIN = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const AUDIENCE: Record<string, string> = { all: 'Everyone', parents: 'Parents', teachers: 'Teachers', students: 'Students' }
const audienceText = (c: Campaign) => {
  const who = c.audience.split(',').map(a => AUDIENCE[a] ?? a).join(', ')
  return c.classes?.length ? `${who} · ${c.classes.map(x => x.section ? `${x.grade}-${x.section}` : `Class ${x.grade}`).join(', ')}` : `${who} · whole school`
}
const STATUS: Record<Campaign['status'], { label: string; cls: string }> = {
  sending: { label: 'Sending', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  paused: { label: 'Paused', cls: 'bg-amber-50 text-amber-900 border-amber-200' },
  done: { label: 'Finished', cls: 'bg-green-50 text-green-800 border-green-200' },
  cancelled: { label: 'Cancelled', cls: 'bg-gray-50 text-gray-700 border-gray-200' },
}
const REASON: Record<string, string> = {
  opted_out: 'Replied STOP', cancelled: 'Cancelled', template_unavailable: 'Template withdrawn', whatsapp_not_configured: 'Not sent (WhatsApp not connected)',
}

export default function WhatsAppCampaigns({ refreshKey, onRecharge }: { refreshKey: number; onRecharge: () => void }) {
  const [list, setList] = useState<Campaign[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Campaign | null>(null)
  const { confirm, ConfirmDialog } = useConfirm()

  const load = useCallback(async () => {
    try { const r = await fetchJSON<unknown>('/api/whatsapp/campaigns'); setList(Array.isArray(r) ? r as Campaign[] : []); setError('') }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong') }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / after a send
  useEffect(() => { load() }, [load, refreshKey])
  const active = list?.some(c => c.status === 'sending') ?? false
  useEffect(() => {
    if (!active) return
    const h = setInterval(load, 4000)
    return () => clearInterval(h)
  }, [active, load])

  async function cancel(c: Campaign) {
    const ok = await confirm(`Stop "${c.title}"? ${c.counts.pending} messages not yet sent will not go out and won't be charged.`, { title: 'Stop sending?', confirmText: 'Stop', destructive: true })
    if (!ok) return
    try { await fetchJSON(`/api/whatsapp/campaigns/${c.id}/cancel`, { method: 'POST' }); load() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not stop it') }
  }

  if (error && !list) return (
    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="wa-campaigns-error">
      Couldn&apos;t load sent messages. <button onClick={load} data-testid="wa-campaigns-retry" className="font-medium underline">Try again</button>
    </p>
  )
  if (!list) return <div className="space-y-2"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
  if (list.length === 0) return <p className="rounded-lg border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-600" data-testid="wa-campaigns-empty">You haven&apos;t sent any WhatsApp messages yet.</p>

  return (
    <div className="space-y-3" data-testid="wa-campaigns">
      {ConfirmDialog}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {list.map(c => {
        const done = c.counts.sent + c.counts.failed + c.counts.skipped
        const pct = c.total > 0 ? Math.round((done / c.total) * 100) : 100
        const s = STATUS[c.status]
        return (
          <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-4" data-testid={`wa-campaign-${c.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-gray-900">{c.title}</p>
                <p className="text-xs text-gray-600">{audienceText(c)} · {dateTimeIN(c.createdAt)}{c.createdBy ? ` · ${c.createdBy}` : ''}</p>
              </div>
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${s.cls}`} data-testid={`wa-campaign-status-${c.id}`}>{s.label}</span>
            </div>
            <div className="mt-3 h-2 rounded-full bg-gray-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
              <div className="h-2 rounded-full bg-gray-900" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-xs text-gray-700 tabular-nums" data-testid={`wa-campaign-counts-${c.id}`}>
              {c.counts.sent} sent · {c.counts.delivered} delivered · {c.counts.read} read
              {c.counts.failed > 0 && ` · ${c.counts.failed} failed (refunded)`}
              {c.counts.skipped > 0 && ` · ${c.counts.skipped} not sent`}
              {c.counts.pending > 0 && ` · ${c.counts.pending} waiting`}
              {' · '}{inr(c.spent)} used
            </p>
            {c.status === 'paused' && c.pauseReason === 'no_credit' && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status" data-testid={`wa-campaign-paused-${c.id}`}>
                Paused: your WhatsApp credit ran out. {c.counts.pending} messages will go out automatically after you recharge.
                <button type="button" onClick={onRecharge} className="ml-1 font-semibold underline" data-testid={`wa-campaign-recharge-${c.id}`}>Recharge</button>
              </p>
            )}
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => setOpen(c)} data-testid={`wa-campaign-view-${c.id}`} className="rounded-md border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50">See who got it</button>
              {(c.status === 'sending' || c.status === 'paused') && (
                <button type="button" onClick={() => cancel(c)} data-testid={`wa-campaign-cancel-${c.id}`} className="rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50">Stop sending</button>
              )}
            </div>
          </div>
        )
      })}
      <Sheet open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg" data-testid="wa-campaign-drawer">
          {open && <RecipientList campaign={open} />}
        </SheetContent>
      </Sheet>
    </div>
  )
}

function RecipientList({ campaign }: { campaign: Campaign }) {
  const [rows, setRows] = useState<Recipient[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetchJSON<{ recipients: Recipient[] }>(`/api/whatsapp/campaigns/${campaign.id}`)
      .then(d => setRows(d.recipients)).catch(e => setError(e instanceof Error ? e.message : 'Something went wrong'))
  }, [campaign.id])
  const outcome = (r: Recipient) => r.status === 'skipped' ? (REASON[r.reason ?? ''] ?? 'Not sent')
    : r.status === 'failed' ? 'Failed (refunded)'
    : r.status === 'sent' ? (r.delivery === 'read' ? 'Read' : r.delivery === 'delivered' ? 'Delivered' : r.delivery === 'failed' ? 'Failed (refunded)' : 'Sent')
    : 'Waiting'
  return (
    <>
      <SheetHeader><SheetTitle>{campaign.title}</SheetTitle><SheetDescription>{audienceText(campaign)}</SheetDescription></SheetHeader>
      <div className="px-4 pb-6">
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        {!rows && !error && <Skeleton className="h-40 w-full" />}
        {rows && (
          <table className="w-full text-left text-sm" data-testid="wa-recipients">
            <thead><tr className="text-xs text-gray-500"><th className="py-2 font-medium">Name</th><th className="py-2 font-medium">Number</th><th className="py-2 font-medium">Result</th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i} className="border-t border-gray-100">
                <td className="py-2">{r.name ?? '—'} <span className="text-xs capitalize text-gray-500">{r.role}</span></td>
                <td className="py-2 text-gray-600">{r.phone}</td>
                <td className="py-2">{outcome(r)}</td>
              </tr>))}</tbody>
          </table>
        )}
      </div>
    </>
  )
}
