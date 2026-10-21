'use client'

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CheckCheck, Clock, Eye, Ban, TriangleAlert, CircleCheck, CircleAlert } from 'lucide-react'
import { inr } from '@/lib/billingFormat'
import type { WaAlertState, WaCategory, WaMessageStatus } from '@/lib/whatsappTypes'

// Chart pieces shared by the school's WhatsApp screen and the platform dashboard. Colours follow the
// dataviz palette: three categories take categorical slots 1-3 (validated all-pairs in both modes),
// everything is declared as tokens here so light/dark swap in one place, and status colours are
// always paired with an icon and a word.

export const CATEGORY_LABEL: Record<WaCategory, string> = {
  utility: 'Utility', authentication: 'Authentication', marketing: 'Marketing',
}
export const CATEGORY_HELP: Record<WaCategory, string> = {
  utility: 'Login details, reset links, account changes, most school messages',
  authentication: 'Parent password-reset codes',
  marketing: 'Event invitations and other messages Meta files as Marketing',
}
const CATEGORY_VAR: Record<WaCategory, string> = {
  utility: 'var(--wa-series-1)', authentication: 'var(--wa-series-2)', marketing: 'var(--wa-series-3)',
}

export function WaVizStyle() {
  return (
    <style>{`
      .wa-viz {
        --wa-surface: #fcfcfb; --wa-ink: #0b0b0b; --wa-ink-2: #52514e; --wa-muted: #898781;
        --wa-grid: #e1e0d9; --wa-axis: #c3c2b7; --wa-ring: rgba(11,11,11,0.10);
        --wa-series-1: #2a78d6; --wa-series-2: #eb6834; --wa-series-3: #1baf7a;
        --wa-good: #0ca30c; --wa-good-text: #006300; --wa-warn: #fab219; --wa-warn-text: #7a5200; --wa-crit: #d03b3b;
      }
      @media (prefers-color-scheme: dark) {
        :root:where(:not([data-theme="light"])) .wa-viz {
          --wa-surface: #1a1a19; --wa-ink: #f0efec; --wa-ink-2: #c3c2b7; --wa-grid: #2c2c2a; --wa-axis: #383835;
          --wa-ring: rgba(255,255,255,0.10);
          --wa-series-1: #3987e5; --wa-series-2: #d95926; --wa-series-3: #199e70;
          --wa-good-text: #0ca30c; --wa-warn-text: #fab219;
        }
      }
      :root[data-theme="dark"] .wa-viz {
        --wa-surface: #1a1a19; --wa-ink: #f0efec; --wa-ink-2: #c3c2b7; --wa-grid: #2c2c2a; --wa-axis: #383835;
        --wa-ring: rgba(255,255,255,0.10);
        --wa-series-1: #3987e5; --wa-series-2: #d95926; --wa-series-3: #199e70;
        --wa-good-text: #0ca30c; --wa-warn-text: #fab219;
      }
      .wa-viz .wa-card { background: var(--wa-surface); color: var(--wa-ink); border: 1px solid var(--wa-ring); border-radius: 12px; }
    `}</style>
  )
}

const dayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

type DayPoint = { day: string; messages: number; spent: number }

// Daily messages for the month: one series, so no legend box; the title names it. Tooltip on hover/focus,
// and a table view for anyone who cannot use the chart.
export function DailyBars({ data, title, testId }: { data: DayPoint[]; title: string; testId: string }) {
  const total = data.reduce((a, d) => a + d.messages, 0)
  return (
    <figure className="wa-card p-4" data-testid={testId} aria-label={`${title}: ${total} messages`}>
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>{title}</span>
        <span className="text-xs" style={{ color: 'var(--wa-muted)' }}>{total.toLocaleString('en-IN')} messages</span>
      </figcaption>
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm" style={{ color: 'var(--wa-muted)' }} data-testid={`${testId}-empty`}>No messages sent in this month yet.</p>
      ) : (
        <div className="mt-3 h-44" role="img" aria-label={`Bar chart of messages sent per day. Busiest day ${dayShort(data.reduce((a, d) => (d.messages > a.messages ? d : a)).day)}.`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke="var(--wa-grid)" />
              <XAxis dataKey="day" tickFormatter={dayShort} tickLine={false} axisLine={{ stroke: 'var(--wa-axis)' }}
                tick={{ fill: 'var(--wa-muted)', fontSize: 11 }} minTickGap={24} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: 'var(--wa-muted)', fontSize: 11 }} />
              <Tooltip cursor={{ fill: 'var(--wa-grid)', opacity: 0.5 }} content={<DayTooltip />} />
              <Bar dataKey="messages" fill="var(--wa-series-1)" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {data.length > 0 && (
        <details className="mt-2 text-xs" style={{ color: 'var(--wa-ink-2)' }}>
          <summary className="cursor-pointer select-none" data-testid={`${testId}-table-toggle`}>View as table</summary>
          <table className="mt-2 w-full text-left tabular-nums">
            <thead><tr style={{ color: 'var(--wa-muted)' }}><th className="py-1 font-medium">Day</th><th className="py-1 font-medium text-right">Messages</th><th className="py-1 font-medium text-right">Credit used</th></tr></thead>
            <tbody>{data.map(d => (
              <tr key={d.day} style={{ borderTop: '1px solid var(--wa-grid)' }}>
                <td className="py-1">{dayShort(d.day)}</td><td className="py-1 text-right">{d.messages}</td><td className="py-1 text-right">{inr(d.spent)}</td>
              </tr>))}</tbody>
          </table>
        </details>
      )}
    </figure>
  )
}

function DayTooltip({ active, payload }: { active?: boolean; payload?: { payload: DayPoint }[] }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className="rounded-lg px-3 py-2 text-xs shadow-md" style={{ background: 'var(--wa-surface)', border: '1px solid var(--wa-ring)', color: 'var(--wa-ink)' }}>
      <p className="font-semibold">{dayShort(d.day)}</p>
      <p className="mt-0.5 tabular-nums" style={{ color: 'var(--wa-ink-2)' }}>{d.messages} messages · {inr(d.spent)}</p>
    </div>
  )
}

// Messages and credit by Meta category. A legend is always present (identity never rests on colour alone);
// each row also names its category and shows its own figures.
export function CategoryBreakdown({ rows, testId, showCost }: {
  rows: { category: WaCategory; messages: number; spent: number; price?: number; ourCost?: number }[]
  testId: string; showCost?: boolean
}) {
  const max = Math.max(1, ...rows.map(r => r.messages))
  return (
    <div className="wa-card p-4" data-testid={testId}>
      <p className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>By message type</p>
      <ul className="mt-3 space-y-3">
        {rows.map(r => (
          <li key={r.category} data-testid={`${testId}-${r.category}`}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex items-center gap-2" style={{ color: 'var(--wa-ink)' }}>
                <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: CATEGORY_VAR[r.category] }} />
                {CATEGORY_LABEL[r.category]}
              </span>
              <span className="tabular-nums" style={{ color: 'var(--wa-ink-2)' }}>
                {r.messages.toLocaleString('en-IN')} · {inr(r.spent)}
                {showCost && r.ourCost != null && <span style={{ color: 'var(--wa-muted)' }}> (Meta {inr(r.ourCost)})</span>}
              </span>
            </div>
            <div className="mt-1.5 h-2 rounded-full" style={{ background: 'var(--wa-grid)' }} aria-hidden>
              <div className="h-2 rounded-full" style={{ width: `${(r.messages / max) * 100}%`, background: CATEGORY_VAR[r.category], minWidth: r.messages > 0 ? 6 : 0 }} />
            </div>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--wa-muted)' }}>
              {CATEGORY_HELP[r.category]}{r.price != null ? ` · ${inr(r.price)} per message` : ''}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}

// What the credit was spent on: one measure, so a single hue; labelled directly.
export function PurposeBars({ rows, testId }: { rows: { label: string; messages: number; spent: number }[]; testId: string }) {
  const max = Math.max(1, ...rows.map(r => r.messages))
  return (
    <div className="wa-card p-4" data-testid={testId}>
      <p className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>What it was used for</p>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--wa-muted)' }}>Nothing sent yet.</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {rows.map(r => (
            <li key={r.label}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span style={{ color: 'var(--wa-ink)' }}>{r.label}</span>
                <span className="tabular-nums" style={{ color: 'var(--wa-ink-2)' }}>{r.messages.toLocaleString('en-IN')} · {inr(r.spent)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full" style={{ background: 'var(--wa-grid)' }} aria-hidden>
                <div className="h-2 rounded-full" style={{ width: `${(r.messages / max) * 100}%`, background: 'var(--wa-series-1)', minWidth: r.messages > 0 ? 6 : 0 }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const STATUS_ITEMS: { key: keyof WaMessageStatus; label: string; icon: typeof CheckCheck; tone: string }[] = [
  { key: 'delivered', label: 'Delivered', icon: CheckCheck, tone: 'var(--wa-good-text)' },
  { key: 'read', label: 'Read', icon: Eye, tone: 'var(--wa-good-text)' },
  { key: 'sent', label: 'Sent, awaiting delivery', icon: Clock, tone: 'var(--wa-ink-2)' },
  { key: 'failed', label: 'Failed (credit returned)', icon: TriangleAlert, tone: 'var(--wa-crit)' },
  { key: 'blocked', label: 'Not sent (not in plan)', icon: Ban, tone: 'var(--wa-warn-text)' },
]

export function DeliveryStatus({ status, testId }: { status: WaMessageStatus; testId: string }) {
  return (
    <div className="wa-card p-4" data-testid={testId}>
      <p className="text-sm font-semibold" style={{ color: 'var(--wa-ink)' }}>Delivery</p>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-1">
        {STATUS_ITEMS.map(({ key, label, icon: Icon, tone }) => (
          <li key={key} className="flex items-center justify-between gap-2 text-sm" data-testid={`${testId}-${key}`}>
            <span className="flex items-center gap-2" style={{ color: 'var(--wa-ink-2)' }}><Icon size={15} aria-hidden style={{ color: tone }} />{label}</span>
            <span className="font-semibold tabular-nums" style={{ color: 'var(--wa-ink)' }}>{status[key].toLocaleString('en-IN')}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const STATE_STYLE: Record<WaAlertState, { label: string; icon: typeof CircleCheck; color: string }> = {
  ok: { label: 'Healthy', icon: CircleCheck, color: 'var(--wa-good-text)' },
  low: { label: 'Running low', icon: TriangleAlert, color: 'var(--wa-warn-text)' },
  negative: { label: 'Credit used up', icon: CircleAlert, color: 'var(--wa-crit)' },
}

export function BalanceState({ state, testId }: { state: WaAlertState; testId: string }) {
  const s = STATE_STYLE[state]
  const Icon = s.icon
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium" data-testid={testId}
      style={{ color: s.color, border: '1px solid var(--wa-ring)', background: 'var(--wa-surface)' }}>
      <Icon size={13} aria-hidden />{s.label}
    </span>
  )
}
