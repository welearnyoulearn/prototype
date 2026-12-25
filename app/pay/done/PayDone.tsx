'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { inr } from '@/lib/billingFormat'

type State = { kind: 'checking' } | { kind: 'paid'; amount: number | null } | { kind: 'waiting' } | { kind: 'missing' } | { kind: 'error' }

// Asks a few times, because Cashfree can take a moment to confirm a UPI payment.
const TRIES = 6
const GAP_MS = 4000

export default function PayDone() {
  const link = useSearchParams().get('link') ?? ''
  const [state, setState] = useState<State>({ kind: 'checking' })

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function check(n: number) {
      try {
        const res = await fetch(`/api/payments/cashfree/link-status?link=${encodeURIComponent(link)}`, { cache: 'no-store' })
        if (stop) return
        if (res.status === 404) return setState({ kind: 'missing' })
        if (!res.ok) throw new Error(`status ${res.status}`)
        const d = await res.json() as { paid: boolean; amount: number | null }
        if (d.paid) return setState({ kind: 'paid', amount: d.amount })
        if (n + 1 < TRIES) timer = setTimeout(() => void check(n + 1), GAP_MS)
        else setState({ kind: 'waiting' })
      } catch (e) {
        console.error('[pay/done]', e)
        if (!stop) setState({ kind: 'error' })
      }
    }
    if (link) void check(0)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- no link to check
    else setState({ kind: 'missing' })
    return () => { stop = true; if (timer) clearTimeout(timer) }
  }, [link])

  return (
    <div className="max-w-md w-full rounded-xl border border-gray-200 bg-white p-6 text-center space-y-3" data-testid="pay-done" data-state={state.kind}>
      {state.kind === 'checking' && <p className="text-sm text-gray-600">Checking your payment with Cashfree…</p>}
      {state.kind === 'paid' && <>
        <h1 className="text-lg font-semibold text-gray-900">Payment received{state.amount ? `: ${inr(state.amount)}` : ''}</h1>
        <p className="text-sm text-gray-600">Thank you. Your bill is marked paid, and the receipt is on the bill in your WLYL school admin.</p>
      </>}
      {state.kind === 'waiting' && <>
        <h1 className="text-lg font-semibold text-gray-900">We haven&apos;t seen the payment yet</h1>
        <p className="text-sm text-gray-600">If money left your account, the bill is marked paid as soon as Cashfree confirms it, usually within a few minutes. There&apos;s no need to pay again.</p>
      </>}
      {state.kind === 'missing' && <p className="text-sm text-gray-600">We couldn&apos;t find this payment link. Open the bill in your WLYL school admin to see where it stands.</p>}
      {state.kind === 'error' && <p className="text-sm text-gray-600">We couldn&apos;t check the payment just now. If money left your account, there&apos;s no need to pay again: the bill is updated when Cashfree confirms it.</p>}
      <Link href="/school-admin" className="inline-block text-sm text-primary hover:underline" data-testid="pay-done-school-admin">Go to school admin</Link>
    </div>
  )
}
