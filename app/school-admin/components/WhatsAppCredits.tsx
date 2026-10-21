'use client'

import { useCallback, useEffect, useState } from 'react'
import { CircleCheck, Clock, CircleAlert } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { currentMonthIST, fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'
import WaDashboardView from '@/components/whatsapp/WaDashboardView'
import type { WaDashboard } from '@/lib/whatsappTypes'
import WhatsAppRecharge from './WhatsAppRecharge'
import WhatsAppComposer from './WhatsAppComposer'
import WhatsAppCampaigns from './WhatsAppCampaigns'

// School Admin → WhatsApp: the school's prepaid WhatsApp credit — balance, what it was spent on, delivery —
// and online recharge through Cashfree.

type Outcome = { status: 'paid' | 'created' | 'failed' | 'expired' | 'error'; credit?: number; message?: string; invoiceNumber?: string | null }

type Tab = 'send' | 'sent' | 'credit'
const TABS: { key: Tab; label: string }[] = [{ key: 'send', label: 'Send message' }, { key: 'sent', label: 'Sent messages' }, { key: 'credit', label: 'Credit & usage' }]

export default function WhatsAppCredits({ schoolId }: { schoolId: number }) {
  // Coming back from Cashfree lands on the credit tab, where the outcome shows.
  const [tab, setTab] = useState<Tab>(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('recharge_order') ? 'credit' : 'send')
  const [rechargeOpen, setRechargeOpen] = useState(false)
  const [sentKey, setSentKey] = useState(0)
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
    fetchJSON<{ status: Outcome['status']; credit: number; invoiceNumber: string | null }>(`/api/whatsapp/recharge?order_id=${encodeURIComponent(orderId)}`)
      .then(r => { setOutcome({ status: r.status, credit: r.credit, invoiceNumber: r.invoiceNumber }); load() })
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
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3" data-testid="wa-balance-strip">
            <p className="text-sm text-gray-700">Credit: <strong className={data.balance < 0 ? 'text-red-700' : 'text-gray-900'} data-testid="wa-strip-balance">{data.balance < 0 ? '−' : ''}{inr(Math.abs(data.balance))}</strong>
              {data.balance <= 0 && <span className="ml-2 text-xs text-red-700">Recharge to send messages.</span>}</p>
            {data.inPlan && <button type="button" onClick={() => setRechargeOpen(true)} data-testid="wa-recharge-btn"
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">Recharge online</button>}
          </div>
          <WhatsAppRecharge balance={data.balance} feePercent={data.rechargeFeePercent} defaultPhone={data.rechargePhone} open={rechargeOpen} onOpenChange={setRechargeOpen} />
          <div role="tablist" aria-label="WhatsApp" className="flex gap-1 border-b border-gray-200">
            {TABS.map(x => (
              <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)} data-testid={`wa-tab-${x.key}`}
                className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === x.key ? 'border-gray-900 font-semibold text-gray-900' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>{x.label}</button>
            ))}
          </div>
          {tab === 'send' && (data.inPlan
            ? <WhatsAppComposer schoolId={schoolId} onRecharge={() => setRechargeOpen(true)} onSent={() => { setSentKey(k => k + 1); setTab('sent'); load() }} />
            : <p className="rounded-lg border border-gray-200 bg-white px-4 py-6 text-sm text-gray-600" data-testid="wa-compose-not-in-plan">WhatsApp is turned off for your school. Contact WLYL to turn it on.</p>)}
          {tab === 'sent' && <WhatsAppCampaigns refreshKey={sentKey} onRecharge={() => setRechargeOpen(true)} />}
          {tab === 'credit' && <WaDashboardView data={data} month={month} onMonthChange={setMonth} testId="wa" />}
        </>
      )}
    </div>
  )
}

function RechargeOutcome({ outcome, onClose }: { outcome: Outcome; onClose: () => void }) {
  const view = outcome.status === 'paid'
    ? { icon: CircleCheck, cls: 'border-green-200 bg-green-50 text-green-800', text: `Payment received. ${inr(outcome.credit ?? 0)} has been added to your WhatsApp credit.${outcome.invoiceNumber ? ` Invoice ${outcome.invoiceNumber} has been emailed to you and is in Settings → Plan & billing → Bills.` : ''}` }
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
