import type { Metadata } from 'next'
import Link from 'next/link'
import pool, { ensureDB } from '@/lib/db'
import LegalPage from '@/components/legal/LegalPage'

export const metadata: Metadata = { title: 'Pricing · WeLearnYouLearn' }
// Prices are read from Platform Admin's settings on every request, so this page never goes stale.
export const dynamic = 'force-dynamic'

type Plan = { tier: string; name: string; description: string | null; monthly: number | null; yearly: number | null; credit: number }
type Rate = { category: string; price: number }

const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })
const TYPE: Record<string, string> = {
  authentication: 'One-time codes (password reset)',
  utility: 'Login details, account notices and most school notices',
  marketing: 'Event invitations and other messages WhatsApp classes as marketing',
}

async function load(): Promise<{ plans: Plan[]; rates: Rate[]; fee: number } | null> {
  try {
    await ensureDB()
    const [plans, rates, fee] = await Promise.all([
      pool.query<Plan>(
        `SELECT p.tier, p.display_name AS name, p.description, p.monthly_price::float8 AS monthly, p.yearly_price::float8 AS yearly,
                COALESCE(g.monthly_credit, 0)::float8 AS credit
           FROM plan_pricing p LEFT JOIN whatsapp_plan_grants g ON g.tier = p.tier
          WHERE p.tier <> 'none' AND COALESCE(p.is_public, TRUE) AND COALESCE(p.is_active, TRUE)
          ORDER BY p.sort_order, p.monthly_price`),
      pool.query<Rate>(`SELECT category, price::float8 AS price FROM whatsapp_rates ORDER BY price`),
      pool.query<{ value: number }>(`SELECT value::float8 AS value FROM whatsapp_settings WHERE key = 'recharge_fee_percent'`),
    ])
    return { plans: plans.rows, rates: rates.rows, fee: fee.rows[0]?.value ?? 5 }
  } catch (err) {
    console.error('[pricing] load failed', err)
    return null
  }
}

export default async function PricingPage() {
  const data = await load()
  return (
    <LegalPage title="Pricing" current="/pricing">
      <p>All prices are in Indian rupees. GST at 18% is added to every invoice.</p>

      <h2>Plans</h2>
      {data && data.plans.length > 0 ? (
        <table data-testid="pricing-plans">
          <thead><tr><th>Plan</th><th>Monthly</th><th>Yearly</th><th>Free WhatsApp credit / month</th></tr></thead>
          <tbody>{data.plans.map(p => (
            <tr key={p.tier}>
              <td><strong>{p.name}</strong>{p.description ? <span className="block text-sm text-[#626e66]">{p.description}</span> : null}</td>
              <td>{p.monthly != null && p.monthly > 0 ? inr(p.monthly) : 'On request'}</td>
              <td>{p.yearly != null && p.yearly > 0 ? inr(p.yearly) : 'On request'}</td>
              <td>{p.credit > 0 ? inr(p.credit) : '—'}</td>
            </tr>))}</tbody>
        </table>
      ) : <p>Plan prices are shared on request — <Link href="/contact">contact us</Link>.</p>}
      <p className="text-sm text-[#626e66]">The price agreed in a school&apos;s plan applies until its renewal.</p>

      <h2>WhatsApp messages</h2>
      <p>Messages are paid from the school&apos;s WhatsApp credit, per message delivered:</p>
      {data && data.rates.length > 0 && (
        <table data-testid="pricing-whatsapp">
          <thead><tr><th>Message type</th><th>Price per message</th></tr></thead>
          <tbody>{data.rates.map(r => (
            <tr key={r.category}><td>{TYPE[r.category] ?? r.category}</td><td>{inr(r.price)}</td></tr>))}</tbody>
        </table>
      )}
      <ul>
        <li>Schools recharge WhatsApp credit online from ₹100. A platform fee of {data ? data.fee : 5}% is kept from each recharge: a ₹100 recharge costs ₹118 including GST and adds {inr(100 - (data ? data.fee : 5))} of credit.</li>
        <li>Each plan&apos;s free monthly credit is used first and expires at the end of the month. Paid credit never expires.</li>
        <li>Messages that are not delivered are not charged. See the <Link href="/refund-policy">Refund &amp; Cancellation Policy</Link>.</li>
      </ul>
    </LegalPage>
  )
}
