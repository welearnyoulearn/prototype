// AI add-on (#697): the pure rules, with no imports, so they can be unit-tested on their own.
// A parent pays WLYL once for one child; that child gets the AI tutor (AI Pro) until the add-on ends, with a cap
// on questions each period (a month by default), even when the child's school has no AI plan.

export const CAP_PERIODS = ['day', 'week', 'month'] as const
export type CapPeriod = (typeof CAP_PERIODS)[number]

export type AiTier = 'none' | 'ai_basic' | 'ai_pro'

export type AddonSettings = {
  priceRupees: number   // what the parent pays, GST included
  gstPercent: number    // the share of the price that is GST, for WLYL's records
  days: number          // how long one purchase lasts
  questionCap: number   // questions the child can ask in each period
  capPeriod: CapPeriod
  salesOpen: boolean
}

// IST calendar: the same day, week and month the parent and child see.
const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000)

// The key of the period `at` falls in: 2027-01-02 (day), 2026-W53 style Monday weeks (week), 2027-01 (month).
export function periodKey(at: Date, period: CapPeriod): string {
  const d = ist(at)
  const ymd = d.toISOString().slice(0, 10)
  if (period === 'day') return ymd
  if (period === 'month') return ymd.slice(0, 7)
  // The Monday the week starts on, as a date: simple, sortable and never ambiguous across a year end.
  const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000)
  return `w${monday.toISOString().slice(0, 10)}`
}

// When the current period ends, in IST, for "resets on …" messages.
export function periodEnds(at: Date, period: CapPeriod): Date {
  const d = ist(at)
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate()
  let endIst: number
  if (period === 'day') endIst = Date.UTC(y, m, day + 1)
  else if (period === 'month') endIst = Date.UTC(y, m + 1, 1)
  else endIst = Date.UTC(y, m, day + (7 - ((d.getUTCDay() + 6) % 7)))
  return new Date(endIst - 330 * 60_000)
}

export const PERIOD_WORD: Record<CapPeriod, string> = { day: 'a day', week: 'a week', month: 'a month' }

// A new purchase adds its days to whatever is left, so buying early never loses time.
export function extendUntil(current: Date | null, now: Date, days: number): Date {
  const from = current && current.getTime() > now.getTime() ? current : now
  return new Date(from.getTime() + days * 86_400_000)
}

// The AI tier a student really has: the school's, raised to AI Pro while the child's own add-on runs.
export function effectiveTier(schoolTier: AiTier, addonActive: boolean): { tier: AiTier; source: 'school' | 'addon' | 'none' } {
  if (schoolTier === 'ai_pro') return { tier: 'ai_pro', source: 'school' }
  if (addonActive) return { tier: 'ai_pro', source: 'addon' }
  return { tier: schoolTier, source: schoolTier === 'none' ? 'none' : 'school' }
}

// Why a parent can't buy for this child, or null when they can.
export function purchaseProblem(s: AddonSettings, o: { schoolAllows: boolean; schoolTier: AiTier; phoneOk: boolean }): string | null {
  if (!s.salesOpen || !(s.priceRupees > 0)) return 'The AI tutor add-on isn’t on sale right now.'
  if (!o.schoolAllows) return 'Your child’s school hasn’t made the AI tutor add-on available.'
  if (o.schoolTier === 'ai_pro') return 'Your child’s school already gives the AI tutor to every student.'
  if (!o.phoneOk) return 'Add your 10-digit mobile number in Profile first. The payment page needs it.'
  return null
}

// The GST inside a price that includes it, in paise.
export function gstInside(pricePaise: number, gstPercent: number): number {
  return Math.round(pricePaise - pricePaise / (1 + gstPercent / 100))
}

export function settingsProblem(s: AddonSettings): string | null {
  if (s.priceRupees < 0 || s.priceRupees > 100_000) return 'Set a price between ₹0 and ₹1,00,000.'
  if (!Number.isInteger(s.days) || s.days < 1 || s.days > 3660) return 'An add-on lasts between 1 and 3660 days.'
  if (!Number.isInteger(s.questionCap) || s.questionCap < 1 || s.questionCap > 100_000) return 'Allow at least one question.'
  if (!CAP_PERIODS.includes(s.capPeriod)) return 'Choose a day, a week or a month.'
  if (s.gstPercent < 0 || s.gstPercent > 50) return 'GST must be between 0 and 50%.'
  return null
}
