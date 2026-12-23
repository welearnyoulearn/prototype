'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { inr } from '@/lib/sales/calc'
import { STATUS_LABEL, type Quote } from '@/lib/sales/quotes'
import { useStaff } from '../components/StaffContext'
import { STATUS_STYLE } from './components/status'

// Platform Admin → Sales (#597): every quote a salesperson is working on, what waits for a sales manager, and the schools
// won but not added yet. Salespeople see their own; a sales manager and above see everyone's.

type Counts = Record<'open' | 'pending' | 'won' | 'lost' | 'all' | 'wonMonth' | 'wonMonthValue' | 'toOnboard', number>
const VIEWS = [['open', 'Open'], ['pending', 'Waiting for approval'], ['won', 'Won'], ['lost', 'Lost'], ['all', 'All']] as const
type View = (typeof VIEWS)[number][0]

export default function SalesPage() {
  const { can } = useStaff()
  const seesAll = can('sales.quotes.all')
  const [view, setView] = useState<View>('open')
  const [mine, setMine] = useState(false)
  const [data, setData] = useState<{ quotes: Quote[]; counts: Counts } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    setData(null); setError('')
    fetch(`/api/platform/sales/quotes?view=${view}${mine ? '&mine=1' : ''}`, { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(); const d = await r.json() as { quotes: Quote[]; counts: Counts }; if (live) setData(d) })
      .catch(() => { if (live) setError('Could not load quotes. Refresh to try again.') })
    return () => { live = false }
  }, [view, mine])

  const c = data?.counts
  return (
    <div className="max-w-6xl p-6" data-testid="sales-page">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Sales</h1>
          <p className="mt-1 text-sm text-gray-500">Make a quote, share it with the school, and add the school when they say yes.</p>
        </div>
        <div className="flex gap-2">
          {can(['sales.kit', 'sales.kit.edit']) && <Button asChild variant="outline"><Link href="/platform-admin/sales/kit" data-testid="sales-open-kit">Sales kit</Link></Button>}
          {can('sales.quotes') && <Button asChild><Link href="/platform-admin/sales/quotes/new" data-testid="sales-new-quote">New quote</Link></Button>}
        </div>
      </div>

      {c && <div className="mt-5 grid gap-3 sm:grid-cols-4" data-testid="sales-stats">
        {[['Open quotes', String(c.open)], ['Waiting for approval', String(c.pending)], ['Won this month', `${c.wonMonth} · ${inr(c.wonMonthValue)}`], ['Won, school not added', String(c.toOnboard)]].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">{k}</p><p className="mt-1 text-lg font-semibold text-gray-900">{v}</p></div>))}
      </div>}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {VIEWS.map(([v, label]) => (
          <Button key={v} size="sm" variant={view === v ? 'default' : 'outline'} onClick={() => setView(v)} data-testid={`sales-view-${v}`}>
            {label}{c ? ` (${c[v]})` : ''}
          </Button>))}
        {seesAll && <label className="ml-auto flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} data-testid="sales-mine" />Only my quotes</label>}
      </div>

      {error && <p role="alert" data-testid="sales-error" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!data ? !error && <p className="mt-6 text-sm text-gray-500">Loading…</p> : data.quotes.length === 0 ? (
        <p className="mt-6 text-sm text-gray-600" data-testid="sales-empty">No quotes here yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm" data-testid="sales-quotes">
            <thead className="bg-gray-50 text-left text-xs text-gray-500"><tr>
              <th className="px-4 py-2">Quote</th><th className="px-4 py-2">School</th><th className="px-4 py-2">Plan</th><th className="px-4 py-2 text-right">Price</th>
              <th className="px-4 py-2">Status</th>{seesAll && <th className="px-4 py-2">Salesperson</th>}<th className="px-4 py-2">Updated</th>
            </tr></thead>
            <tbody>{data.quotes.map(q => (
              <tr key={q.id} className="border-t border-gray-100 hover:bg-gray-50" data-testid={`sales-quote-${q.id}`}>
                <td className="px-4 py-2"><Link href={`/platform-admin/sales/quotes/${q.id}`} className="font-medium text-purple-700 hover:underline">{q.number}</Link></td>
                <td className="px-4 py-2">{q.schoolName}{q.city && <span className="block text-xs text-gray-500">{q.city}</span>}</td>
                <td className="px-4 py-2">{q.totals.planName} · {q.totals.termLabel}</td>
                <td className="px-4 py-2 text-right tabular-nums">{inr(q.totals.net)}{q.discountPct > 0 && <span className="block text-xs text-gray-500">{q.discountPct}% off</span>}</td>
                <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[q.status]}`}>{STATUS_LABEL[q.status]}</span>
                  {q.status === 'won' && !q.schoolId && <span className="block text-xs text-amber-700">School not added</span>}</td>
                {seesAll && <td className="px-4 py-2">{q.createdByName ?? '—'}</td>}
                <td className="px-4 py-2 text-gray-500">{new Date(q.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}
