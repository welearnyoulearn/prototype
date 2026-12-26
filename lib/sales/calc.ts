// The price of a sales quote (#597). Pure, so the builder shows the same total the server saves.
// Order: list price → term discount → salesperson's discount (capped). Each money figure is rounded to the rupee and
// GST is worked out on the rounded net. One-time charges get no discount, carry their own GST and join the first bill.
import { z } from 'zod'
import { PAID_TIERS, QUOTE_TERMS, TERM_INFO, type QuoteTerm, type SalesSettings } from './settings'

/** One plan as plan_pricing has it today. A null staffLimit means unlimited. */
export type QuotePlan = { tier: (typeof PAID_TIERS)[number]; name: string; monthly: number; yearly: number; staffLimit: number | null }

export const quoteInputSchema = z.object({
  tier: z.enum(PAID_TIERS),
  term: z.enum(QUOTE_TERMS),
  staff: z.number().int('Whole staff count').min(1, 'At least 1 staff login').max(100_000),
  addons: z.record(z.string(), z.number().int().min(0).max(1000)).default({}),   // add-on id → packs (staff packs are worked out)
  oneTime: z.record(z.string(), z.number().int().min(0).max(1000)).default({}),  // one-time id → count (1 for on/off charges)
  discountPct: z.number().min(0, 'Discount can’t be negative').max(100),
})
export type QuoteInput = z.infer<typeof quoteInputSchema>

export type QuoteLine = { id: string; name: string; detail: string; qty: number; list: number }
export type QuoteOnceLine = { id: string; name: string; detail: string; qty: number; each: number; net: number }
export type QuoteTotals = {
  tier: QuotePlan['tier']; planName: string; term: QuoteTerm; termLabel: string; per: string
  lines: QuoteLine[]          // the plan, then each add-on, at list price for the whole term
  included: string[]          // add-ons the plan already includes
  list: number                // recurring list price for the term
  termPct: number; termOff: number
  discountPct: number; discountOff: number
  net: number; gst: number; total: number   // recurring, for the term
  perMonth: number                          // net ÷ months, for comparing terms
  once: QuoteOnceLine[]; onceNet: number; onceGst: number; onceTotal: number
  firstBill: number                         // what the school pays first: the term (or first month) plus one-time charges
  needsApproval: boolean
  overMax: boolean                          // the discount was above the highest allowed and was cut to it
  planPrice: number                         // the plan alone after discounts, a month (monthly) or a year (yearly, 3 years)
  billingPeriod: 'monthly' | 'yearly'       // how the plan is set on the school from this quote
  gstPct: number
}

const rupees = (n: number) => Math.round(n)

/** Staff packs needed for `staff` logins on a plan, or 0 when the plan is unlimited or has no staff add-on. */
export function staffPacks(settings: SalesSettings, plan: QuotePlan, staff: number): number {
  const addon = settings.addons.find(a => a.id === 'staff')
  if (!addon || plan.staffLimit == null || addon.includedIn.includes(plan.tier) || !addon.availableIn.includes(plan.tier)) return 0
  const over = staff - plan.staffLimit
  return over > 0 ? Math.ceil(over / Math.max(1, addon.packSize)) : 0
}

export function priceQuote(settings: SalesSettings, plan: QuotePlan, input: QuoteInput): QuoteTotals {
  const { term } = input
  const info = TERM_INFO[term]
  const years = term === 'three' ? 3 : 1
  const pick = (monthly: number, yearly: number) => term === 'monthly' ? monthly : yearly * years

  const lines: QuoteLine[] = [{ id: 'plan', name: `${plan.name} plan`, detail: plan.staffLimit == null ? 'Unlimited staff logins' : `${plan.staffLimit} staff logins`, qty: 1, list: pick(plan.monthly, plan.yearly) }]
  const included: string[] = []
  for (const a of settings.addons) {
    if (a.includedIn.includes(plan.tier)) { if (a.id === 'staff' || (input.addons[a.id] ?? 0) > 0) included.push(a.name); continue }
    if (!a.availableIn.includes(plan.tier)) continue
    const qty = a.id === 'staff' ? Math.max(staffPacks(settings, plan, input.staff), input.addons[a.id] ?? 0) : (input.addons[a.id] ?? 0)
    if (qty > 0) lines.push({ id: a.id, name: a.name, detail: a.unit, qty, list: qty * pick(a.monthly, a.yearly) })
  }
  const list = lines.reduce((s, l) => s + l.list, 0)

  const termPct = term === 'yearly' ? settings.yearlyPct : term === 'three' ? settings.threeYearPct : 0
  const overMax = input.discountPct > settings.maxDiscountPct
  const discountPct = Math.min(input.discountPct, settings.maxDiscountPct)
  const afterTerm = rupees(list * (1 - termPct / 100))
  const net = rupees(afterTerm * (1 - discountPct / 100))
  const gst = rupees(net * settings.gstPct / 100)

  const once: QuoteOnceLine[] = []
  for (const c of settings.oneTime) {
    const asked = input.oneTime[c.id] ?? 0
    if (asked <= 0) continue
    const qty = c.perUnit ? asked : 1
    once.push({ id: c.id, name: c.name, detail: c.unit, qty, each: c.price, net: qty * c.price })
  }
  const onceNet = once.reduce((s, l) => s + l.net, 0)
  const onceGst = rupees(onceNet * settings.gstPct / 100)

  const planAfter = rupees(rupees(plan[term === 'monthly' ? 'monthly' : 'yearly'] * (1 - termPct / 100)) * (1 - discountPct / 100))
  return {
    tier: plan.tier, planName: plan.name, term, termLabel: info.label, per: info.per,
    lines, included, list,
    termPct, termOff: list - afterTerm,
    discountPct, discountOff: afterTerm - net,
    net, gst, total: net + gst,
    perMonth: rupees(net / info.months),
    once, onceNet, onceGst, onceTotal: onceNet + onceGst,
    firstBill: net + gst + onceNet + onceGst,
    needsApproval: discountPct > settings.approvalAbovePct,
    overMax,
    planPrice: planAfter,
    billingPeriod: term === 'monthly' ? 'monthly' : 'yearly',
    gstPct: settings.gstPct,
  }
}

export const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')
