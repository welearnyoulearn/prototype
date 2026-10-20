'use client'

import { useCallback, useEffect, useState } from 'react'
import { CircleCheck, Clock, CircleAlert } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { currentMonthIST, fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'
import WaDashboardView from '@/components/whatsapp/WaDashboardView'
import type { WaDashboard } from '@/lib/whatsappTypes'
import WhatsAppRecharge from './WhatsAppRecharge'

// School Admin → WhatsApp: the school's prepaid WhatsApp credit — balance, what it was spent on, delivery —
// and online recharge through Cashfree.

type Outcome = { status: 'paid' | 'created' | 'failed' | 'expired' | 'error'; credit?: number; message?: string }

export default function WhatsAppCredits() {
  const [month, setMonth] = useState(currentMonthIST)
  const [data, setData] = useState<WaDashboard | null>(null)
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  const load = useCallback(async () => {
    setError('')
    try { setData(await fetchJSON<WaDashboard>(`/api/whatsapp/wallet?month=${month}`)) }
    catch (e) { console.error('[whatsapp] wallet', e); setError(e instanceof Error ? e.message : 'Something went wrong') }
  }, [month])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / month change
  useEffect(() => { load() }, [load])

  // Back from Cashfree: ?recharge_order=… — ask the server (which asks Cashfree) how it went, then drop the param.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const orderId = params.get('recharge_order')
    if (!orderId) return
    params.delete('recharge_order')
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`)
    fetchJSON<{ status: Outcome['status']; credit: number }>(`/api/whatsapp/recharge?order_id=${encodeURIComponent(orderId)}`)
      .then(r => { setOutcome({ status: r.status, credit: r.credit }); load() })
      .catch(e => setOutcome({ status: 'error', message: e instanceof Error ? e.message : 'Could not check the payment.' }))
  }, [load])

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-1" data-testid="whatsapp-credits">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">WhatsApp</h2>
        <p className="text-sm text-muted-foreground">Messages we send for your school — login details, password resets and announcements — are paid from your WhatsApp credit.</p>
      </div>

      {outcome && <RechargeOutcome outcome={outcome} onClose={() => setOutcome(null)} />}

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="whatsapp-credits-error">
          Couldn&apos;t load WhatsApp credits. <span className="text-xs">({error})</span>{' '}
          <button data-testid="whatsapp-credits-retry" onClick={load} className="font-medium underline">Try again</button>
        </p>
      )}
      {!data && !error && (
        <div className="space-y-3" data-testid="whatsapp-credits-loading"><Skeleton className="h-32 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
      )}
      {data && (
        <WaDashboardView data={data} month={month} onMonthChange={setMonth} testId="wa"
          actions={data.inPlan ? <WhatsAppRecharge balance={data.balance} /> : undefined} />
      )}
    </div>
  )
}

function RechargeOutcome({ outcome, onClose }: { outcome: Outcome; onClose: () => void }) {
  const view = outcome.status === 'paid'
    ? { icon: CircleCheck, cls: 'border-green-200 bg-green-50 text-green-800', text: `Payment received. ${inr(outcome.credit ?? 0)} has been added to your WhatsApp credit.` }
    : outcome.status === 'created'
      ? { icon: Clock, cls: 'border-amber-200 bg-amber-50 text-amber-800', text: 'We are waiting for the bank to confirm your payment. Credit is added automatically once it does — no need to pay again.' }
      : outcome.status === 'error'
        ? { icon: Clock, cls: 'border-amber-200 bg-amber-50 text-amber-800', text: outcome.message ?? 'Could not check the payment yet.' }
        : { icon: CircleAlert, cls: 'border-red-200 bg-red-50 text-red-800', text: 'The payment was not completed, so no credit was added. If money left your account, contact WLYL support with the time of payment. You can try again.' }
  const Icon = view.icon
  return (
    <div className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${view.cls}`} role="status" data-testid={`wa-recharge-outcome-${outcome.status}`}>
      <span className="flex items-start gap-2"><Icon size={16} aria-hidden className="mt-0.5 shrink-0" />{view.text}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss" data-testid="wa-recharge-outcome-close" className="text-xs underline">Dismiss</button>
    </div>
  )
}
