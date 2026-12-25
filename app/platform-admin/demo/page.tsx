'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DEMO_ROLE_LABEL, DEMO_SIGN_IN_PATH, type Demo } from '@/lib/staff/demo'
import { SUPPORT_ROLES, type SupportRole } from '@/lib/support/rules'
import { useStaff } from '../components/StaffContext'
import { Loading } from '@/components/ui/loading'

// Platform Admin → Demo School: sign in to a school with invented data on the test website and see what the customer sees.

type Form = Omit<Demo, 'logins'> & { logins: Record<SupportRole, { login: string; password: string }> }
const toForm = (d: Demo | null): Form => ({
  site_url: d?.site_url ?? '', school_name: d?.school_name ?? '', note: d?.note ?? '',
  logins: Object.fromEntries(SUPPORT_ROLES.map(r => { const l = d?.logins.find(x => x.role === r); return [r, { login: l?.login ?? '', password: l?.password ?? '' }] })) as Form['logins'],
})

// useSearchParams needs a Suspense boundary for the production build.
export default function DemoSchoolPage() {
  return <Suspense><DemoSchool /></Suspense>
}

function DemoSchool() {
  const { can } = useStaff()
  const [demo, setDemo] = useState<Demo | null | undefined>()
  const [form, setForm] = useState<Form | null>(null)
  const [shown, setShown] = useState<SupportRole | null>(null)
  const [copied, setCopied] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // A ticket links here with the role of the person who raised it, so that sign-in comes first.
  const first = useSearchParams().get('role')
  useEffect(() => {
    let live = true
    fetch('/api/platform/demo', { cache: 'no-store' }).then(async r => { if (!r.ok) throw new Error(); const d = await r.json() as { demo: Demo | null }; if (live) setDemo(d.demo) })
      .catch(() => { if (live) setError('Could not load the demo school. Refresh to try again.') })
    return () => { live = false }
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    setBusy(true); setError('')
    try {
      const logins = SUPPORT_ROLES.filter(r => form.logins[r].login || form.logins[r].password).map(role => ({ role, ...form.logins[role] }))
      const res = await fetch('/api/platform/demo', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, logins }) })
      const d = await res.json().catch(() => ({})) as { demo?: Demo; error?: string }
      if (!res.ok || !d.demo) throw new Error(d.error ?? 'Could not save')
      setDemo(d.demo); setForm(null)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save') } finally { setBusy(false) }
  }
  const copy = (key: string, value: string) => void navigator.clipboard.writeText(value).then(() => setCopied(key)).catch(() => setError('Could not copy. Select the text instead.'))
  const logins = [...(demo?.logins ?? [])].sort((a, b) => Number(b.role === first) - Number(a.role === first))

  return (
    <div className="mx-auto w-full max-w-6xl p-6" data-testid="demo-school">
      <h1 className="text-xl font-bold text-gray-900">Demo School</h1>
      <p className="mt-1 text-sm text-gray-500">A school with invented data on our test website. Sign in as the same kind of person who asked, do what they did, and see the problem yourself.</p>
      {error && <p role="alert" data-testid="demo-error" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {demo === undefined ? !error && <Loading inline /> : form ? (
        <form onSubmit={save} className="mt-5 space-y-4 rounded-2xl border border-border bg-white p-5 shadow-xs" data-testid="demo-form">
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Everyone in support, sales, onboarding and technical can read these passwords. Use a demo school only, never a real school’s sign-in.</p>
          <label className="block text-sm">Test website address<Input required className="mt-1 bg-white" placeholder="https://" value={form.site_url} onChange={e => setForm({ ...form, site_url: e.target.value })} data-testid="demo-site" /></label>
          <label className="block text-sm">Demo school name<Input required className="mt-1 bg-white" value={form.school_name} onChange={e => setForm({ ...form, school_name: e.target.value })} data-testid="demo-name" /></label>
          {SUPPORT_ROLES.map(r => (
            <div key={r} className="grid gap-3 sm:grid-cols-2">{(['login', 'password'] as const).map(k => (
              <label key={k} className="block text-sm">{DEMO_ROLE_LABEL[r]}: {k}<Input autoComplete="off" className="mt-1 bg-white" value={form.logins[r][k]} data-testid={`demo-${r}-${k}`}
                onChange={e => setForm({ ...form, logins: { ...form.logins, [r]: { ...form.logins[r], [k]: e.target.value } } })} /></label>))}</div>))}
          <label className="block text-sm">Note for the team (optional)<Textarea rows={2} maxLength={500} className="mt-1" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} data-testid="demo-note" /></label>
          <div className="flex gap-2"><Button type="submit" disabled={busy} data-testid="demo-save">Save</Button><Button type="button" variant="outline" disabled={busy} onClick={() => { setForm(null); setError('') }} data-testid="demo-cancel">Cancel</Button></div>
        </form>
      ) : <>
        {!demo ? <p className="mt-6 text-sm text-gray-600" data-testid="demo-empty">The demo school is not added yet.{!can('demo.edit') && ' Ask your manager to add it.'}</p> : <>
          <p className="mt-5 text-sm"><b>{demo.school_name}</b> · <a href={demo.site_url} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{demo.site_url}</a></p>
          {demo.note && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-600">{demo.note}</p>}
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">{logins.map(l => (
            <li key={l.role} data-testid={`demo-login-${l.role}`} className={`rounded-xl border bg-white p-4 text-sm ${l.role === first ? 'border-purple-500' : 'border-gray-200'}`}>
              <h2 className="font-semibold text-gray-900">{DEMO_ROLE_LABEL[l.role]}</h2>
              <p className="mt-2 text-gray-500">Login</p><p className="flex items-center justify-between gap-2"><span className="break-all">{l.login}</span>
                <Button size="sm" variant="ghost" onClick={() => copy(`${l.role}-login`, l.login)} data-testid={`demo-copy-login-${l.role}`}>{copied === `${l.role}-login` ? 'Copied' : 'Copy'}</Button></p>
              <p className="mt-1 text-gray-500">Password</p><p className="flex items-center justify-between gap-2"><span className="break-all">{shown === l.role ? l.password : '••••••••'}</span>
                <span className="flex"><Button size="sm" variant="ghost" onClick={() => setShown(shown === l.role ? null : l.role)} data-testid={`demo-show-${l.role}`}>{shown === l.role ? 'Hide' : 'Show'}</Button>
                  <Button size="sm" variant="ghost" onClick={() => copy(`${l.role}-password`, l.password)}>{copied === `${l.role}-password` ? 'Copied' : 'Copy'}</Button></span></p>
              <a href={demo.site_url + DEMO_SIGN_IN_PATH[l.role]} target="_blank" rel="noreferrer" data-testid={`demo-open-${l.role}`} className="mt-3 inline-block font-medium text-primary hover:underline">Open {DEMO_ROLE_LABEL[l.role].toLowerCase()} sign-in</a>
            </li>))}</ul></>}
        {can('demo.edit') && <Button className="mt-5" variant="outline" onClick={() => { setForm(toForm(demo)); setError('') }} data-testid="demo-edit">{demo ? 'Edit' : 'Add demo school'}</Button>}
      </>}
    </div>
  )
}
