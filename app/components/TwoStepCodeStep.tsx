'use client'

import { useState } from 'react'
import { AuthError, AuthInput, AuthButton } from '@/app/components/AuthShell'

export type SignedIn = { role: string; home?: string; firstLogin?: boolean; usageSessionId?: number | null; recoveryCodesLeft?: number }

/** The second step of a WLYL staff sign-in (#620): the 6-digit code from their authenticator app, or a recovery code. */
export default function TwoStepCodeStep({ ticket, ring, gradient, onSignedIn, onRestart }: {
  ticket: string; ring: string; gradient: string; onSignedIn: (data: SignedIn) => void; onRestart: () => void
}) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(''); setLoading(true)
    try {
      const res = await fetch('/api/auth/platform-two-step', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket, code: code.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (data.restart) { onRestart(); return }
        setError(data.error || 'That code is not right.'); setCode(''); return
      }
      onSignedIn(data)
    } catch {
      setError('Connection error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={submit} data-testid="two-step-form" className="space-y-4">
      <p className="text-sm text-stone-600">Open your authenticator app and enter the 6-digit code for WLYL Platform Admin.</p>
      <AuthError message={error} />
      <AuthInput label="Code" value={code} onChange={setCode} placeholder="123 456" autoComplete="one-time-code" ring={ring}
        hint="Lost your phone? Enter one of your recovery codes instead." testId="two-step-code" />
      <AuthButton loading={loading} label="Verify" gradient={gradient} testId="two-step-submit" />
      <button type="button" onClick={onRestart} className="w-full text-sm text-muted-foreground hover:text-primary transition">Use a different account</button>
    </form>
  )
}
