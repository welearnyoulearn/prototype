'use client'

import { useCallback, useEffect, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'

// Platform Admin → WhatsApp → Message templates. Each template is approved by Meta once, then every school
// can send it with no further approval. Schools only ever see approved ones.

type TemplateRow = {
  key: string; metaName: string; title: string; description: string; header: 'none' | 'image' | 'document'
  category: 'utility' | 'marketing'; status: 'not_submitted' | 'pending' | 'approved' | 'rejected' | 'disabled'
  rejectedReason: string | null; body: string; price: number
}
const STATUS: Record<TemplateRow['status'], { label: string; cls: string }> = {
  not_submitted: { label: 'Not submitted', cls: 'bg-gray-50 text-gray-700 border-gray-200' },
  pending: { label: 'Waiting for Meta', cls: 'bg-amber-50 text-amber-900 border-amber-200' },
  approved: { label: 'Approved — schools can send', cls: 'bg-green-50 text-green-800 border-green-200' },
  rejected: { label: 'Rejected', cls: 'bg-red-50 text-red-800 border-red-200' },
  disabled: { label: 'Switched off', cls: 'bg-gray-50 text-gray-700 border-gray-200' },
}
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

export default function TemplatesPanel() {
  const [data, setData] = useState<{ templates: TemplateRow[]; footer: string; metaConnected: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const load = useCallback(async () => {
    try { setData(await fetchJSON('/api/platform/whatsapp/templates')) } catch (e) { setMsg({ ok: false, text: errMsg(e) }) }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open
  useEffect(() => { load() }, [load])

  async function act(body: Record<string, unknown>, label: string) {
    setBusy(label); setMsg(null)
    try {
      const r = await fetchJSON<{ status?: string; updated?: number; missing?: string[] }>('/api/platform/whatsapp/templates', { method: 'POST', body: JSON.stringify(body) })
      const text = r.updated != null
        ? `Synced ${r.updated} templates from Meta.${r.missing?.length ? ` Not found at Meta: ${r.missing.join(', ')}.` : ''}`
        : r.status ? `Submitted — status: ${r.status}.` : 'Saved.'
      setMsg({ ok: true, text })
      load()
    } catch (e) { setMsg({ ok: false, text: errMsg(e) }) } finally { setBusy(null) }
  }

  return (
    <div className="wa-card p-4" data-testid="pwa-templates">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>Message templates</p>
          <p className="text-xs" style={{ color: 'var(--wa-muted)' }}>Approved by Meta once, then every school can send them without any approval. Schools only see approved ones.</p>
        </div>
        <button type="button" onClick={() => act({ action: 'sync' }, 'sync')} disabled={!data?.metaConnected || busy !== null} data-testid="pwa-templates-sync"
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">{busy === 'sync' ? 'Syncing…' : 'Sync from Meta'}</button>
      </div>
      {data && !data.metaConnected && (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="pwa-templates-not-connected">
          Meta is not connected (WHATSAPP_WABA_ID / WHATSAPP_ACCESS_TOKEN). Create the templates in WhatsApp Manager with the exact name and text below, then mark them approved here.
        </p>
      )}
      {msg && <p className={`mt-2 text-xs ${msg.ok ? 'text-green-700' : 'text-red-700'}`} role="status" data-testid="pwa-templates-msg">{msg.text}</p>}
      {!data ? <Skeleton className="mt-3 h-40 w-full" /> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm" data-testid="pwa-templates-table">
            <thead><tr className="text-xs" style={{ color: 'var(--wa-muted)' }}>
              <th className="py-2 font-medium">Template</th><th className="py-2 font-medium">Name at Meta · text</th>
              <th className="py-2 font-medium">Type</th><th className="py-2 font-medium">Status</th><th className="py-2" /></tr></thead>
            <tbody>{data.templates.map(t => (
              <tr key={t.key} style={{ borderTop: '1px solid var(--wa-grid)', color: 'var(--wa-ink)' }} className="align-top" data-testid={`pwa-template-${t.key}`}>
                <td className="py-2.5 pr-3"><span className="font-medium">{t.title}</span>
                  {t.header !== 'none' && <span className="block text-xs" style={{ color: 'var(--wa-muted)' }}>with {t.header === 'image' ? 'picture' : 'PDF'} — create in WhatsApp Manager</span>}</td>
                <td className="py-2.5 pr-3 text-xs" style={{ color: 'var(--wa-ink-2)' }}>
                  <code>{t.metaName}</code><span className="mt-1 block whitespace-pre-wrap">{t.body}</span><span className="mt-1 block italic">Footer: {data.footer}</span></td>
                <td className="py-2.5 pr-3 whitespace-nowrap">{t.category === 'utility' ? 'Utility' : 'Marketing'}
                  <span className="block text-xs" style={{ color: 'var(--wa-muted)' }}>{inr(t.price)} / message</span></td>
                <td className="py-2.5 pr-3">
                  <span className={`inline-block rounded-full border px-2 py-0.5 text-xs ${STATUS[t.status].cls}`} data-testid={`pwa-template-status-${t.key}`}>{STATUS[t.status].label}</span>
                  {t.rejectedReason && <span className="mt-1 block text-xs text-red-700">{t.rejectedReason}</span>}</td>
                <td className="py-2.5 text-right whitespace-nowrap">
                  {t.header === 'none' && (t.status === 'not_submitted' || t.status === 'rejected') && (
                    <button type="button" onClick={() => act({ action: 'submit', key: t.key }, t.key)} disabled={!data.metaConnected || busy !== null} data-testid={`pwa-template-submit-${t.key}`}
                      className="mr-1 rounded-md border border-gray-300 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50">Submit to Meta</button>
                  )}
                  <select aria-label={`Set status of ${t.title}`} value="" disabled={busy !== null} data-testid={`pwa-template-set-${t.key}`}
                    onChange={e => e.target.value && act({ action: 'set', key: t.key, status: e.target.value }, t.key)}
                    className="rounded-md border border-gray-300 px-1.5 py-1 text-xs">
                    <option value="">Set status…</option><option value="approved">Mark approved</option><option value="pending">Waiting for Meta</option>
                    <option value="rejected">Mark rejected</option><option value="disabled">Switch off</option>
                  </select>
                </td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}
