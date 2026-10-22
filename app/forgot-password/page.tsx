'use client'

import { useState } from 'react'
import Link from 'next/link'
import AuthShell, { THEMES, AuthError, AuthInput } from '@/app/components/AuthShell'
import { ButtonLoader } from '@/components/loaders'
import WhatsAppCodeReset from '@/components/auth/WhatsAppCodeReset'

export default function ForgotPasswordPage() {
  const theme = THEMES.admin
  const [identifier, setIdentifier] = useState('')
  const [loading, setLoading]       = useState(false)
  const [sent, setSent]             = useState(false)
  // Email link (as before) or a 6-digit code on WhatsApp (components/auth/WhatsAppCodeReset).
  const [method, setMethod] = useState<'email' | 'whatsapp'>('email')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
    })
    setSent(true)
    setLoading(false)
  }

  return (
    <AuthShell theme={theme} title="Forgot Password?" subtitle="Get a reset link by email, or a code on WhatsApp">
      {sent ? (
        <div className="text-center py-4">
          <div className="w-14 h-14 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-7 h-7 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <h3 className="font-semibold text-gray-900 mb-2">Check your email</h3>
          <p className="text-sm text-gray-500 mb-5">If an account exists for that identifier, a reset link was sent. It expires in 1 hour.</p>
          <Link href="/login" className="text-blue-600 font-medium text-sm hover:text-blue-800 transition">← Back to login</Link>
        </div>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 text-sm" role="tablist" aria-label="How to reset">
            {(['email', 'whatsapp'] as const).map(m => (
              <button key={m} type="button" role="tab" aria-selected={method === m} data-testid={`forgot-method-${m}`} onClick={() => setMethod(m)}
                className={`rounded-md py-1.5 font-medium ${method === m ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
                {m === 'email' ? 'Email link' : 'WhatsApp code'}
              </button>
            ))}
          </div>
          {method === 'whatsapp' ? <WhatsAppCodeReset role="staff" theme="admin" /> : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <AuthInput label="School ID or Email" type="text" value={identifier} onChange={setIdentifier}
          required={true} placeholder="wlyl-schl-... or admin@email.com" ring={theme.ring} />
            <button type="submit" disabled={loading}
              className="auth-submit">
              {loading
                ? <ButtonLoader label="Sending…" />
                : 'Send Reset Link'}
            </button>
          </form>
          )}
          <div className="mt-5 pt-5 border-t border-border text-center">
            <Link href="/login" className="text-sm text-muted-foreground hover:text-primary transition">← Back to login</Link>
          </div>
        </>
      )}
    </AuthShell>
  )
}
