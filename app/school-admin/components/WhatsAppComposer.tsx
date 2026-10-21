'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ImageIcon, FileText, Paperclip, Users, X } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { useConfirm } from '@/components/ui/use-confirm'
import { fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'

// School Admin → WhatsApp → Send message. The school picks a ready-made template (approved by WhatsApp
// once, for every school), fills in the blanks, chooses who gets it, sees the exact text, the reach and
// the cost, and sends. Sending needs enough WhatsApp credit for every message.

type Var = { key: string; label: string; source: 'school' | 'recipient' | 'input'; maxLength: number; placeholder?: string }
type Template = { key: string; title: string; description: string; header: 'none' | 'image' | 'document'; body: string; price: number; vars: Var[] }
type TargetClass = { grade: string; section: string | null }
type Preview = {
  text: string; sendCount: number; price: number; cost: number; balance: number; available: number; canSend: boolean
  blocker: string | null; blockerMessage: string | null; missing: string[]
  recipients: { total: number; noPhone: number; optedOut: number; duplicates: number }
}
const AUDIENCES = [{ key: 'parents', label: 'Parents' }, { key: 'teachers', label: 'Teachers' }, { key: 'students', label: 'Students' }] as const
const MONEY_BLOCKERS = new Set(['no_credit', 'insufficient_credit'])

export default function WhatsAppComposer({ schoolId, onSent, onRecharge }: { schoolId: number; onSent: () => void; onRecharge: () => void }) {
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [classes, setClasses] = useState<TargetClass[]>([])
  const [key, setKey] = useState<string | null>(null)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [roles, setRoles] = useState<string[]>(['parents'])
  const [picked, setPicked] = useState<string[]>([])       // 'grade|section'; empty = whole school
  const [media, setMedia] = useState<{ id: string; name: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const { confirm, ConfirmDialog } = useConfirm()
  const fileRef = useRef<HTMLInputElement>(null)

  const loadTemplates = useCallback(async () => {
    setLoadError('')
    // Anything but a list (proxy page, error body) must not crash the screen: treat it as no templates.
    try { const r = await fetchJSON<unknown>('/api/whatsapp/templates'); setTemplates(Array.isArray(r) ? r as Template[] : []) }
    catch (e) { setLoadError(e instanceof Error ? e.message : 'Something went wrong') }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
  useEffect(() => { loadTemplates() }, [loadTemplates])
  useEffect(() => {
    fetch(`/api/classes?school_id=${schoolId}`).then(r => (r.ok ? r.json() : [])).then((rows: unknown) => {
      setClasses(Array.isArray(rows) ? (rows as TargetClass[]).map(c => ({ grade: String(c.grade), section: c.section ?? null })) : [])
    }).catch(() => setClasses([]))
  }, [schoolId])

  const t = templates?.find(x => x.key === key) ?? null
  const body = useMemo(() => t && {
    templateKey: t.key, inputs, audience: roles.length === 3 ? 'all' : roles.join(','),
    classes: picked.length ? picked.map(p => { const [grade, section] = p.split('|'); return { grade, section: section || null } }) : null,
    mediaId: media?.id ?? null, mediaName: media?.name ?? null,
  }, [t, inputs, roles, picked, media])

  // Live preview, debounced while typing.
  useEffect(() => {
    if (!body || roles.length === 0) return
    let cancelled = false
    const h = setTimeout(async () => {
      try {
        const p = await fetchJSON<Preview>('/api/whatsapp/campaigns/preview', { method: 'POST', body: JSON.stringify(body) })
        if (!cancelled) { setPreview(p); setPreviewError('') }
      } catch (e) { if (!cancelled) setPreviewError(e instanceof Error ? e.message : 'Could not preview') }
    }, 350)
    return () => { cancelled = true; clearTimeout(h) }
  }, [body, roles.length])

  function choose(k: string) {
    setKey(k); setInputs({}); setMedia(null); setPreview(null); setSendError('')
  }

  async function upload(file: File) {
    if (!t || t.header === 'none') return
    setUploading(true); setSendError('')
    try {
      const form = new FormData()
      form.append('file', file); form.append('kind', t.header)
      const res = await fetch('/api/whatsapp/media', { method: 'POST', body: form })
      const data = await res.json().catch(() => null) as { mediaId?: string; name?: string; error?: string } | null
      if (!res.ok || !data?.mediaId) throw new Error(data?.error || 'Upload failed')
      setMedia({ id: data.mediaId, name: data.name ?? file.name })
    } catch (e) { setSendError(e instanceof Error ? e.message : 'Upload failed') } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function send() {
    if (!body || !preview?.canSend || sending) return
    const ok = await confirm(
      `Send "${t!.title}" to ${preview.sendCount.toLocaleString('en-IN')} ${preview.sendCount === 1 ? 'person' : 'people'} on WhatsApp? Up to ${inr(preview.cost)} will be taken from your credit. Messages that fail are refunded.`,
      { title: 'Send on WhatsApp?', confirmText: 'Send now' })
    if (!ok) return
    setSending(true); setSendError('')
    try {
      await fetchJSON('/api/whatsapp/campaigns', { method: 'POST', body: JSON.stringify(body) })
      setKey(null); setInputs({}); setMedia(null); setPreview(null)
      onSent()
    } catch (e) { setSendError(e instanceof Error ? e.message : 'Could not send') } finally { setSending(false) }
  }

  if (loadError) return (
    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="wa-compose-error">
      Couldn&apos;t load message templates. <span className="text-xs">({loadError})</span>{' '}
      <button onClick={loadTemplates} data-testid="wa-compose-retry" className="font-medium underline">Try again</button>
    </p>
  )
  if (!templates) return <div className="grid gap-3 sm:grid-cols-3"><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
  if (templates.length === 0) return (
    <p className="rounded-lg border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-600" data-testid="wa-compose-no-templates">
      Message templates are still being approved by WhatsApp. They will appear here as soon as they are ready.
    </p>
  )

  const shown = body && roles.length > 0 ? preview : null
  const inputVars = t?.vars.filter(v => v.source === 'input') ?? []
  const autoVars = t?.vars.filter(v => v.source !== 'input') ?? []
  const grades = Array.from(new Set(classes.map(c => c.grade)))

  return (
    <div className="space-y-4" data-testid="wa-composer">
      {ConfirmDialog}
      <section>
        <p className="mb-2 text-sm font-semibold text-gray-800">1. Choose a message</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Message template">
          {templates.map(x => (
            <button key={x.key} type="button" role="radio" aria-checked={key === x.key} onClick={() => choose(x.key)} data-testid={`wa-template-${x.key}`}
              className={`rounded-xl border p-3 text-left transition ${key === x.key ? 'border-gray-900 ring-2 ring-gray-900' : 'border-gray-200 bg-white hover:border-gray-400'}`}>
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-gray-900">{x.title}</span>
                {x.header === 'image' && <ImageIcon size={15} aria-label="With picture" className="text-gray-500" />}
                {x.header === 'document' && <FileText size={15} aria-label="With PDF" className="text-gray-500" />}
              </span>
              <span className="mt-1 block text-xs text-gray-600">{x.description}</span>
              <span className="mt-1.5 block text-xs text-gray-500">{inr(x.price)} per person</span>
            </button>
          ))}
        </div>
      </section>

      {t && (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="space-y-4 lg:col-span-3">
            <section className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-sm font-semibold text-gray-800">2. Fill in the message</p>
              {autoVars.length > 0 && (
                <p className="mt-1 text-xs text-gray-500">Filled in automatically: {autoVars.map(v => v.source === 'school' ? 'your school name' : 'each person\'s name').join(', ')}.</p>
              )}
              <div className="mt-3 space-y-3">
                {inputVars.map(v => {
                  const val = inputs[v.key] ?? ''
                  const long = v.maxLength > 150
                  const common = {
                    value: val, maxLength: v.maxLength, placeholder: v.placeholder, 'data-testid': `wa-input-${v.key}`,
                    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setInputs(s => ({ ...s, [v.key]: e.target.value })),
                    className: 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm',
                  }
                  return (
                    <label key={v.key} className="block text-sm text-gray-700">{v.label}
                      {long ? <textarea rows={4} {...common} /> : <input {...common} />}
                      <span className="mt-0.5 block text-right text-[11px] text-gray-400">{val.length}/{v.maxLength}</span>
                    </label>
                  )
                })}
                {t.header !== 'none' && (
                  <div>
                    <p className="text-sm text-gray-700">{t.header === 'image' ? 'Picture (JPG or PNG, up to 4 MB)' : 'PDF (up to 4 MB)'}</p>
                    {media ? (
                      <p className="mt-1 flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm" data-testid="wa-media-attached">
                        <Paperclip size={14} aria-hidden />{media.name}
                        <button type="button" aria-label="Remove attachment" onClick={() => setMedia(null)} data-testid="wa-media-remove" className="ml-auto text-gray-500"><X size={14} /></button>
                      </p>
                    ) : (
                      <label className="mt-1 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-gray-400 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
                        <Paperclip size={14} aria-hidden />{uploading ? 'Uploading…' : t.header === 'image' ? 'Attach picture' : 'Attach PDF'}
                        <input ref={fileRef} type="file" className="sr-only" data-testid="wa-media-input" disabled={uploading}
                          accept={t.header === 'image' ? 'image/jpeg,image/png' : 'application/pdf'}
                          onChange={e => { const f = e.target.files?.[0]; if (f) upload(f) }} />
                      </label>
                    )}
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-sm font-semibold text-gray-800">3. Who should get it?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {AUDIENCES.map(a => {
                  const on = roles.includes(a.key)
                  return (
                    <button key={a.key} type="button" aria-pressed={on} data-testid={`wa-audience-${a.key}`}
                      onClick={() => setRoles(r => on ? r.filter(x => x !== a.key) : [...r, a.key])}
                      className={`rounded-full px-3 py-1.5 text-sm ${on ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700'}`}>{a.label}</button>
                  )
                })}
              </div>
              {roles.length === 0 && <p className="mt-2 text-xs text-red-700">Choose at least one group.</p>}
              <div className="mt-3">
                <p className="text-xs text-gray-600">Classes</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <button type="button" aria-pressed={picked.length === 0} onClick={() => setPicked([])} data-testid="wa-classes-all"
                    className={`rounded-md px-2.5 py-1 text-xs ${picked.length === 0 ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700'}`}>Whole school</button>
                  {grades.map(g => classes.filter(c => c.grade === g).map(c => {
                    const id = `${c.grade}|${c.section ?? ''}`
                    const on = picked.includes(id)
                    return (
                      <button key={id} type="button" aria-pressed={on} data-testid={`wa-class-${c.grade}-${c.section ?? 'all'}`}
                        onClick={() => setPicked(p => on ? p.filter(x => x !== id) : [...p, id])}
                        className={`rounded-md px-2.5 py-1 text-xs ${on ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700'}`}>
                        {c.grade}{c.section ? `-${c.section}` : ''}
                      </button>
                    )
                  }))}
                </div>
                {roles.includes('teachers') && picked.length > 0 && <p className="mt-1 text-[11px] text-gray-500">Teachers of the chosen classes.</p>}
              </div>
            </section>
          </div>

          <aside className="space-y-3 lg:col-span-2" data-testid="wa-preview">
            <p className="text-sm font-semibold text-gray-800">Preview</p>
            {t.vars.some(v => v.source === 'recipient') && <p className="-mt-2 text-xs text-gray-500" data-testid="wa-preview-example-note">Example for one person — each person sees their own name.</p>}
            <div className="rounded-xl bg-[#e7ddd3] p-3">
              <div className="rounded-lg bg-white p-3 text-sm text-gray-900 shadow-sm">
                {t.header !== 'none' && (
                  <div className="mb-2 flex h-24 items-center justify-center rounded-md bg-gray-100 text-xs text-gray-500">
                    {media ? media.name : t.header === 'image' ? 'Picture' : 'PDF'}
                  </div>
                )}
                <p className="whitespace-pre-wrap" data-testid="wa-preview-text">{shown?.text ?? t.body}</p>
                <p className="mt-2 text-[11px] text-gray-400">Reply STOP to stop these messages</p>
              </div>
            </div>
            {previewError && <p className="text-xs text-red-700" role="alert" data-testid="wa-preview-error">{previewError}</p>}
            {shown && (
              <div className="rounded-xl border border-gray-200 bg-white p-3 text-sm" data-testid="wa-preview-summary">
                <p className="flex items-center gap-2 font-semibold text-gray-900"><Users size={15} aria-hidden />
                  <span data-testid="wa-preview-count">{shown.sendCount.toLocaleString('en-IN')} {shown.sendCount === 1 ? 'person' : 'people'}</span></p>
                {(shown.recipients.noPhone + shown.recipients.optedOut + shown.recipients.duplicates) > 0 && (
                  <p className="mt-1 text-xs text-gray-600" data-testid="wa-preview-skipped">
                    Not sent to: {[
                      shown.recipients.noPhone && `${shown.recipients.noPhone} without a WhatsApp number`,
                      shown.recipients.duplicates && `${shown.recipients.duplicates} sharing a number (sent once)`,
                      shown.recipients.optedOut && `${shown.recipients.optedOut} who replied STOP`,
                    ].filter(Boolean).join(' · ')}
                  </p>
                )}
                <dl className="mt-2 space-y-1 tabular-nums">
                  <div className="flex justify-between"><dt className="text-gray-600">Cost</dt><dd data-testid="wa-preview-cost">{inr(shown.cost)}</dd></div>
                  <div className="flex justify-between"><dt className="text-gray-600">Credit available</dt>
                    <dd data-testid="wa-preview-available" className={shown.available < shown.cost ? 'text-red-700' : ''}>{shown.available < 0 ? '−' : ''}{inr(Math.abs(shown.available))}</dd></div>
                  {shown.canSend && <div className="flex justify-between text-xs text-gray-500"><dt>Credit after sending</dt><dd data-testid="wa-preview-after">{inr(Math.round((shown.available - shown.cost) * 100) / 100)}</dd></div>}
                </dl>
                {shown.blockerMessage && (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900" role="status" data-testid={`wa-blocker-${shown.blocker}`}>
                    {shown.blockerMessage}
                    {shown.blocker && MONEY_BLOCKERS.has(shown.blocker) && (
                      <button type="button" onClick={onRecharge} data-testid="wa-blocker-recharge" className="ml-1 font-semibold underline">Recharge</button>
                    )}
                  </p>
                )}
              </div>
            )}
            {sendError && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="wa-send-error">{sendError}</p>}
            <button type="button" onClick={send} disabled={!shown?.canSend || sending} data-testid="wa-send-btn"
              className="w-full rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {sending ? "Sending…" : shown?.canSend ? `Send to ${shown.sendCount.toLocaleString("en-IN")} · ${inr(shown.cost)}` : "Send"}
            </button>
          </aside>
        </div>
      )}
    </div>
  )
}
