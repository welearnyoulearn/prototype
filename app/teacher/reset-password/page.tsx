'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import AuthShell, { THEMES, AuthError, AuthSuccess, PasswordField } from '@/app/components/AuthShell'
import { ButtonLoader } from '@/components/loaders'
import { Loading } from '@/components/ui/loading'
import { readJson } from '@/lib/network/readJson'

function ResetForm() {
  const router = useRouter()
  const params = useSearchParams()
  const token = params.get('token') || ''
  const theme = THEMES.teacher

  const [valid, setValid]     = useState<boolean | null>(null)
  const [newPw, setNewPw]     = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState('')
  const [done, setDone]       = useState(false)

  useEffect(() => {
    if (!token) { setValid(false); return }
    fetch(`/api/teacher/auth/reset-password?token=${token}`)
      .then(readJson)
      .then(d => setValid(d.valid))
      .catch(() => setValid(false))
  }, [token])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (newPw !== confirm) { setError('Passwords do not match'); return }
    if (newPw.length < 8)  { setError('Password must be at least 8 characters'); return }
    setError(''); setLoading(true)
    try {
      const res = await fetch('/api/teacher/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: newPw }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error || 'Failed'); return }
      setDone(true)
      setTimeout(() => router.push('/teacher/login'), 2500)
    } catch {
      setError('Connection error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (valid === null) return <p className="text-center text-gray-500 py-8">Validating link...</p>

  if (!valid) return (
    <div className="text-center py-4">
      <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
        <svg className="w-7 h-7 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.962-.833-2.732 0L3.07 16.5C2.3 17.333 3.262 19 4.8 19z" /></svg>
      </div>
      <h3 className="font-semibold text-gray-900 mb-2">Link expired or invalid</h3>
      <p className="text-sm text-gray-500 mb-5">This reset link is no longer valid. Please request a new one.</p>
      <Link href="/teacher/forgot-password" className="text-emerald-600 font-medium text-sm hover:text-emerald-800 transition">Request new link →</Link>
    </div>
  )

  if (done) return (
    <div className="text-center py-4">
      <div className="w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4">
        <svg className="w-7 h-7 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
      </div>
      <h3 className="font-semibold text-gray-900 mb-2">Password reset!</h3>
      <p className="text-sm text-gray-500">Redirecting you to login...</p>
    </div>
  )

  return (
    <>
      <AuthError message={error} />
      <form onSubmit={handleSubmit} className="space-y-4">
        <PasswordField label="New Password" value={newPw} onChange={setNewPw} placeholder="At least 8 characters" ring={theme.ring} autoComplete="new-password" />
        <PasswordField label="Confirm New Password" value={confirm} onChange={setConfirm} placeholder="Repeat your new password" ring={theme.ring} autoComplete="new-password" />
        <button type="submit" disabled={loading}
          className="auth-submit">
          {loading ? <ButtonLoader label="Saving…" /> : 'Reset password'}
        </button>
      </form>
    </>
  )
}

export default function TeacherResetPasswordPage() {
  return (
    <AuthShell theme={THEMES.teacher} title="Reset Your Password" subtitle="Enter a new password for your account">
      <Suspense fallback={<Loading />}>
        <ResetForm />
      </Suspense>
    </AuthShell>
  )
}
