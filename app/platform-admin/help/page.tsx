'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useConfirm } from '@/components/ui/use-confirm'
import { APP_LABEL, AUDIENCE_LABEL, CATEGORY_LABEL, HELP_APPS, HELP_AUDIENCES, HELP_CATEGORIES, helpGuideInputSchema, type HelpGuideInput } from '@/lib/help/guides'
import { Loading } from '@/components/ui/loading'

type Guide = HelpGuideInput & { id: number; views: number; helpful_yes: number; helpful_no: number }
type SearchCount = { query: string; count: number }
type Data = { guides: Guide[]; topSearches: SearchCount[]; noResultSearches: SearchCount[] }

const BLANK: HelpGuideInput = { slug: '', title: '', summary: '', audience: 'school-admin', app: 'web', category: 'getting-started', keywords: '', steps: [{ text: '', image_url: null }], video_url: null, published: false }
const field = 'block text-sm font-medium text-gray-700'
const select = 'mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm'

async function uploadScreenshot(file: File): Promise<string> {
  const signRes = await fetch('/api/upload/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder: 'help-screenshots' }) })
  const sign = await signRes.json() as { signature?: string; timestamp?: number; cloud_name?: string; api_key?: string; error?: string }
  if (!signRes.ok || !sign.signature) throw new Error(sign.error ?? 'Could not start the upload')
  const form = new FormData()
  form.append('file', file)
  form.append('api_key', sign.api_key ?? '')
  form.append('timestamp', String(sign.timestamp))
  form.append('signature', sign.signature)
  form.append('folder', 'help-screenshots')
  const res = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloud_name}/image/upload`, { method: 'POST', body: form })
  const out = await res.json() as { secure_url?: string; error?: { message?: string } }
  if (!res.ok || !out.secure_url) throw new Error(out.error?.message ?? 'Upload failed')
  return out.secure_url
}

function Report({ title, rows, testid, empty }: { title: string; rows: SearchCount[]; testid: string; empty: string }) {
  return (
    <section className="rounded-2xl border border-border bg-white p-4 shadow-xs" data-testid={testid}>
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      {rows.length ? (
        <ol className="mt-2 space-y-1 text-sm">{rows.map(r => <li key={r.query} className="flex justify-between gap-3"><span className="truncate">{r.query}</span><span className="text-gray-500">{r.count}</span></li>)}</ol>
      ) : <p className="mt-2 text-sm text-gray-500">{empty}</p>}
    </section>
  )
}

export default function HelpAdminPage() {
  const { confirm, ConfirmDialog } = useConfirm()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ id: number | null; g: HelpGuideInput } | null>(null)
  const [busy, setBusy] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch('/api/platform/help').then(async r => {
      const body = await r.json() as Data & { error?: string }
      if (cancelled) return
      if (r.ok) { setData(body); setError('') } else setError(body.error ?? 'Could not load guides')
    }).catch(() => { if (!cancelled) setError('Could not load guides') })
    return () => { cancelled = true }
  }, [reloadKey])

  const set = (patch: Partial<HelpGuideInput>) => setEditing(e => e && { ...e, g: { ...e.g, ...patch } })
  const setStep = (i: number, patch: Partial<HelpGuideInput['steps'][number]>) =>
    setEditing(e => e && { ...e, g: { ...e.g, steps: e.g.steps.map((s, j) => j === i ? { ...s, ...patch } : s) } })
  const moveStep = (i: number, by: number) => setEditing(e => {
    if (!e) return e
    const steps = [...e.g.steps]
    const [s] = steps.splice(i, 1)
    steps.splice(i + by, 0, s)
    return { ...e, g: { ...e.g, steps } }
  })

  async function save() {
    if (!editing) return
    const parsed = helpGuideInputSchema.safeParse({ ...editing.g, video_url: editing.g.video_url || null })
    if (!parsed.success) { const i = parsed.error.issues[0]; setError(`${i?.path.join(' ') || 'Guide'}: ${i?.message}`); return }
    setBusy('save'); setError('')
    try {
      const res = await fetch(editing.id ? `/api/platform/help/${editing.id}` : '/api/platform/help', {
        method: editing.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.data),
      })
      const body = await res.json() as { error?: string }
      if (!res.ok) throw new Error(body.error ?? 'Save failed')
      setEditing(null); setReloadKey(k => k + 1)
    } catch (err) { setError((err as Error).message) } finally { setBusy('') }
  }

  async function remove(g: Guide) {
    if (!await confirm(`Delete "${g.title}"? This cannot be undone. To hide it instead, untick Published.`, { title: 'Delete guide?', confirmText: 'Delete', destructive: true })) return
    setBusy(`del-${g.id}`)
    const res = await fetch(`/api/platform/help/${g.id}`, { method: 'DELETE' }).catch(() => null)
    setBusy('')
    if (!res?.ok) setError('Delete failed. Please try again.'); else setReloadKey(k => k + 1)
  }

  async function addImage(i: number, file: File | undefined) {
    if (!file) return
    setBusy(`img-${i}`); setError('')
    try { setStep(i, { image_url: await uploadScreenshot(file) }) } catch (err) { setError((err as Error).message) } finally { setBusy('') }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {ConfirmDialog}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-6 py-4">
        <div>
          <h1 className="text-lg font-bold text-gray-900">Help Centre</h1>
          <p className="text-sm text-gray-500">Guides shown at <Link href="/help" target="_blank" className="underline">/help</Link> to everyone, no login needed. Only published guides are shown.</p>
        </div>
        {!editing && <Button onClick={() => setEditing({ id: null, g: BLANK })} data-testid="help-admin-new"><Plus aria-hidden="true" />New guide</Button>}
      </div>

      <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="help-admin-error">{error}</p>}

        {editing ? (
          <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-xs" data-testid="help-admin-editor">
            <h2 className="font-semibold text-gray-900">{editing.id ? 'Edit guide' : 'New guide'}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={field}>Title<Input className="mt-1" value={editing.g.title} onChange={e => set({ title: e.target.value })} placeholder="How to set up fees" data-testid="help-admin-title" /></label>
              <label className={field}>Link name (/help/…)<Input className="mt-1" value={editing.g.slug} onChange={e => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-') })} placeholder="fee-setup" data-testid="help-admin-slug" /></label>
              <label className={field}>For<select className={select} value={editing.g.audience} onChange={e => set({ audience: e.target.value as HelpGuideInput['audience'] })} data-testid="help-admin-audience">
                {HELP_AUDIENCES.map(a => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}</select></label>
              <label className={field}>Where<select className={select} value={editing.g.app} onChange={e => set({ app: e.target.value as HelpGuideInput['app'] })} data-testid="help-admin-app">
                {HELP_APPS.map(a => <option key={a} value={a}>{APP_LABEL[a]}</option>)}</select></label>
              <label className={field}>Topic (sidebar section)<select className={select} value={editing.g.category} onChange={e => set({ category: e.target.value as HelpGuideInput['category'] })} data-testid="help-admin-category">
                {HELP_CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></label>
            </div>
            <label className={field}>One-line answer<Input className="mt-1" value={editing.g.summary} onChange={e => set({ summary: e.target.value })} data-testid="help-admin-summary" /></label>
            <label className={field}>Words people type (comma separated — helps search understand plain wording)
              <Textarea className="mt-1" rows={2} value={editing.g.keywords} onChange={e => set({ keywords: e.target.value })} placeholder="fees not showing, fee structure, tuition" data-testid="help-admin-keywords" /></label>
            <label className={field}>YouTube video link (optional)<Input className="mt-1" value={editing.g.video_url ?? ''} onChange={e => set({ video_url: e.target.value })} placeholder="https://youtu.be/…" data-testid="help-admin-video" /></label>

            <fieldset className="space-y-3">
              <legend className={field}>Steps</legend>
              {editing.g.steps.map((s, i) => (
                <div key={i} className="rounded-md border border-gray-200 p-3" data-testid={`help-admin-step-${i}`}>
                  <div className="flex gap-2">
                    <span className="pt-2 text-sm font-semibold text-gray-500">{i + 1}.</span>
                    <Textarea rows={2} value={s.text} onChange={e => setStep(i, { text: e.target.value })} aria-label={`Step ${i + 1}`} data-testid={`help-admin-step-text-${i}`} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 pl-5">
                    {s.image_url
                      // eslint-disable-next-line @next/next/no-img-element -- Cloudinary thumbnail
                      ? <><img src={s.image_url} alt="" className="h-16 rounded border" /><Button size="sm" variant="outline" onClick={() => setStep(i, { image_url: null })} data-testid={`help-admin-step-image-remove-${i}`}>Remove screenshot</Button></>
                      : <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-300 px-2.5 py-1 text-sm text-gray-700 hover:bg-gray-50">
                          <ImagePlus className="size-4" aria-hidden="true" />{busy === `img-${i}` ? 'Uploading…' : 'Add screenshot'}
                          <input type="file" accept="image/*" className="sr-only" disabled={!!busy} onChange={e => addImage(i, e.target.files?.[0])} data-testid={`help-admin-step-image-${i}`} />
                        </label>}
                    <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => moveStep(i, -1)} aria-label={`Move step ${i + 1} up`} data-testid={`help-admin-step-up-${i}`}><ArrowUp aria-hidden="true" /></Button>
                    <Button size="sm" variant="ghost" disabled={i === editing.g.steps.length - 1} onClick={() => moveStep(i, 1)} aria-label={`Move step ${i + 1} down`} data-testid={`help-admin-step-down-${i}`}><ArrowDown aria-hidden="true" /></Button>
                    <Button size="sm" variant="ghost" disabled={editing.g.steps.length === 1} onClick={() => set({ steps: editing.g.steps.filter((_, j) => j !== i) })} aria-label={`Delete step ${i + 1}`} data-testid={`help-admin-step-delete-${i}`}><Trash2 aria-hidden="true" /></Button>
                  </div>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={() => set({ steps: [...editing.g.steps, { text: '', image_url: null }] })} data-testid="help-admin-step-add"><Plus aria-hidden="true" />Add step</Button>
            </fieldset>

            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={editing.g.published} onChange={e => set({ published: e.target.checked })} data-testid="help-admin-published" />Published (visible on /help)
            </label>
            <div className="flex gap-2">
              <Button onClick={save} disabled={busy === 'save'} data-testid="help-admin-save">{busy === 'save' ? 'Saving…' : 'Save guide'}</Button>
              <Button variant="outline" onClick={() => { setEditing(null); setError('') }} data-testid="help-admin-cancel">Cancel</Button>
            </div>
          </section>
        ) : (
          <>
            {data && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Report title="Top searches (30 days)" rows={data.topSearches} testid="help-admin-top-searches" empty="No searches yet." />
                <Report title="Searches with no result — write these guides next" rows={data.noResultSearches} testid="help-admin-no-results" empty="Every search found a guide." />
              </div>
            )}
            {!data && !error && <Loading inline />}
            {data && (
              <div className="overflow-x-auto rounded-2xl border border-border bg-white shadow-xs">
                <table className="w-full text-sm" data-testid="help-admin-guides">
                  <thead className="border-b border-gray-200 text-left text-gray-500">
                    <tr><th className="px-4 py-2 font-medium">Guide</th><th className="px-4 py-2 font-medium">For</th><th className="px-4 py-2 font-medium">Views</th><th className="px-4 py-2 font-medium">Helpful</th><th className="px-4 py-2" /></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.guides.map(g => (
                      <tr key={g.id} data-testid={`help-admin-row-${g.slug}`}>
                        <td className="px-4 py-2">
                          <span className="font-medium text-gray-900">{g.title}</span>
                          {!g.published && <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-700">Draft</span>}
                          <span className="block text-xs text-gray-500">{APP_LABEL[g.app]} · {g.steps.length} steps{g.steps.some(s => !s.image_url) ? ' · screenshots missing' : ''}</span>
                        </td>
                        <td className="px-4 py-2 text-gray-600">{AUDIENCE_LABEL[g.audience]}<span className="block text-xs text-muted-foreground">{CATEGORY_LABEL[g.category]}</span></td>
                        <td className="px-4 py-2 text-gray-600">{g.views}</td>
                        <td className="px-4 py-2 text-gray-600">👍 {g.helpful_yes} · 👎 {g.helpful_no}</td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          {g.published && <Link href={`/help/${g.slug}`} target="_blank" className="mr-2 inline-flex items-center text-gray-500" aria-label={`Open ${g.title}`} data-testid={`help-admin-open-${g.slug}`}><ExternalLink className="size-4" aria-hidden="true" /></Link>}
                          <Button size="sm" variant="outline" onClick={() => setEditing({ id: g.id, g: { slug: g.slug, title: g.title, summary: g.summary, audience: g.audience, app: g.app, category: g.category, keywords: g.keywords, steps: g.steps, video_url: g.video_url, published: g.published } })} data-testid={`help-admin-edit-${g.slug}`}>Edit</Button>
                          <Button size="sm" variant="ghost" disabled={busy === `del-${g.id}`} onClick={() => remove(g)} aria-label={`Delete ${g.title}`} data-testid={`help-admin-delete-${g.slug}`}><Trash2 aria-hidden="true" /></Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
