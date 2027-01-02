// WhatsApp credits (#696): request bodies, checked with Zod before anything touches the database.
import { z } from 'zod'
import { TEMPLATE_CATEGORIES, TEMPLATE_KINDS, VARIABLE_FILLS, type Audience } from './rules'

const id = z.number().int().positive()

export const audienceSchema: z.ZodType<Audience> = z.union([
  z.object({ kind: z.literal('parents'), scope: z.literal('all') }),
  z.object({ kind: z.literal('parents'), scope: z.literal('classes'), classIds: z.array(id).min(1).max(500) }),
  z.object({ kind: z.literal('parents'), scope: z.literal('students'), studentIds: z.array(id).min(1).max(5000) }),
  z.object({ kind: z.literal('staff') }),
])

export const sendSchema = z.object({
  templateId: id,
  typed: z.array(z.string().max(1000)).max(20),
  audience: audienceSchema,
  // A marketing message may only go to people who agreed to hear from the school on WhatsApp.
  marketingConsent: z.boolean().optional(),
})

export const rechargeSchema = z.object({ credits: z.number().int().positive().max(10_000_000) })

const variableSchema = z.object({
  label: z.string().trim().min(1).max(60),
  example: z.string().trim().min(1).max(200),
  fill: z.enum(VARIABLE_FILLS),
})

export const templateSchema = z.object({
  label: z.string().trim().min(2).max(100),
  kind: z.enum(TEMPLATE_KINDS),
  category: z.enum(TEMPLATE_CATEGORIES),
  language: z.string().trim().regex(/^[a-z]{2}(?:_[A-Z]{2})?$/, 'Use a language code like en or en_US').default('en'),
  header: z.string().max(60).nullable().default(null),
  body: z.string().min(1).max(1024),
  footer: z.string().max(60).nullable().default(null),
  variables: z.array(variableSchema).max(20),
})

const packSchema = z.object({ credits: z.number().int().positive().max(10_000_000), bonus: z.number().int().min(0).max(10_000_000) })

export const settingsSchema = z.object({
  pricePerCredit: z.number().min(0).max(100),
  gstPercent: z.number().min(0).max(50),
  creditsUtility: z.number().int().min(1).max(1000),
  creditsMarketing: z.number().int().min(1).max(1000),
  metaCostUtility: z.number().min(0).max(100),
  metaCostMarketing: z.number().min(0).max(100),
  minRechargeCredits: z.number().int().min(1).max(10_000_000),
  maxRechargeCredits: z.number().int().min(1).max(10_000_000),
  lowBalanceCredits: z.number().int().min(0).max(10_000_000),
  packs: z.array(packSchema).max(8),
  salesOpen: z.boolean(),
}).refine(s => s.minRechargeCredits <= s.maxRechargeCredits, { message: 'The smallest recharge must not be more than the largest.' })
  .refine(s => s.packs.every(p => p.credits >= s.minRechargeCredits && p.credits <= s.maxRechargeCredits), { message: 'Every pack must be between the smallest and largest recharge.' })

export const creditsSchema = z.discriminatedUnion('mode', [
  // Paid another way (bank transfer, cheque): a recharge that counts as revenue.
  z.object({
    mode: z.literal('manual'), credits: z.number().int().positive().max(10_000_000), bonus: z.number().int().min(0).max(10_000_000).default(0),
    totalPaid: z.number().positive().max(10_000_000), paymentRef: z.string().trim().min(3).max(120), note: z.string().trim().max(300).nullable().default(null),
  }),
  // Free credits or a correction, with a reason. Negative takes credits away (never below zero).
  z.object({ mode: z.literal('adjust'), delta: z.number().int().min(-10_000_000).max(10_000_000).refine(n => n !== 0), note: z.string().trim().min(3).max(300) }),
])

export const firstError = (e: z.ZodError) => e.issues[0]?.message ?? 'Invalid request'
