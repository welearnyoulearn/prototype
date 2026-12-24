// Sales quote settings (#597): GST, term discounts, discount limits, add-ons and one-time charges. Pure — no DB — so the
// quote builder, the server and the tests read the same rules. Plan prices are NOT here: they come live from plan_pricing.
import { z } from 'zod'

export const QUOTE_TERMS = ['monthly', 'yearly', 'three'] as const
export type QuoteTerm = (typeof QUOTE_TERMS)[number]
export const TERM_INFO: Record<QuoteTerm, { label: string; per: string; months: number }> = {
  monthly: { label: 'Monthly', per: 'a month', months: 1 },
  yearly: { label: 'Yearly', per: 'a year', months: 12 },
  three: { label: '3 years', per: 'for 3 years', months: 36 },
}

export const PAID_TIERS = ['basic', 'standard', 'premium'] as const
export type PaidTier = (typeof PAID_TIERS)[number]

const pct = z.number().min(0, 'Can’t be below 0%').max(100, 'Can’t be above 100%')
const money = z.number().min(0, 'Can’t be negative').max(10_000_000, 'Too high')
const id = z.string().trim().regex(/^[a-z][a-z0-9_-]{0,29}$/, 'Use lower-case letters, numbers, - or _')

/** A monthly add-on, priced per pack. `staff` is special: packs are added automatically for staff over the plan's limit. */
export const addonSchema = z.object({
  id,
  name: z.string().trim().min(2, 'Name the add-on').max(60),
  unit: z.string().trim().max(60).default(''),
  packSize: z.number().int().min(1).max(100_000).default(1),
  monthly: money,
  yearly: money,
  availableIn: z.array(z.enum(PAID_TIERS)).default([]),
  includedIn: z.array(z.enum(PAID_TIERS)).default([]),
})
export type Addon = z.infer<typeof addonSchema>

/** A charge paid once, on the first bill. No discounts apply to it. `perUnit` lets the salesperson choose how many. */
export const oneTimeSchema = z.object({
  id,
  name: z.string().trim().min(2, 'Name the charge').max(60),
  unit: z.string().trim().max(60).default(''),
  price: money,
  perUnit: z.boolean().default(false),
})
export type OneTime = z.infer<typeof oneTimeSchema>

export const salesSettingsSchema = z.object({
  gstPct: pct,
  yearlyPct: pct,          // extra discount for paying a year at once (on top of the plan's own yearly price)
  threeYearPct: pct,       // discount for paying 3 years at once
  approvalAbovePct: pct,   // a salesperson's discount above this waits for a manager
  maxDiscountPct: pct,     // nobody can quote a discount above this
  validDays: z.number().int().min(1).max(365),
  addons: z.array(addonSchema).max(20),
  oneTime: z.array(oneTimeSchema).max(20),
}).refine(s => s.approvalAbovePct <= s.maxDiscountPct, { message: 'The approval limit can’t be above the highest discount', path: ['approvalAbovePct'] })
  .refine(s => new Set(s.addons.map(a => a.id)).size === s.addons.length, { message: 'Two add-ons have the same id', path: ['addons'] })
  .refine(s => new Set(s.oneTime.map(a => a.id)).size === s.oneTime.length, { message: 'Two one-time charges have the same id', path: ['oneTime'] })
export type SalesSettings = z.infer<typeof salesSettingsSchema>

// Taken from the standalone WLYL quote tool so quotes come out the same after the move.
export const DEFAULT_SALES_SETTINGS: SalesSettings = {
  gstPct: 18,
  yearlyPct: 0,
  threeYearPct: 10,
  approvalAbovePct: 10,
  maxDiscountPct: 20,
  validDays: 15,
  addons: [
    { id: 'staff', name: 'Extra staff logins', unit: 'pack of 5 logins', packSize: 5, monthly: 199, yearly: 1990, availableIn: ['basic', 'standard'], includedIn: ['premium'] },
    { id: 'wa', name: 'Extra WhatsApp messages', unit: '1,000 messages a month', packSize: 1, monthly: 200, yearly: 2000, availableIn: ['standard', 'premium'], includedIn: [] },
  ],
  oneTime: [
    { id: 'setup', name: 'Setup', unit: '', price: 0, perUnit: false },
    { id: 'import', name: 'Data import', unit: 'from your old records', price: 2000, perUnit: false },
    { id: 'training', name: 'Training visit', unit: 'per visit', price: 1500, perUnit: true },
  ],
}

/** Settings read from the DB may be from an older build: anything missing or broken falls back to the defaults. */
export function readSettings(raw: unknown): SalesSettings {
  const merged = { ...DEFAULT_SALES_SETTINGS, ...(raw && typeof raw === 'object' ? raw as object : {}) }
  const parsed = salesSettingsSchema.safeParse(merged)
  return parsed.success ? parsed.data : DEFAULT_SALES_SETTINGS
}
