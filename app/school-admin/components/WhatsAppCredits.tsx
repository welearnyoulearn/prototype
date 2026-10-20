'use client'

import { useCallback, useEffect, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { currentMonthIST, fetchJSON } from '@/components/billing/parts'
import WaDashboardView from '@/components/whatsapp/WaDashboardView'
import type { WaDashboard } from '@/lib/whatsappTypes'

// School Admin → WhatsApp: the school's prepaid WhatsApp credit — balance, what it was spent on, delivery.
// Recharging is online-only; until the payment gateway is live the button explains how to recharge.
export default function WhatsAppCredits() {
  const [month, setMonth] = useState(currentMonthIST)
  const [data, setData] = useState<WaDashboard | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try { setData(await fetchJSON<WaDashboard>(`/api/whatsapp/wallet?month=${month}`)) }
    catch (e) { console.error('[whatsapp] wallet', e); setError(e instanceof Error ? e.message : 'Something went wrong') }
  }, [month])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / month change
  useEffect(() => { load() }, [load])

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-1" data-testid="whatsapp-credits">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">WhatsApp</h2>
        <p className="text-sm text-muted-foreground">Messages we send for your school — login details, password resets and announcements — are paid from your WhatsApp credit.</p>
      </div>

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
        <WaDashboardView
          data={data} month={month} onMonthChange={setMonth} testId="wa"
          actions={
            <>
              <button type="button" disabled data-testid="wa-recharge-btn"
                className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white opacity-50">Recharge online</button>
              <span className="max-w-56 text-right text-xs" style={{ color: 'var(--wa-muted)' }} data-testid="wa-recharge-hint">
                Online recharge is coming soon. Until then, ask WLYL support to add credit.
              </span>
            </>
          }
        />
      )}
    </div>
  )
}
