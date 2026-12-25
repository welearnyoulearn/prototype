'use client'

import { inr, type QuoteTotals } from '@/lib/sales/calc'

// The price breakdown of a quote: in the builder as you type, on the quote page and on its printed copy.
export default function QuoteSummary({ t }: { t: QuoteTotals }) {
  const row = 'flex justify-between gap-4 py-1'
  return (
    <div className="text-sm" data-testid="quote-summary">
      {t.lines.map(l => (
        <div key={l.id} className={row}>
          <span>{l.name}{l.qty > 1 ? ` × ${l.qty}` : ''}{l.detail && <span className="block text-xs text-gray-500">{l.detail}</span>}</span>
          <span className="tabular-nums">{inr(l.list)}</span>
        </div>
      ))}
      {t.included.length > 0 && <p className="py-1 text-xs text-gray-500">Included in {t.planName}: {t.included.join(', ')}</p>}
      {t.termOff > 0 && <div className={`${row} text-green-700`}><span>{t.termLabel} discount ({t.termPct}%)</span><span className="tabular-nums">−{inr(t.termOff)}</span></div>}
      {t.discountOff > 0 && <div className={`${row} text-green-700`}><span>Special discount ({t.discountPct}%)</span><span className="tabular-nums">−{inr(t.discountOff)}</span></div>}
      <div className={`${row} border-t border-gray-200 mt-1 pt-2`}><span>Price {t.per}</span><span className="tabular-nums">{inr(t.net)}</span></div>
      <div className={row}><span>GST ({t.gstPct}%)</span><span className="tabular-nums">{inr(t.gst)}</span></div>
      <div className={`${row} font-semibold`}><span>Total {t.per}</span><span className="tabular-nums" data-testid="quote-total">{inr(t.total)}</span></div>
      {t.term !== 'monthly' && <p className="text-xs text-gray-500">That works out to {inr(t.perMonth)} a month before GST.</p>}
      {t.once.length > 0 && <>
        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-gray-500">One time</p>
        {t.once.map(o => <div key={o.id} className={row}><span>{o.name}{o.qty > 1 ? ` × ${o.qty}` : ''}</span><span className="tabular-nums">{inr(o.net)}</span></div>)}
        <div className={row}><span>GST ({t.gstPct}%)</span><span className="tabular-nums">{inr(t.onceGst)}</span></div>
      </>}
      <div className="mt-3 flex justify-between gap-4 rounded-lg bg-primary-soft px-3 py-2 font-semibold text-primary-strong">
        <span>First payment</span><span className="tabular-nums" data-testid="quote-first-bill">{inr(t.firstBill)}</span>
      </div>
    </div>
  )
}
