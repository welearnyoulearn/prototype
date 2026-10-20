'use client'

import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'

// "Recharge online" for the school's WhatsApp credit. The school picks the credit it wants and pays that
// plus 18% GST through Cashfree's checkout (WLYL's merchant account). Credit is added only once Cashfree
// confirms the payment — this screen never adds it itself.

const PRESETS = [500, 1000, 2000, 5000]
const MIN = 100
const MAX = 100_000
const GST = 0.18
const r2 = (n: number) => Math.round(n * 100) / 100

type CashfreeCheckout = { checkout: (o: { paymentSessionId: string; redirectTarget: '_self' | '_blank' | '_modal' }) => Promise<unknown> }
declare global { interface Window { Cashfree?: (o: { mode: 'sandbox' | 'production' }) => CashfreeCheckout } }

const SDK = 'https://sdk.cashfree.com/js/v3/cashfree.js'
function loadSdk(): Promise<void> {
  if (window.Cashfree) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SDK
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Could not load the payment page. Check your connection and try again.'))
    document.head.appendChild(s)
  })
}

export default function WhatsAppRecharge({ balance }: { balance: number }) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('1000')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const credit = Number(amount)
  const valid = Number.isFinite(credit) && credit >= MIN && credit <= MAX && Math.round(credit * 100) === credit * 100
  const gst = valid ? r2(credit * GST) : 0
  const total = valid ? r2(credit + gst) : 0
  const after = balance + (valid ? credit : 0)

  async function pay() {
    if (!valid || busy) return
    setBusy(true); setError('')
    try {
      const order = await fetchJSON<{ orderId: string; paymentSessionId: string; mode: 'sandbox' | 'production' }>(
        '/api/whatsapp/recharge', { method: 'POST', body: JSON.stringify({ amount: credit }) })
      await loadSdk()
      if (!window.Cashfree) throw new Error('Could not load the payment page.')
      // Leaves this page; Cashfree sends the payer back to /school-admin?tab=whatsapp&recharge_order=…
      await window.Cashfree({ mode: order.mode }).checkout({ paymentSessionId: order.paymentSessionId, redirectTarget: '_self' })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setError('') }} data-testid="wa-recharge-btn"
        className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">Recharge online</button>
      <Dialog open={open} onOpenChange={o => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md" data-testid="wa-recharge-dialog">
          <DialogHeader>
            <DialogTitle>Recharge WhatsApp credit</DialogTitle>
            <DialogDescription>Pay online by UPI, card or net banking. Credit is added as soon as the payment is confirmed.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Credit amount">
              {PRESETS.map(p => (
                <button key={p} type="button" role="radio" aria-checked={credit === p} onClick={() => setAmount(String(p))} data-testid={`wa-recharge-preset-${p}`}
                  className={`rounded-lg px-2 py-2 text-sm font-medium ${credit === p ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{inr(p, 0)}</button>
              ))}
            </div>
            <label className="block text-sm text-gray-700">Or enter credit amount (₹)
              <input value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" data-testid="wa-recharge-amount"
                className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" aria-invalid={!valid} />
            </label>
            {!valid && <p className="text-xs text-red-700" data-testid="wa-recharge-invalid">Enter an amount between {inr(MIN, 0)} and {inr(MAX, 0)}.</p>}
            {valid && (
              <dl className="space-y-1 rounded-lg bg-gray-50 p-3 text-sm tabular-nums" data-testid="wa-recharge-summary">
                <div className="flex justify-between"><dt className="text-gray-600">WhatsApp credit</dt><dd>{inr(credit)}</dd></div>
                <div className="flex justify-between"><dt className="text-gray-600">GST 18%</dt><dd>{inr(gst)}</dd></div>
                <div className="flex justify-between border-t border-gray-200 pt-1 font-semibold"><dt>You pay</dt><dd data-testid="wa-recharge-total">{inr(total)}</dd></div>
                <div className="flex justify-between pt-1 text-xs text-gray-600"><dt>Balance after</dt>
                  <dd data-testid="wa-recharge-after">{after < 0 ? '−' : ''}{inr(Math.abs(after))}{balance < 0 ? ` (clears ${inr(Math.abs(balance))} owed)` : ''}</dd></div>
              </dl>
            )}
            {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="wa-recharge-error">{error}</p>}
            <button type="button" onClick={pay} disabled={!valid || busy} data-testid="wa-recharge-pay"
              className="w-full rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {busy ? 'Opening payment…' : valid ? `Pay ${inr(total)}` : 'Pay'}
            </button>
            <p className="text-center text-xs text-gray-500">Payments are processed securely by Cashfree. WLYL never sees your card or bank details.</p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
