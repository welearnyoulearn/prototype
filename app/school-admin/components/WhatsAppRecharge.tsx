'use client'

import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fetchJSON } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'
import { INDIAN_MOBILE_ERROR, normalizeIndianMobile, sanitizeMobileTyping } from '@/lib/phone'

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

// open/onOpenChange are owned by the WhatsApp screen so other places (a paused message, the composer) can open it too.
export default function WhatsAppRecharge({ balance, feePercent, defaultPhone, open, onOpenChange: setOpen }: { balance: number; feePercent: number; defaultPhone: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  // Cashfree needs a mobile number on every payment (it sends the receipt there).
  const [phone, setPhone] = useState(defaultPhone ?? '')
  const phoneOk = normalizeIndianMobile(phone) !== null
  const [amount, setAmount] = useState('1000')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Same split as the server (lib/whatsappRecharge.ts rechargeTotals): ₹100 at 5% → ₹5 fee, ₹95 credit, GST on ₹100.
  const recharge = Number(amount)
  const valid = Number.isFinite(recharge) && recharge >= MIN && recharge <= MAX && Math.round(recharge * 100) === recharge * 100
  const fee = valid ? r2((recharge * feePercent) / 100) : 0
  const credit = valid ? r2(recharge - fee) : 0
  const gst = valid ? r2(recharge * GST) : 0
  const total = valid ? r2(recharge + gst) : 0
  const after = r2(balance + credit)

  async function pay() {
    if (!valid || !phoneOk || busy) return
    setBusy(true); setError('')
    try {
      const order = await fetchJSON<{ orderId: string; paymentSessionId: string; mode: 'sandbox' | 'production' }>(
        '/api/whatsapp/recharge', { method: 'POST', body: JSON.stringify({ amount: recharge, phone: normalizeIndianMobile(phone) }) })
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
      <Dialog open={open} onOpenChange={o => { if (!busy) { setOpen(o); setError('') } }}>
        <DialogContent className="sm:max-w-md" data-testid="wa-recharge-dialog">
          <DialogHeader>
            <DialogTitle>Recharge WhatsApp credit</DialogTitle>
            <DialogDescription>Pay online by UPI, card or net banking. Credit is added as soon as the payment is confirmed.{feePercent > 0 ? ` A ${feePercent}% platform fee applies to every recharge.` : ''}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Recharge amount">
              {PRESETS.map(p => (
                <button key={p} type="button" role="radio" aria-checked={recharge === p} onClick={() => setAmount(String(p))} data-testid={`wa-recharge-preset-${p}`}
                  className={`rounded-lg px-2 py-2 text-sm font-medium ${recharge === p ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{inr(p, 0)}</button>
              ))}
            </div>
            <label className="block text-sm text-gray-700">Or enter recharge amount (₹)
              <input value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" data-testid="wa-recharge-amount"
                className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" aria-invalid={!valid} />
            </label>
            {!valid && <p className="text-xs text-red-700" data-testid="wa-recharge-invalid">Enter an amount between {inr(MIN, 0)} and {inr(MAX, 0)}.</p>}
            {valid && (
              <dl className="space-y-1 rounded-lg bg-gray-50 p-3 text-sm tabular-nums" data-testid="wa-recharge-summary">
                <div className="flex justify-between"><dt className="text-gray-600">Recharge</dt><dd>{inr(recharge)}</dd></div>
                {fee > 0 && <div className="flex justify-between"><dt className="text-gray-600">Platform fee {feePercent}%</dt><dd data-testid="wa-recharge-fee">−{inr(fee)}</dd></div>}
                <div className="flex justify-between font-medium"><dt>WhatsApp credit added</dt><dd data-testid="wa-recharge-credit">{inr(credit)}</dd></div>
                <div className="flex justify-between pt-1"><dt className="text-gray-600">GST 18% on {inr(recharge)}</dt><dd>{inr(gst)}</dd></div>
                <div className="flex justify-between border-t border-gray-200 pt-1 font-semibold"><dt>You pay</dt><dd data-testid="wa-recharge-total">{inr(total)}</dd></div>
                <div className="flex justify-between pt-1 text-xs text-gray-600"><dt>Balance after</dt>
                  <dd data-testid="wa-recharge-after">{after < 0 ? '−' : ''}{inr(Math.abs(after))}{balance < 0 ? ` (clears ${inr(Math.abs(balance))} owed)` : ''}</dd></div>
              </dl>
            )}
            <label className="block text-sm text-gray-700">Mobile number for payment receipt
              <input value={phone} onChange={e => setPhone(sanitizeMobileTyping(e.target.value))} type="tel" inputMode="numeric" autoComplete="tel-national"
                placeholder="10-digit mobile" data-testid="wa-recharge-phone" aria-invalid={phone.length > 0 && !phoneOk}
                className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm ${phone.length > 0 && !phoneOk ? 'border-red-400' : 'border-gray-300'}`} />
              <span className="mt-1 block text-xs text-gray-500">Cashfree sends the payment confirmation to this number.</span>
            </label>
            {phone.length > 0 && !phoneOk && <p className="text-xs text-red-700" data-testid="wa-recharge-phone-invalid">{INDIAN_MOBILE_ERROR}</p>}
            {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="wa-recharge-error">{error}</p>}
            <button type="button" onClick={pay} disabled={!valid || !phoneOk || busy} data-testid="wa-recharge-pay"
              className="w-full rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {busy ? 'Opening payment…' : valid ? `Pay ${inr(total)}` : 'Pay'}
            </button>
            <p className="text-center text-xs text-gray-500" data-testid="wa-recharge-terms">Paid credit never expires and is refundable only if your school&apos;s account is closed. Monthly plan credit is used first and expires at the end of each month. <a href="/refund-policy" target="_blank" rel="noopener" className="underline" data-testid="wa-recharge-policy-link">Refund policy</a></p>
            <p className="text-center text-xs text-gray-500">Payments are processed securely by Cashfree. WLYL never sees your card or bank details.</p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
