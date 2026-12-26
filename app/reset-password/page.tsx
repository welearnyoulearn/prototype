'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import AuthShell, { THEMES, AuthError, PasswordField } from '@/app/components/AuthShell'
import { ButtonLoader, InlineLoader } from '@/components/loaders'
import { readJson } from '@/lib/network/readJson'

function ResetPasswordForm() {
  const router = useRouter()
  const params = useSearchParams()
  const token  = params.get('token') || ''
  const theme  = THEMES.admin

  const [valid, setValid]         = useState<boolean | null>(null)
  const [password, setPassword]   = useState('')
  const [confirm, setConfirm]     = useState('')
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState('')
  const [done, setDone]           = useState(false)

  useEffect(() => {
    if (!token) { setValid(false); return }
    fetch(`/api/auth/reset-password?token=${token}`)
      .then(readJson).then(d => setValid(d.valid)).catch(() => setValid(false))
  }, [token])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== confirm) { setError('Passwords do not match'); return }
    if (password.length < 8)  { setError('Password must be at least 8 characters'); return }
    setError(''); setLoading(true)
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: password }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error || 'Reset failed'); return }
      setDone(true)
      setTimeout(() => router.push('/login'), 2500)
    } catch {
      setError('Connection error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (valid === null) return <InlineLoader portal="school-admin" label="Validating link…" />

  if (!valid) return (
    <div className="text-center py-4">
      <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
        <svg className="w-7 h-7 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.962-.833-2.732 0L3.07 16.5C2.3 17.333 3.262 19 4.8 19z" />
        </svg>
      </div>
      <h3 className="font-semibold text-gray-900 mb-2">Link expired or invalid</h3>
      <p className="text-sm text-gray-500 mb-4">This reset link has expired or already been used.</p>
      <Link href="/forgot-password" className="text-primary font-medium text-sm hover:text-primary-strong transition">Request a new link →</Link>
    </div>
  )

  if (done) return (
    <div className="text-center py-4">
      <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
        <svg className="w-7 h-7 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h3 className="font-semibold text-gray-900 mb-2">Password reset!</h3>
      <p className="text-sm text-gray-500">Redirecting to login...</p>
    </div>
  )

  return (
    <>
      <AuthError message={error} />
      <form onSubmit={handleSubmit} className="space-y-4">
        <PasswordField label="New Password" value={password} onChange={setPassword}
          placeholder="At least 8 characters" ring={theme.ring} autoComplete="new-password" />
        <PasswordField label="Confirm Password" value={confirm} onChange={setConfirm}
          placeholder="Repeat your new password" ring={theme.ring} autoComplete="new-password" />
        <button type="submit" disabled={loading}
          className="auth-submit">
          {loading
            ? <ButtonLoader label="Saving…" />
            : 'Reset Password'}
        </button>
      </form>
    </>
  )
}

export default function ResetPasswordPage() {
  return (
    <AuthShell theme={THEMES.admin} title="Reset Your Password" subtitle="Enter a new password for your admin account">
      <Suspense fallback={<InlineLoader portal="school-admin" label="Loading reset form…" />}>
        <ResetPasswordForm />
      </Suspense>
    </AuthShell>
  )
}
