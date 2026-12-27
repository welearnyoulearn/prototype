'use client'

// School portal → Wellbeing (#656). The school names who answers a child's mood alert (the check-in stays hidden
// from students until it does), then sees each alert and marks it handled once someone has talked with the child.
// Daily answers are never shown here: only alerts.
import { useEffect, useState } from 'react'
import { HeartHandshake } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Responder, SchoolAlert } from '@/lib/mood/service'

type View = { responder: Responder | null; alerts: SchoolAlert[] }
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export default function WellbeingAlerts() {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', phone: '' })
  const [notes, setNotes] = useState<Record<number, string>>({})

  useEffect(() => {
    let cancelled = false
    fetch('/api/school/mood', { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error(String(res.status))
        const v = await res.json() as View
        if (cancelled) return
        setView(v)
        setForm({ name: v.responder?.name ?? '', email: v.responder?.email ?? '', phone: v.responder?.phone ?? '' })
        setEditing(!v.responder)
        setError('')
      })
      .catch(() => { if (!cancelled) setError('Could not load wellbeing alerts.') })
    return () => { cancelled = true }
  }, [reloadKey])

  async function post(body: Record<string, unknown>) {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/school/mood', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? String(res.status))
      setReloadKey(k => k + 1)
      return true
    } catch (e) {
      setError(e instanceof Error && e.message === 'Invalid request' ? 'Please check the name, email and phone.' : 'That didn’t save. Please try again.')
      return false
    } finally { setBusy(false) }
  }

  const open = view?.alerts.filter(a => !a.handledAt) ?? []
  const done = view?.alerts.filter(a => a.handledAt) ?? []

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5" data-testid="school-wellbeing">
      <div className="flex items-center gap-2">
        <HeartHandshake className="h-6 w-6 text-rose-600" aria-hidden="true" />
        <h2 className="text-xl font-bold text-gray-900">Wellbeing</h2>
      </div>
      {error && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{error}</p>}

      {view && (
        <section className="rounded-2xl border bg-white p-4 shadow-xs" data-testid="school-wellbeing-responder">
          <h3 className="font-semibold text-gray-900">Who responds to an alert</h3>
          {!editing && view.responder ? (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-700">
              <p>
                <span className="font-semibold">{view.responder.name}</span>
                {view.responder.email && <> · {view.responder.email}</>}
                {view.responder.phone && <> · {view.responder.phone}</>}
                . The class teacher is told too.
              </p>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)} data-testid="school-wellbeing-responder-edit">Change</Button>
            </div>
          ) : (
            <form className="mt-2 space-y-3" onSubmit={async e => {
              e.preventDefault()
              if (await post({ action: 'responder', name: form.name, email: form.email.trim() || null, phone: form.phone.trim() || null })) setEditing(false)
            }}>
              <p className="text-sm text-gray-600">
                Students see the daily check-in only after you name someone who will talk with a child the same day,
                such as the school counsellor or a trusted teacher. Their email gets each alert.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">Name and role
                  <input required minLength={2} maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                    className="mt-1 min-h-10 w-full rounded-lg border px-3" placeholder="Ms Latha, counsellor" data-testid="school-wellbeing-responder-name" />
                </label>
                <label className="text-sm">Email
                  <input type="email" maxLength={255} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}
                    className="mt-1 min-h-10 w-full rounded-lg border px-3" data-testid="school-wellbeing-responder-email" />
                </label>
                <label className="text-sm">Phone
                  <input inputMode="tel" maxLength={20} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}
                    className="mt-1 min-h-10 w-full rounded-lg border px-3" data-testid="school-wellbeing-responder-phone" />
                </label>
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={busy} data-testid="school-wellbeing-responder-save">{busy ? 'Saving…' : 'Save'}</Button>
                {view.responder && <Button type="button" variant="outline" onClick={() => setEditing(false)} data-testid="school-wellbeing-responder-cancel">Cancel</Button>}
              </div>
            </form>
          )}
        </section>
      )}

      {view && (
        <section className="rounded-2xl border bg-white p-4 shadow-xs" data-testid="school-wellbeing-open">
          <h3 className="font-semibold text-gray-900">Needs someone today ({open.length})</h3>
          {open.length === 0 && <p className="mt-1 text-sm text-gray-600">No open alerts.</p>}
          <ul className="mt-2 divide-y">
            {open.map(a => (
              <li key={a.id} className="py-3" data-testid={`school-wellbeing-alert-${a.id}`}>
                <p className="font-semibold text-gray-900">{a.studentName}{a.className && <span className="font-normal text-gray-600"> · {a.className}</span>}</p>
                <p className="text-sm text-gray-700">{a.label}{a.wantsTalk && <span className="font-semibold text-rose-700"> · asked to talk to someone at school</span>}</p>
                <p className="text-xs text-gray-500">{when(a.createdAt)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input value={notes[a.id] ?? ''} maxLength={300} onChange={e => setNotes({ ...notes, [a.id]: e.target.value })}
                    placeholder="Short note (optional), e.g. spoke with them at lunch" aria-label={`Note for ${a.studentName}`}
                    className="min-h-10 flex-1 rounded-lg border px-3 text-sm" data-testid={`school-wellbeing-note-${a.id}`} />
                  <Button size="sm" disabled={busy} onClick={() => post({ action: 'handled', alert_id: a.id, note: notes[a.id]?.trim() || null })}
                    data-testid={`school-wellbeing-handled-${a.id}`}>Someone talked with them</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {done.length > 0 && (
        <section className="rounded-2xl border bg-white p-4 shadow-xs" data-testid="school-wellbeing-done">
          <h3 className="font-semibold text-gray-900">Handled in the last 30 days</h3>
          <ul className="mt-2 divide-y text-sm">
            {done.map(a => (
              <li key={a.id} className="py-2 text-gray-700">
                <span className="font-semibold text-gray-900">{a.studentName}</span>{a.className && ` · ${a.className}`} · {a.label.toLowerCase()} · handled {when(a.handledAt!)}
                {a.handledNote && <span className="block text-gray-600">{a.handledNote}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-gray-500">The school sees alerts only, never a child’s daily answers. Alerts are kept for a year.</p>
    </div>
  )
}
