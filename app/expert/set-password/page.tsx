'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'

// Expert portal (#666): the expert opens WLYL's invite link and picks a password.
function SetPassword() {
  const router = useRouter()
  const token = useSearchParams().get('token') ?? ''
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== again) { setError('The two passwords don’t match.'); return }
    setBusy(true); setError('')
    const res = await fetch('/api/expert/auth/set-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) })
    const json = await res.json().catch(() => ({})) as { error?: string }
    setBusy(false)
    if (!res.ok) { setError(json.error ?? 'Something went wrong'); return }
    router.replace('/expert')
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl border border-gray-200 bg-white p-6" data-testid="expert-set-password-form">
        <h1 className="text-lg font-bold text-gray-900">Set your WLYL expert password</h1>
        {!token && <p className="text-sm text-red-700">This link is missing its code. Open the link from WLYL’s message again.</p>}
        <label className="block text-sm">New password (10 or more characters)
          <input type="password" autoComplete="new-password" className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" value={password} onChange={e => setPassword(e.target.value)} data-testid="expert-set-password-new" />
        </label>
        <label className="block text-sm">Type it again
          <input type="password" autoComplete="new-password" className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2" value={again} onChange={e => setAgain(e.target.value)} data-testid="expert-set-password-again" />
        </label>
        {error && <p role="alert" className="text-sm text-red-700" data-testid="expert-set-password-error">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !token || password.length < 10} data-testid="expert-set-password-submit">Set password</Button>
      </form>
    </main>
  )
}

export default function ExpertSetPasswordPage() {
  return <Suspense fallback={null}><SetPassword /></Suspense>
}
