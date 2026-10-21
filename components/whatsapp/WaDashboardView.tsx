'use client'

import { useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { currentMonthIST, monthLabel } from '@/components/billing/parts'
import { inr } from '@/lib/billingFormat'
import type { WaDashboard, WaLedgerType, WaPurposeKey } from '@/lib/whatsappTypes'
import { BalanceState, CategoryBreakdown, DailyBars, DeliveryStatus, PurposeBars, WaVizStyle } from './charts'

// One school's WhatsApp credits: balance, usage, delivery and history. The school's own screen and the
// platform admin's per-school drawer both render this, so what a school sees is exactly what we see.

export const PURPOSE_LABEL: Record<WaPurposeKey, string> = {
  login_details: 'Login details sent', password_reset: 'Password resets',
  account_changes: 'Account changes', announcements: 'Announcements', other: 'Other',
}
const LEDGER_LABEL: Record<WaLedgerType, string> = {
  grant: 'Plan credit', topup: 'Recharge', debit: 'Message sent', refund: 'Refund (not delivered)', adjustment: 'Correction',
  expiry: 'Plan credit expired', payout: 'Refunded on account closure',
}
const FIRST_MONTH = '2026-09'
const dateTimeIN = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const signedInr = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${inr(Math.abs(n))}`

function shiftMonth(m: string, by: number): string {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(Date.UTC(y, mo - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}

export function MonthPicker({ month, onChange, testId }: { month: string; onChange: (m: string) => void; testId: string }) {
  const now = currentMonthIST()
  return (
    <div className="flex items-center gap-1" data-testid={testId}>
      <button type="button" aria-label="Previous month" disabled={month <= FIRST_MONTH} onClick={() => onChange(shiftMonth(month, -1))}
        data-testid={`${testId}-prev`} className="rounded-md border border-gray-300 p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><ChevronLeft size={16} aria-hidden /></button>
      <span className="min-w-32 text-center text-sm font-medium text-gray-800" data-testid={`${testId}-label`}>{monthLabel(month)}</span>
      <button type="button" aria-label="Next month" disabled={month >= now} onClick={() => onChange(shiftMonth(month, 1))}
        data-testid={`${testId}-next`} className="rounded-md border border-gray-300 p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><ChevronRight size={16} aria-hidden /></button>
    </div>
  )
}

function Kpi({ label, value, sub, testId }: { label: string; value: string; sub?: string; testId: string }) {
  return (
    <div className="wa-card p-4" data-testid={testId}>
      <p className="text-xs" style={{ color: 'var(--wa-muted)' }}>{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: 'var(--wa-ink)' }}>{value}</p>
      {sub && <p className="mt-0.5 text-xs" style={{ color: 'var(--wa-ink-2)' }}>{sub}</p>}
    </div>
  )
}

export default function WaDashboardView({ data, month, onMonthChange, actions, testId = 'wa' }: {
  data: WaDashboard; month: string; onMonthChange: (m: string) => void
  actions?: ReactNode      // recharge button (school) or add-credit form (platform)
  testId?: string
}) {
  const [tab, setTab] = useState<'messages' | 'credit'>('messages')
  const delivered = data.status.delivered + data.status.read
  const reached = data.status.sent + delivered
  const deliveryRate = reached > 0 ? Math.round((delivered / reached) * 100) : null
  const negative = data.balance < 0

  return (
    <div className="wa-viz space-y-4" data-testid={testId}>
      <WaVizStyle />

      <div className="wa-card p-5" data-testid={`${testId}-balance-card`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs" style={{ color: 'var(--wa-muted)' }}>WhatsApp credit balance</p>
            <p className="mt-1 text-4xl font-semibold tabular-nums" style={{ color: negative ? 'var(--wa-crit)' : 'var(--wa-ink)' }} data-testid={`${testId}-balance`}>
              {negative ? '−' : ''}{inr(Math.abs(data.balance))}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {data.inPlan ? <BalanceState state={data.alertState} testId={`${testId}-state`} />
                : <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium" style={{ color: 'var(--wa-ink-2)', border: '1px solid var(--wa-ring)' }} data-testid={`${testId}-state`}>WhatsApp off</span>}
              {data.planCreditPerMonth > 0 && <span className="text-xs" style={{ color: 'var(--wa-ink-2)' }}>Your plan adds {inr(data.planCreditPerMonth, 0)} on the 1st of every month.</span>}
            </div>
            {data.balance > 0 && (
              <p className="mt-2 text-xs" style={{ color: 'var(--wa-ink-2)' }} data-testid={`${testId}-split`}>
                {data.planCreditLeft > 0 && <><strong style={{ color: 'var(--wa-ink)' }}>{inr(data.planCreditLeft)}</strong> plan credit — used first, expires {new Date(`${data.planCreditExpires}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })} · </>}
                <strong style={{ color: 'var(--wa-ink)' }}>{inr(data.paidCredit)}</strong> paid credit — never expires
              </p>
            )}
          </div>
          {actions && <div className="flex flex-col items-end gap-1.5">{actions}</div>}
        </div>
        {negative && (
          <p className="mt-4 rounded-lg px-3 py-2 text-sm" role="status" data-testid={`${testId}-negative-note`}
            style={{ color: 'var(--wa-ink)', border: '1px solid var(--wa-crit)' }}>
            Credit has run out and {inr(Math.abs(data.balance))} is owed. Password and login messages keep going out. The next recharge clears this first, and announcements stay paused until the balance is above zero.
          </p>
        )}
        {!data.inPlan && (
          <p className="mt-4 rounded-lg px-3 py-2 text-sm" role="status" data-testid={`${testId}-not-in-plan`} style={{ color: 'var(--wa-ink-2)', border: '1px solid var(--wa-ring)' }}>
            WhatsApp is turned off for this school, so no messages are sent. WLYL can turn it on (Platform Admin → WhatsApp → Schools).
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-800">Usage</p>
        <MonthPicker month={month} onChange={onMonthChange} testId={`${testId}-month`} />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi testId={`${testId}-kpi-messages`} label="Messages sent" value={data.messages.toLocaleString('en-IN')} sub="accepted by WhatsApp" />
        <Kpi testId={`${testId}-kpi-spent`} label="Credit used" value={inr(data.spent)} sub={data.messages > 0 ? `${inr(data.spent / data.messages, 3)} average per message` : undefined} />
        <Kpi testId={`${testId}-kpi-delivery`} label="Delivered" value={deliveryRate == null ? '—' : `${deliveryRate}%`} sub={reached > 0 ? `${delivered.toLocaleString('en-IN')} of ${reached.toLocaleString('en-IN')}` : 'nothing to measure yet'} />
      </div>

      <DailyBars data={data.daily} title="Messages per day" testId={`${testId}-daily`} />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <CategoryBreakdown testId={`${testId}-categories`} rows={data.byCategory} />
        <PurposeBars testId={`${testId}-purposes`} rows={data.byPurpose.map(p => ({ label: PURPOSE_LABEL[p.purpose], messages: p.messages, spent: p.spent })).sort((a, b) => b.messages - a.messages)} />
        <DeliveryStatus testId={`${testId}-delivery`} status={data.status} />
      </div>

      <div className="wa-card p-4">
        <div role="tablist" className="flex gap-1 border-b pb-2" style={{ borderColor: 'var(--wa-grid)' }}>
          {([['messages', 'Recent messages'], ['credit', 'Credit history']] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`${testId}-tab-${k}`}
              className={`rounded-md px-3 py-1.5 text-sm ${tab === k ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{label}</button>
          ))}
        </div>

        {tab === 'messages' && (
          data.recent.length === 0
            ? <p className="py-8 text-center text-sm" style={{ color: 'var(--wa-muted)' }} data-testid={`${testId}-messages-empty`}>No WhatsApp messages yet.</p>
            : <div className="overflow-x-auto"><table className="mt-2 w-full min-w-[560px] text-left text-sm" data-testid={`${testId}-messages`}>
                <thead><tr className="text-xs" style={{ color: 'var(--wa-muted)' }}>
                  <th className="py-2 font-medium">When</th><th className="py-2 font-medium">To</th><th className="py-2 font-medium">Purpose</th>
                  <th className="py-2 font-medium">Status</th><th className="py-2 text-right font-medium">Credit</th></tr></thead>
                <tbody>{data.recent.map(m => (
                  <tr key={m.id} style={{ borderTop: '1px solid var(--wa-grid)', color: 'var(--wa-ink)' }}>
                    <td className="py-2 whitespace-nowrap">{dateTimeIN(m.createdAt)}</td>
                    <td className="py-2">{m.recipientName ?? '—'} <span style={{ color: 'var(--wa-muted)' }}>{m.recipientPhone}</span></td>
                    <td className="py-2">{PURPOSE_LABEL[m.purpose]}</td>
                    <td className="py-2 capitalize" title={m.failureReason ?? undefined}>{m.status === 'blocked' ? 'Not sent' : m.status}</td>
                    <td className="py-2 text-right tabular-nums">{m.status === 'failed' || m.charge === 0 ? '—' : inr(m.charge, 3)}</td>
                  </tr>))}</tbody>
              </table></div>
        )}

        {tab === 'credit' && (
          data.ledger.length === 0
            ? <p className="py-8 text-center text-sm" style={{ color: 'var(--wa-muted)' }} data-testid={`${testId}-ledger-empty`}>No credit activity yet.</p>
            : <div className="overflow-x-auto"><table className="mt-2 w-full min-w-[520px] text-left text-sm" data-testid={`${testId}-ledger`}>
                <thead><tr className="text-xs" style={{ color: 'var(--wa-muted)' }}>
                  <th className="py-2 font-medium">When</th><th className="py-2 font-medium">What</th>
                  <th className="py-2 text-right font-medium">Amount</th><th className="py-2 text-right font-medium">Balance</th></tr></thead>
                <tbody>{data.ledger.map(l => (
                  <tr key={l.id} style={{ borderTop: '1px solid var(--wa-grid)', color: 'var(--wa-ink)' }}>
                    <td className="py-2 whitespace-nowrap">{dateTimeIN(l.createdAt)}</td>
                    <td className="py-2">{LEDGER_LABEL[l.type]}{l.reference ? <span style={{ color: 'var(--wa-muted)' }}> · {l.reference}</span> : null}{l.note ? <span className="block text-xs" style={{ color: 'var(--wa-muted)' }}>{l.note}</span> : null}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: l.amount > 0 ? 'var(--wa-good-text)' : 'var(--wa-ink)' }}>{signedInr(l.amount)}</td>
                    <td className="py-2 text-right tabular-nums">{l.balanceAfter < 0 ? '−' : ''}{inr(Math.abs(l.balanceAfter))}</td>
                  </tr>))}</tbody>
              </table></div>
        )}
      </div>
    </div>
  )
}
