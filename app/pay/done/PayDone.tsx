'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { inr } from '@/lib/billingFormat'

type State = { kind: 'checking' } | { kind: 'paid'; amount: number | null } | { kind: 'waiting' } | { kind: 'missing' } | { kind: 'error' }
// A WLYL bill paid by a school (#650), school fees paid by a parent (#652), or a school paying a sales quote's first
// payment when it says yes (#657), a school buying WhatsApp credits (#696), or a parent buying the AI tutor for one child
// (#697). Fee links start wlyl-fee-, quote links wlyl-quote-, credit links wlyl-wa-, AI tutor links wlyl-ai-.
type Payer = 'bill' | 'fee' | 'quote' | 'credits' | 'ai'

// Asks a few times, because Cashfree can take a moment to confirm a UPI payment.
const TRIES = 6
const GAP_MS = 4000

export default function PayDone() {
  const link = useSearchParams().get('link') ?? ''
  const [state, setState] = useState<State>({ kind: 'checking' })
  const payer: Payer = link.startsWith('wlyl-fee-') ? 'fee' : link.startsWith('wlyl-quote-') ? 'quote' : link.startsWith('wlyl-wa-') ? 'credits' : link.startsWith('wlyl-ai-') ? 'ai' : 'bill'
  const what = payer === 'fee' ? 'fee' : payer === 'quote' ? 'payment' : payer === 'credits' ? 'recharge' : payer === 'ai' ? 'AI tutor' : 'bill'
  // A school paying its quote is usually not in WLYL yet, so it has no portal to go to.
  const home = payer === 'fee' ? { href: '/parent', label: 'Go to the parent portal', where: 'the parent portal' }
    : payer === 'ai' ? { href: '/parent?tab=ai-tutor', label: 'Go to the parent portal', where: 'AI Tutor in the parent portal' }
    : payer === 'quote' ? null
    : { href: '/school-admin', label: 'Go to school admin', where: 'your WLYL school admin' }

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
        <p className="text-sm text-gray-600">{payer === 'fee'
          ? 'Thank you. The school has the payment, and the receipt is in the Fees section of the parent portal. A copy is on its way by email.'
          : payer === 'ai'
          ? 'Thank you. Your child can use the AI tutor now: it is in the AI Hub of the student portal.'
          : payer === 'credits'
          ? 'Thank you. The WhatsApp credits are in your school’s balance: open WhatsApp in your WLYL school admin to send messages.'
          : payer === 'quote'
          ? 'Thank you for choosing WLYL. We have your first payment, and your WLYL contact will set up your school and send the sign-in details. The payment shows on your first plan bill.'
          : 'Thank you. Your bill is marked paid, and the receipt is on the bill in your WLYL school admin.'}</p>
      </>}
      {state.kind === 'waiting' && <>
        <h1 className="text-lg font-semibold text-gray-900">We haven&apos;t seen the payment yet</h1>
        <p className="text-sm text-gray-600">If money left your account, the {what} is {payer === 'quote' ? 'recorded' : payer === 'credits' ? 'added to your balance' : payer === 'ai' ? 'switched on' : 'marked paid'} as soon as Cashfree confirms it, usually within a few minutes. There&apos;s no need to pay again.</p>
      </>}
      {state.kind === 'missing' && <p className="text-sm text-gray-600">We couldn&apos;t find this payment link. {home ? `Open ${home.where} to see where the ${what} stands.` : 'Ask your WLYL contact where the payment stands.'}</p>}
      {state.kind === 'error' && <p className="text-sm text-gray-600">We couldn&apos;t check the payment just now. If money left your account, there&apos;s no need to pay again: the {what} is updated when Cashfree confirms it.</p>}
      {home && <Link href={home.href} className="inline-block text-sm text-primary hover:underline" data-testid={payer === 'fee' || payer === 'ai' ? 'pay-done-parent' : 'pay-done-school-admin'}>{home.label}</Link>}
    </div>
  )
}
