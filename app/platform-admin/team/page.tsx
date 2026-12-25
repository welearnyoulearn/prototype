'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useConfirm } from '@/components/ui/use-confirm'
import { PERMISSIONS, ROLES, STAFF_ROLES, canManage, manageableRoles, type StaffRole } from '@/lib/staff/roles'
import { useStaff } from '../components/StaffContext'

// Platform Admin → Team: who works at WLYL, what each person may do, and adding, changing or switching off a person.

type Member = { id: number; full_name: string | null; email: string; status: string; platform_role: StaffRole | null; last_login_at: string | null; first_login: boolean }
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
const SELECT = 'h-9 rounded-md border border-input bg-white px-3 text-sm disabled:opacity-60'

async function call<T>(url: string, method = 'GET', body?: object): Promise<T> {
  const res = await fetch(url, { method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
  const d = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) throw new Error(d.error ?? 'Something went wrong')
  return d
}

export default function TeamPage() {
  const me = useStaff()
  const { confirm, ConfirmDialog } = useConfirm()
  const [people, setPeople] = useState<Member[] | null>(null)
  const [form, setForm] = useState({ full_name: '', email: '', platform_role: '' })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
  const roles = manageableRoles(me.role)

  const load = useCallback(() => call<Member[]>('/api/platform/admins').then(setPeople), [])
  const run = useCallback(async (work: () => Promise<string>) => {
    setBusy(true); setNote(null)
    try { setNote({ text: await work(), error: false }) } catch (e) { setNote({ text: e instanceof Error ? e.message : 'Something went wrong', error: true }) } finally { setBusy(false) }
  }, [])
  useEffect(() => { load().catch(e => setNote({ text: e instanceof Error ? e.message : 'Something went wrong', error: true })) }, [load])

  const nameOf = (p: Member) => p.full_name || p.email
  function add(e: React.FormEvent) {
    e.preventDefault()
    void run(async () => {
      const made = await call<Member & { emailSent: boolean }>('/api/platform/admins', 'POST', form)
      setForm({ full_name: '', email: '', platform_role: '' }); await load()
      return made.emailSent ? `${nameOf(made)} was added. A link to set a password is on its way to ${made.email}.` : `${nameOf(made)} was added, but the email could not be sent. Use “Send new link”.`
    })
  }
  async function change(p: Member, body: { platform_role?: StaffRole; status?: 'active' | 'inactive' }) {
    const off = body.status === 'inactive'
    const ok = await confirm(
      off ? `${nameOf(p)} is signed out now and cannot sign in again until you switch them on. Their open tickets go back to the team.`
        : body.status ? `${nameOf(p)} can sign in again.` : `${nameOf(p)} becomes ${ROLES[body.platform_role!].label}. It works from their next click.`,
      { title: off ? 'Switch off this person?' : body.status ? 'Switch on this person?' : 'Change role?', confirmText: off ? 'Switch off' : body.status ? 'Switch on' : 'Change role', destructive: off })
    if (ok) await run(async () => { await call(`/api/platform/admins/${p.id}`, 'PATCH', body); await load(); return 'Saved.' })
  }
  async function resend(p: Member) {
    if (!await confirm(`${nameOf(p)} is signed out everywhere and gets an email to set a new password. If they use two-step sign-in, it is turned off so they can set it up again.`, { title: 'Send a new sign-in link?', confirmText: 'Send link' })) return
    await run(async () => {
      const r = await call<{ emailSent: boolean }>(`/api/platform/admins/${p.id}/reset`, 'POST'); await load()
      if (!r.emailSent) throw new Error('The email could not be sent. Try again.')
      return `New link sent to ${p.email}.`
    })
  }

  return (
    <div className="max-w-6xl p-6" data-testid="team-page">
      {ConfirmDialog}
      <h1 className="text-xl font-bold text-gray-900">Team</h1>
      <p className="mt-1 text-sm text-gray-500">Everyone who works at WLYL. A person’s role decides what they see and can do here.</p>
      {note && <p role={note.error ? 'alert' : 'status'} data-testid="team-note" className={`mt-4 rounded-lg border px-3 py-2 text-sm ${note.error ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-800'}`}>{note.text}</p>}

      <form onSubmit={add} className="mt-5 rounded-2xl border border-border bg-white p-4 shadow-xs" data-testid="team-add">
        <h2 className="font-semibold">Add a person</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          <Input required minLength={2} maxLength={120} placeholder="Full name" aria-label="Full name" className="w-full bg-white sm:w-52" value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} data-testid="team-add-name" />
          <Input required type="email" placeholder="Work email" aria-label="Work email" className="w-full bg-white sm:w-64" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} data-testid="team-add-email" />
          <select required aria-label="Role" className={SELECT} value={form.platform_role} onChange={e => setForm({ ...form, platform_role: e.target.value })} data-testid="team-add-role">
            <option value="">Choose a role</option>{roles.map(r => <option key={r} value={r}>{ROLES[r].label}</option>)}
          </select>
          <Button type="submit" disabled={busy} data-testid="team-add-submit">Add person</Button>
        </div>
        {form.platform_role && <p className="mt-2 text-sm text-gray-600">{ROLES[form.platform_role as StaffRole].about}</p>}
      </form>

      {!people ? <p className="mt-6 text-sm text-gray-500">{note?.error ? '' : 'Loading…'}</p> : (
        <ul className="mt-5 divide-y divide-gray-100 rounded-2xl border border-border bg-white shadow-xs">
          {people.map(p => {
            const mine = p.id === me.id
            const allowed = !mine && (p.platform_role ? canManage(me.role, p.platform_role) : me.role === 'founder')
            const on = p.status === 'active'
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-4" data-testid={`team-member-${p.id}`}>
                <div className="min-w-0 flex-1 basis-56">
                  <p className={`font-medium ${on ? 'text-gray-900' : 'text-gray-500'}`}>{nameOf(p)}{mine && ' (you)'}</p>
                  <p className="break-all text-sm text-gray-500">{p.email}</p>
                  <p className="text-xs text-gray-500">{!on ? 'Switched off' : p.first_login ? 'Has not set a password yet' : p.last_login_at ? `Last signed in ${day(p.last_login_at)}` : 'Never signed in'}</p>
                </div>
                {allowed ? (
                  <select aria-label={`Role of ${nameOf(p)}`} className={SELECT} disabled={busy} value={p.platform_role ?? ''} onChange={e => void change(p, { platform_role: e.target.value as StaffRole })} data-testid={`team-role-${p.id}`}>
                    {!p.platform_role && <option value="">No role</option>}{roles.map(r => <option key={r} value={r}>{ROLES[r].label}</option>)}
                  </select>
                ) : <span className="text-sm text-gray-700">{p.platform_role ? ROLES[p.platform_role].label : 'No role'}</span>}
                {allowed && <div className="flex gap-2">
                  {on && <Button size="sm" variant="outline" disabled={busy} onClick={() => void resend(p)} data-testid={`team-resend-${p.id}`}>Send new link</Button>}
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(p, { status: on ? 'inactive' : 'active' })} data-testid={`team-switch-${p.id}`}>{on ? 'Switch off' : 'Switch on'}</Button>
                </div>}
              </li>
            )
          })}
        </ul>
      )}

      <details className="mt-6 rounded-2xl border border-border bg-white p-4 shadow-xs" data-testid="team-roles">
        <summary className="cursor-pointer font-semibold">What each role can do</summary>
        <dl className="mt-3 space-y-4 text-sm">{STAFF_ROLES.map(r => (
          <div key={r}><dt className="font-medium">{ROLES[r].label}</dt><dd className="text-gray-600">{ROLES[r].about}</dd>
            <dd><ul className="mt-1 list-disc pl-5 text-gray-600">{ROLES[r].can.map(p => <li key={p}>{PERMISSIONS[p]}</li>)}</ul></dd></div>))}</dl>
      </details>
    </div>
  )
}
