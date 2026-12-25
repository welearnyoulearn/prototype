'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Loading } from '@/components/ui/loading'

type Status = { on: boolean; since: string | null; recoveryLeft: number; required: boolean }
type Setup = { secret: string; uri: string; qr: string }

// Two-step sign-in for the signed-in WLYL staff member (#620). Open to every role.
export default function SecurityPage() {
  const [status, setStatus] = useState<Status | null>(null)
  const [setup, setSetup] = useState<Setup | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)

  const load = useCallback(async () => {
    const r = await fetch('/api/platform/me/two-step', { cache: 'no-store' })
    if (r.ok) setStatus(await r.json())
    else setNote({ text: 'Could not load your settings. Refresh the page.', error: true })
  }, [])
  useEffect(() => { void load() }, [load])

  async function post(body: Record<string, string>) {
    setBusy(true); setNote(null)
    try {
      const r = await fetch('/api/platform/me/two-step', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await r.json()
      if (!r.ok) { setNote({ text: d.error || 'Something went wrong.', error: true }); return null }
      return d
    } catch { setNote({ text: 'Connection error. Please try again.', error: true }); return null }
    finally { setBusy(false) }
  }

  async function start() { const d = await post({ action: 'start' }); if (d) { setSetup(d); setCode('') } }
  async function confirm(e: React.FormEvent) {
    e.preventDefault()
    const d = await post({ action: 'confirm', code })
    if (d) { setSetup(null); setCode(''); setCodes(d.recoveryCodes); await load() }
  }
  async function withCode(action: 'new_codes' | 'off', e: React.SyntheticEvent) {
    e.preventDefault()
    const d = await post({ action, code })
    if (!d) return
    setCode('')
    if (action === 'new_codes') setCodes(d.recoveryCodes)
    else { setCodes(null); setNote({ text: 'Two-step sign-in is off.' }) }
    await load()
  }

  return (
    <div className="mx-auto w-full max-w-6xl p-6" data-testid="security-page">
      <h1 className="text-xl font-bold text-gray-900">Two-step sign-in</h1>
      <p className="mt-1 text-sm text-gray-500">After your password, you also enter a 6-digit code from an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password. Someone who learns your password still can’t get in.</p>
      {status?.required && !status.on && <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Two-step sign-in is required for all WLYL staff. Turn it on to use Platform Admin.</p>}
      {note && <p role={note.error ? 'alert' : 'status'} data-testid="security-note" className={`mt-4 rounded-lg border px-3 py-2 text-sm ${note.error ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-800'}`}>{note.text}</p>}

      {codes && (
        <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4" data-testid="recovery-codes">
          <h2 className="font-semibold">Save your recovery codes</h2>
          <p className="mt-1 text-sm text-gray-700">Each one works once, in place of a code from your app, if you lose your phone. Keep them in your password manager. They won’t be shown again.</p>
          <ul className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm">{codes.map(c => <li key={c} className="rounded bg-white px-2 py-1">{c}</li>)}</ul>
          <div className="mt-3 flex gap-2">
            <Button type="button" variant="outline" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}>Copy codes</Button>
            <Button type="button" onClick={() => setCodes(null)}>I’ve saved them</Button>
          </div>
        </section>
      )}

      {!status ? <Loading inline /> : status.on ? (
        <section className="mt-5 rounded-2xl border border-border bg-white p-4 shadow-xs" data-testid="two-step-on">
          <p className="font-semibold text-green-800">On{status.since ? ` since ${new Date(status.since).toLocaleDateString()}` : ''}</p>
          <p className="mt-1 text-sm text-gray-600">{status.recoveryLeft} recovery code{status.recoveryLeft === 1 ? '' : 's'} left.</p>
          <form onSubmit={e => withCode('new_codes', e)} className="mt-4 flex flex-wrap items-center gap-2">
            <Input value={code} onChange={e => setCode(e.target.value)} placeholder="Code from your app" aria-label="Code from your app" autoComplete="one-time-code" className="w-48 bg-white" data-testid="security-code" />
            <Button type="submit" variant="outline" disabled={busy || !code}>New recovery codes</Button>
            {!status.required && <Button type="button" variant="outline" disabled={busy || !code} onClick={e => withCode('off', e)} data-testid="two-step-off">Turn off</Button>}
          </form>
          <p className="mt-2 text-xs text-gray-500">Enter a current code to make either change. Lost your phone and codes? Ask your manager to send you a new sign-in link from Team.</p>
        </section>
      ) : setup ? (
        <section className="mt-5 rounded-2xl border border-border bg-white p-4 shadow-xs" data-testid="two-step-setup">
          <ol className="list-decimal space-y-3 pl-5 text-sm text-gray-700">
            <li>In your authenticator app, add an account and scan this code.
              {/* eslint-disable-next-line @next/next/no-img-element -- a data URL made by the server */}
              <img src={setup.qr} alt="QR code for your authenticator app" width={220} height={220} className="mt-2 rounded border" />
              <span className="mt-2 block">Can’t scan? Type this key instead: <span className="font-mono" data-testid="two-step-secret">{setup.secret}</span></span>
            </li>
            <li>Enter the 6-digit code your app shows.</li>
          </ol>
          <form onSubmit={confirm} className="mt-3 flex flex-wrap gap-2">
            <Input required value={code} onChange={e => setCode(e.target.value)} placeholder="123456" inputMode="numeric" aria-label="6-digit code" autoComplete="one-time-code" className="w-40 bg-white" data-testid="two-step-confirm-code" />
            <Button type="submit" disabled={busy} data-testid="two-step-confirm">Turn on</Button>
            <Button type="button" variant="outline" onClick={() => setSetup(null)}>Cancel</Button>
          </form>
        </section>
      ) : (
        <section className="mt-5 rounded-2xl border border-border bg-white p-4 shadow-xs">
          <p className="text-sm text-gray-700">Two-step sign-in is off.</p>
          <Button className="mt-3" onClick={start} disabled={busy} data-testid="two-step-start">Set up two-step sign-in</Button>
        </section>
      )}
    </div>
  )
}
