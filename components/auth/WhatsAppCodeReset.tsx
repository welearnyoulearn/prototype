'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AuthError, AuthInput, THEMES } from '@/app/components/AuthShell'
import { ButtonLoader } from '@/components/loaders'
import OtpCodeInput from '@/app/parent/forgot-password/OtpCodeInput'

// "Get a code on WhatsApp" on the student, teacher and school-staff forgot-password pages (lib/accountOtp.ts).
// Step 1: the login. Step 2: the 6-digit code. Then the portal's own "set a new password" page.
// The first screen never says whether the login exists or has a WhatsApp number (privacy).
type Role = 'student' | 'teacher' | 'staff'
const LOGIN_LABEL: Record<Role, { label: string; placeholder: string; type: string }> = {
  student: { label: 'Roll number or registered email', placeholder: 'Your login ID', type: 'text' },
  teacher: { label: 'Registered email', placeholder: 'your.email@school.edu', type: 'email' },
  staff: { label: 'Login email', placeholder: 'admin@school.in', type: 'email' },
}

export default function WhatsAppCodeReset({ role, theme }: { role: Role; theme: keyof typeof THEMES }) {
  const router = useRouter()
  const [step, setStep] = useState<'login' | 'code'>('login')
  const [login, setLogin] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(0)
  const [codeKey, setCodeKey] = useState(0)
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait(w => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function send(e?: React.FormEvent) {
    e?.preventDefault()
    if (!login.trim()) return setError(`Enter your ${LOGIN_LABEL[role].label.toLowerCase()}`)
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/auth/otp/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, login: login.trim() }) })
      const d = await r.json().catch(() => ({})) as { challengeId?: string; resendAfter?: number; error?: string; retryAfter?: number }
      if (!r.ok || !d.challengeId) { setError(d.error ?? 'Could not send the code. Please try again.'); if (d.retryAfter) setWait(Math.min(d.retryAfter, 3600)); return }
      setChallengeId(d.challengeId); setWait(d.resendAfter ?? 30); setStep('code'); setCodeKey(k => k + 1)
    } catch { setError('Connection error. Please try again.') }
    finally { setBusy(false) }
  }

  async function verify(code: string) {
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/auth/otp/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, challengeId, code }) })
      const d = await r.json().catch(() => ({})) as { resetUrl?: string; error?: string; reason?: string }
      if (r.ok && d.resetUrl) { router.push(d.resetUrl); return }
      setError(d.error ?? 'Could not verify the code.'); setCodeKey(k => k + 1)
      if (d.reason === 'expired' || d.reason === 'locked') setStep('login')
    } catch { setError('Connection error. Please try again.') }
    finally { setBusy(false) }
  }

  const t = THEMES[theme]
  return (
    <div data-testid="wa-code-reset" className="space-y-4">
      <AuthError message={error} />
      {step === 'login' ? (
        <form onSubmit={send} className="space-y-4">
          <AuthInput label={LOGIN_LABEL[role].label} type={LOGIN_LABEL[role].type} value={login} onChange={v => { setLogin(v); setError('') }}
            placeholder={LOGIN_LABEL[role].placeholder} ring={t.ring} testId="wa-code-login" autoComplete="username" />
          <p className="text-xs text-gray-500">We send a 6-digit code to the WhatsApp number on your account{role === 'student' ? ' (or your parent’s number)' : ''}.</p>
          <button type="submit" disabled={busy || wait > 0} className="auth-submit" data-testid="wa-code-send">
            {busy ? <ButtonLoader label="Sending…" /> : wait > 0 ? `Try again in ${wait}s` : 'Send code on WhatsApp'}
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-gray-700" data-testid="wa-code-sent">If <strong>{login}</strong> has a WhatsApp number on file, a 6-digit code has been sent to it. It works for 5 minutes.</p>
          <OtpCodeInput key={codeKey} onComplete={verify} disabled={busy} invalid={!!error} ring={t.ring} />
          <div className="flex items-center justify-between text-sm">
            <button type="button" onClick={() => { setStep('login'); setError('') }} className="text-gray-500 hover:text-gray-700" data-testid="wa-code-change">← Change login</button>
            <button type="button" onClick={() => send()} disabled={busy || wait > 0} className="font-medium disabled:opacity-50" data-testid="wa-code-resend">
              {wait > 0 ? `Resend in ${wait}s` : 'Resend code'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
