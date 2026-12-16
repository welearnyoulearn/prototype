'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/use-confirm'

// Platform Admin → Community (#584): the moderation queue. Held-back text (care, grooming), anything reported and
// anything auto-hidden after reports, oldest action first. Every action is logged; Warn notifies the student,
// Mute stops them writing for 7 days.

type Item = {
  targetType: 'post' | 'comment' | 'message'; targetId: number; flag: string | null; reportCount: number; body: string
  author: { id: number; name: string; grade: string; school: string; city: string; schoolId: number }; createdAt: string; reasons: string[]
}
type Action = 'hide' | 'restore' | 'warn' | 'mute'

const FLAG_STYLE: Record<string, string> = {
  care: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  grooming: 'border-red-300 bg-red-50 text-red-800',
  reported: 'border-amber-200 bg-amber-50 text-amber-800',
}
const ACTIONS: { action: Action; label: string; variant: 'outline' | 'destructive' }[] = [
  { action: 'hide', label: 'Hide', variant: 'outline' },
  { action: 'restore', label: 'Restore', variant: 'outline' },
  { action: 'warn', label: 'Warn', variant: 'outline' },
  { action: 'mute', label: 'Mute 7 days', variant: 'destructive' },
]

export default function PlatformCommunityPage() {
  const { confirm, ConfirmDialog } = useConfirm()
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch('/api/platform/community/moderation?status=open', { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error(String(res.status))
        return (await res.json() as { items: Item[] }).items
      })
      .then(list => { if (!cancelled) { setItems(list); setError('') } })
      .catch(() => { if (!cancelled) setError('Could not load the moderation queue.') })
    return () => { cancelled = true }
  }, [reloadKey])

  async function act(it: Item, action: Action) {
    if (action === 'mute' && !await confirm(`${it.author.name} won’t be able to post, reply or chat for 7 days. They can still read.`, { title: 'Mute this student?', confirmText: 'Mute 7 days', destructive: true })) return
    const key = `${it.targetType}-${it.targetId}`
    setBusy(key)
    try {
      const res = await fetch('/api/platform/community/moderation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType: it.targetType, targetId: it.targetId, action }),
      })
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? String(res.status))
      setReloadKey(k => k + 1)
    } catch (err) {
      setError(`That did not work: ${(err as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {ConfirmDialog}
      <div className="border-b border-gray-200 bg-white px-6 py-4">
        <h1 className="text-lg font-bold text-gray-900">Community moderation</h1>
        <p className="text-sm text-gray-500">Held-back and reported posts, replies and chat messages from Student Community. Care items mean a child may need support: tell their school.</p>
      </div>
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6">
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="community-mod-error">{error}</p>}
        {items === null && !error && <p className="text-sm text-gray-500">Loading…</p>}
        {items?.length === 0 && <p className="text-sm text-gray-500" data-testid="community-mod-empty">Nothing waiting. 🎉</p>}
        {items?.map(it => {
          const key = `${it.targetType}-${it.targetId}`
          const flag = it.flag ?? (it.reportCount > 0 ? 'reported' : null)
          return (
            <article key={key} className="rounded-lg border border-gray-200 bg-white p-4" data-testid={`community-mod-item-${key}`}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 font-medium capitalize text-gray-700">{it.targetType}</span>
                {flag && <span className={`rounded-full border px-2 py-0.5 font-semibold capitalize ${FLAG_STYLE[flag] ?? 'border-gray-200 bg-gray-50 text-gray-700'}`} data-testid={`community-mod-flag-${key}`}>{flag}</span>}
                {it.reportCount > 0 && <span className="text-gray-500">{it.reportCount} {it.reportCount === 1 ? 'report' : 'reports'}</span>}
                <span className="text-gray-400">{new Date(it.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-900">{it.body}</p>
              <p className="mt-2 text-xs text-gray-600">
                {it.author.name} (#{it.author.id}) · Class {it.author.grade} · {it.author.school}{it.author.city ? `, ${it.author.city}` : ''} (school #{it.author.schoolId})
              </p>
              {it.reasons.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs text-gray-600">{it.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {ACTIONS.map(a => (
                  <Button key={a.action} size="sm" variant={a.variant} disabled={busy === key} onClick={() => act(it, a.action)} data-testid={`community-mod-${a.action}-${key}`}>
                    {a.label}
                  </Button>
                ))}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
