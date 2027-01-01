'use client'

import { useCallback, useEffect, useState } from 'react'

// The school's own Cashfree account, so parents can pay fees online and the payment records itself (#652).
// A step-by-step guide takes the school from opening a Cashfree account to its first test payment. The secret key
// is sent once, checked with Cashfree and stored encrypted; it is never shown again.

type Payment = {
  orderId: string; studentName: string; grade: string | null; section: string | null
  amount: number; applied: number; refundDue: number; receiptNumber: string | null; recordedAt: string; env: string | null
}
type Status = {
  configured: boolean; appIdEnd: string | null; env: 'sandbox' | 'production'; active: boolean; ready: boolean
  keysCheckedAt: string | null; updatedAt: string | null; updatedBy: string | null
  liveAllowed: boolean; encryptionReady: boolean; canChange: boolean; payments: Payment[]
}

const inr = (n: number) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const when = (s: string | null) => s ? new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''

// What the school sends Cashfree so that WLYL can make payment links on its account (#692). Cashfree enables the
// Payment Link API for each account only on request; without it every link fails with
// PaymentLink_link_creation_api_failed.
const LINK_API_REQUEST = `Please enable the Payment Link API on our Cashfree account, for test and live mode.

We are a school. We collect school fees from parents through our school management software, WLYL (welearnyoulearn.com). For each fee, WLYL creates a Cashfree payment link with our API keys and shows it to the parent in their WLYL parent login, where they pay by UPI. Links are not sent by Cashfree; WLYL shows them to parents who are signed in.

We collect only school fees (tuition, exam, transport and similar fees), in INR.`

export default function CashfreeFeeSettings({ schoolId }: { schoolId: number }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [loadError, setLoadError] = useState('')
  const [showGuide, setShowGuide] = useState(false)
  const [requestCopied, setRequestCopied] = useState(false)
  const [editing, setEditing] = useState(false)
  const [appId, setAppId] = useState('')
  const [secret, setSecret] = useState('')
  const [env, setEnv] = useState<'sandbox' | 'production'>('sandbox')
  const [password, setPassword] = useState('')
  const [pendingActive, setPendingActive] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const r = await fetch(`/api/fees/cashfree?school_id=${schoolId}`, { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not load the Cashfree settings')
      setStatus(d)
      setShowGuide(prev => prev || !d.configured)
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'Could not load the Cashfree settings') }
  }, [schoolId])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load once per school
  useEffect(() => { void load() }, [load])

  async function save(body: Record<string, unknown>, done: string) {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/fees/cashfree', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: schoolId, password, ...body }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg({ ok: false, text: d.error || 'Could not save' }); return }
      setMsg({ ok: true, text: done })
      setSecret(''); setPassword(''); setEditing(false); setPendingActive(null)
      await load()
    } catch { setMsg({ ok: false, text: 'Network error: nothing was saved' }) }
    finally { setBusy(false) }
  }

  async function checkKeys() {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/fees/cashfree', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school_id: schoolId, action: 'check' }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) setMsg({ ok: false, text: d.error || 'Could not check the keys' })
      else setMsg(d.ok ? { ok: true, text: 'Cashfree accepted the saved keys.' } : { ok: false, text: 'Cashfree did not accept the saved keys. Enter them again.' })
      await load()
    } catch { setMsg({ ok: false, text: 'Network error' }) }
    finally { setBusy(false) }
  }

  if (loadError) return (
    <div className="bg-white rounded-2xl border border-border p-4 shadow-xs text-sm text-red-600" data-testid="cashfree-settings-error">
      {loadError} <button className="underline ml-1" onClick={() => void load()} data-testid="btn-cashfree-retry">Try again</button>
    </div>
  )
  if (!status) return <div className="bg-white rounded-2xl border border-border p-4 shadow-xs text-sm text-muted-foreground">Loading Cashfree settings…</div>

  const live = status.env === 'production'
  const badge = !status.configured ? { text: 'Not set up', cls: 'bg-gray-100 text-gray-600' }
    : status.ready ? { text: live ? 'Live: taking real payments' : 'Test mode: no real money', cls: live ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700' }
    : { text: 'Off', cls: 'bg-gray-100 text-gray-600' }
  const showForm = status.canChange && (editing || !status.configured)
  const refunds = status.payments.filter(p => p.refundDue > 0)

  return (
    <div className="bg-white rounded-2xl border border-border p-4 shadow-xs space-y-3" data-testid="cashfree-settings">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-gray-700">Online fee payments with Cashfree</p>
        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${badge.cls}`} data-testid="cashfree-status">{badge.text}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        Parents pay from the parent portal by UPI, straight into the school&apos;s own Cashfree account. Each payment is
        recorded with a receipt by itself, and the parent gets the receipt by email. Nobody has to check it by hand.
        Without Cashfree, parents keep paying by the UPI QR above and the school checks each payment.
      </p>

      {!status.encryptionReady && (
        <p className="text-xs bg-amber-50 border border-amber-100 text-amber-800 rounded-lg p-2" data-testid="cashfree-needs-wlyl">
          WLYL still has to finish one server setting before keys can be saved here. Ask WLYL support to set it up.
        </p>
      )}

      <div className="border border-gray-100 rounded-xl">
        <button type="button" onClick={() => setShowGuide(v => !v)} data-testid="btn-cashfree-guide"
          className="w-full flex items-center justify-between px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 rounded-xl">
          <span>How to set up Cashfree for your school (about 15 minutes, plus Cashfree&apos;s checks and approval)</span>
          <span className="text-xs text-muted-foreground">{showGuide ? 'Hide' : 'Show'}</span>
        </button>
        {showGuide && (
          <ol className="px-4 pb-3 pt-1 space-y-2 text-xs text-gray-600 list-decimal list-inside" data-testid="cashfree-guide">
            <li><strong>Open a Cashfree account for the school.</strong> Go to{' '}
              <a href="https://www.cashfree.com" target="_blank" rel="noopener noreferrer" className="text-primary underline" data-testid="link-cashfree-signup">cashfree.com</a>{' '}
              and sign up with the school&apos;s email and phone. Keep the school&apos;s PAN, bank account details and registration papers ready:
              Cashfree checks them before real payments can start. You can test while they check.</li>
            <li data-testid="cashfree-guide-link-api"><strong>Ask Cashfree to turn on payment links.</strong> WLYL takes each payment through a Cashfree
              payment link, and Cashfree turns links on for an account only when asked. Without this, parents see &quot;Cashfree could not
              start the payment&quot;. In the Cashfree dashboard, raise a request with Cashfree support and paste this text:
              <span className="block mt-1 whitespace-pre-line bg-gray-50 border border-gray-100 rounded-lg p-2 text-gray-700" data-testid="cashfree-link-api-request">{LINK_API_REQUEST}</span>
              <button type="button" data-testid="btn-copy-link-api-request" className="mt-1 text-primary underline"
                onClick={() => { void navigator.clipboard?.writeText(LINK_API_REQUEST).then(() => setRequestCopied(true), () => setRequestCopied(false)) }}>
                {requestCopied ? 'Copied' : 'Copy the text'}</button>
            </li>
            <li><strong>Get the test keys.</strong> In the Cashfree dashboard, switch to Test mode, open <em>Developers → API Keys</em> and
              generate keys. Copy the <em>App ID</em> and the <em>Secret key</em>.</li>
            <li><strong>Paste them below.</strong> Choose Test mode, enter your own WLYL password and press Save. WLYL checks the keys with
              Cashfree before saving them, and nobody can see the secret key afterwards.</li>
            <li><strong>Switch on and try it.</strong> Switch &quot;Parents can pay online&quot; on, then pay a small fee from a parent login.
              In test mode no real money moves, and the payment shows below with its receipt.</li>
            <li><strong>Go live.</strong> When Cashfree has approved the account and turned on payment links, generate the live (production) keys, save them with Live
              mode, and switch on. {status.liveAllowed ? '' : 'Live mode opens once WLYL switches it on for schools.'}</li>
          </ol>
        )}
      </div>

      {status.configured && !editing && (
        <div className="text-xs text-gray-600 space-y-1" data-testid="cashfree-saved">
          <p>Saved keys: App ID ending <span className="font-mono">{status.appIdEnd}</span> · {live ? 'Live mode' : 'Test mode'}
            {status.keysCheckedAt && <> · checked with Cashfree {when(status.keysCheckedAt)}</>}</p>
          {status.updatedBy && <p>Last changed by {status.updatedBy}{status.updatedAt ? `, ${when(status.updatedAt)}` : ''}</p>}
          {live && !status.liveAllowed && <p className="text-amber-700">Live mode is not switched on for schools yet, so parents can&apos;t pay online right now.</p>}
        </div>
      )}

      {status.canChange && status.configured && !editing && (
        <div className="flex items-center gap-2 flex-wrap">
          <button data-testid="btn-cashfree-toggle" onClick={() => { setPendingActive(!status.active); setMsg(null) }} disabled={busy}
            className={`text-sm px-4 py-2 rounded-lg font-medium disabled:opacity-50 ${status.active ? 'bg-gray-100 text-gray-700 hover:bg-gray-200' : 'bg-primary text-white hover:bg-primary-strong'}`}>
            {status.active ? 'Switch off online payment' : 'Switch on: parents can pay online'}
          </button>
          <button data-testid="btn-cashfree-check" onClick={() => void checkKeys()} disabled={busy}
            className="text-sm bg-gray-100 text-gray-700 px-4 py-2 rounded-lg font-medium hover:bg-gray-200 disabled:opacity-50">Check keys</button>
          <button data-testid="btn-cashfree-change-keys" onClick={() => { setEditing(true); setEnv(status.env); setMsg(null) }} disabled={busy}
            className="text-sm text-gray-600 px-3 py-2 rounded-lg hover:bg-gray-100">Change keys</button>
        </div>
      )}

      {pendingActive !== null && (
        <div className="bg-gray-50 border border-gray-100 rounded-lg p-3 flex items-center gap-2 flex-wrap">
          <input data-testid="input-cashfree-toggle-password" type="password" value={password} autoComplete="current-password"
            onChange={e => setPassword(e.target.value)} placeholder="Your WLYL password"
            className="flex-1 min-w-40 border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          <button data-testid="btn-cashfree-toggle-confirm" disabled={busy || !password}
            onClick={() => void save({ active: pendingActive }, pendingActive ? 'Online payment is on for parents.' : 'Online payment is off. Parents can still pay by the UPI QR.')}
            className="text-sm bg-primary text-white px-4 py-2 rounded-lg font-medium disabled:opacity-50">{busy ? 'Saving…' : pendingActive ? 'Switch on' : 'Switch off'}</button>
          <button data-testid="btn-cashfree-toggle-cancel" onClick={() => { setPendingActive(null); setPassword('') }} className="text-sm text-gray-500 px-3 py-2">Cancel</button>
        </div>
      )}

      {showForm && (
        <form className="space-y-2" autoComplete="off" onSubmit={e => {
          e.preventDefault()
          void save({ app_id: appId.trim(), secret_key: secret.trim(), env, ...(status.configured ? {} : { active: false }) },
            'Cashfree accepted the keys and they are saved. Switch on online payment when you are ready.')
        }}>
          <div className="grid sm:grid-cols-2 gap-2">
            <input data-testid="input-cashfree-app-id" value={appId} onChange={e => setAppId(e.target.value)} placeholder="App ID"
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono" autoComplete="off" spellCheck={false} />
            <input data-testid="input-cashfree-secret" type="password" value={secret} onChange={e => setSecret(e.target.value)} placeholder="Secret key"
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono" autoComplete="new-password" spellCheck={false} />
            <select data-testid="select-cashfree-env" value={env} onChange={e => setEnv(e.target.value as 'sandbox' | 'production')}
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm">
              <option value="sandbox">Test mode (no real money)</option>
              <option value="production" disabled={!status.liveAllowed}>Live mode{status.liveAllowed ? '' : ' (not open yet)'}</option>
            </select>
            <input data-testid="input-cashfree-password" type="password" value={password} onChange={e => setPassword(e.target.value)}
              placeholder="Your WLYL password, to confirm" className="border border-gray-200 rounded-lg px-3 py-2 text-sm" autoComplete="current-password" />
          </div>
          <div className="flex items-center gap-2">
            <button data-testid="btn-cashfree-save" type="submit" disabled={busy || !appId.trim() || !secret.trim() || !password || !status.encryptionReady}
              className="text-sm bg-primary text-white px-4 py-2 rounded-lg font-medium hover:bg-primary-strong disabled:opacity-50">
              {busy ? 'Checking with Cashfree…' : 'Check and save keys'}
            </button>
            {editing && <button type="button" data-testid="btn-cashfree-cancel" onClick={() => { setEditing(false); setSecret(''); setPassword('') }} className="text-sm text-gray-500 px-3 py-2">Cancel</button>}
          </div>
        </form>
      )}

      {!status.canChange && !status.configured && (
        <p className="text-xs text-muted-foreground">Your school admin can set this up.</p>
      )}

      {msg && <p className={`text-sm ${msg.ok ? 'text-green-600' : 'text-red-600'}`} data-testid="cashfree-message">{msg.text}</p>}

      {refunds.length > 0 && (
        <p className="text-xs bg-red-50 border border-red-100 text-red-700 rounded-lg p-2" data-testid="cashfree-refunds">
          {refunds.length === 1 ? 'One online payment' : `${refunds.length} online payments`} came in after the fee was already paid another way.
          Refund the amount shown from your Cashfree dashboard.
        </p>
      )}

      {status.payments.length > 0 && (
        <div className="overflow-x-auto">
          <p className="text-xs font-semibold text-gray-600 mb-1">Latest online payments</p>
          <table className="w-full text-xs" data-testid="cashfree-payments">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2">Student</th><th className="pr-2">Paid</th><th className="pr-2">Receipt</th><th className="pr-2">When</th><th>Refund</th></tr></thead>
            <tbody>
              {status.payments.map(p => (
                <tr key={p.orderId} className="border-t border-gray-100">
                  <td className="py-1 pr-2">{p.studentName}{p.grade ? ` · ${p.grade}${p.section ? `-${p.section}` : ''}` : ''}{p.env === 'sandbox' ? ' (test)' : ''}</td>
                  <td className="pr-2">{inr(p.amount)}</td>
                  <td className="pr-2 font-mono">{p.receiptNumber ?? '—'}</td>
                  <td className="pr-2">{when(p.recordedAt)}</td>
                  <td className={p.refundDue > 0 ? 'text-red-600 font-medium' : ''}>{p.refundDue > 0 ? inr(p.refundDue) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
