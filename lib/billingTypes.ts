// Shapes shared by the usage + billing API routes (#358) and the screens that read them.
// Server code builds these; client components import the types only.

export type Tier = 'basic' | 'standard' | 'premium'
export type AtCap = 'block' | 'allow' | 'notify'

export type Meter = {
  key: string            // 'whatsapp.message'
  name: string           // 'WhatsApp messages'
  unitLabel: string      // 'message', '1,000 tokens'
  unitSize: number       // raw quantity per billed unit (1000 for ai.tokens)
  category: string
  ourCostPerUnit: number | null
  isActive: boolean
  isBillable: boolean
}

// One plan's price for one service, effective from a month. null in a grid cell = not in that plan.
export type TierPrice = { included: number; unitPrice: number; cap: number | null; atCap: AtCap }

// GET /api/platform/pricing
export type PricingRow = Meter & {
  prices: Record<Tier, TierPrice | null>          // in force this month
  pending: Record<Tier, TierPrice | null | undefined> // from next month; undefined = no change scheduled
}
export type PricingResponse = { month: string; nextMonth: string; rows: PricingRow[] }

// PUT /api/platform/pricing body (validated with Zod): one cell, applies from next month.
export type PricingUpdate = { meterKey: string; tier: Tier; inPlan: boolean } & Partial<TierPrice>

// Usage of one charged service by one school in one month.
export type MeterUsage = {
  used: number           // raw quantity (tokens, messages)
  included: number
  cap: number | null
  extra: number          // ₹ so far, exact to the paisa
  paused: boolean        // cap reached and atCap = 'block'
}

// GET /api/platform/usage?month=YYYY-MM
export type UsageSchoolRow = {
  schoolId: number
  schoolName: string
  schoolCode: string
  tier: string
  deactivated: boolean
  charged: Record<string, MeterUsage | null>   // billable meters; null = not in plan
  counted: Record<string, number>              // track-only meters: raw quantity
  extra: number                                // ₹ total extra so far
}
export type UsageResponse = {
  month: string
  inProgress: boolean
  meters: Meter[]
  totals: Record<string, { quantity: number; extra: number }>
  ourCost: number | null       // null when any active meter has no our_cost_per_unit
  billedExtra: number
  platform: Record<string, number>  // usage with no school (platform's own emails)
  schools: UsageSchoolRow[]
}

// GET /api/platform/usage/[schoolId]?month=YYYY-MM
export type SchoolOverride = {
  meterKey: string
  included: number | null; unitPrice: number | null; cap: number | null; atCap: AtCap | null
  note: string; updatedBy: string | null; updatedAt: string
}
export type SchoolUsageDetail = {
  month: string
  schoolId: number
  schoolName: string
  tier: string
  daily: Record<string, { day: string; quantity: number }[]>  // per meter, every day of the month so far
  charged: Record<string, MeterUsage | null>
  overrides: SchoolOverride[]
}

// GET /api/billing/usage (school admin / principal, own school)
export type MyUsageResponse = {
  month: string
  monthLabel: string           // '1 – 31 Oct'
  charged: { meter: Meter; usage: MeterUsage; price: TierPrice; nextPrice?: TierPrice }[]
  counted: { meter: Meter; quantity: number }[]
  extra: number
}

// ── Bills (saas_invoices + saas_invoice_items + saas_payments) ──────────────
export type BillStatus = 'due' | 'overdue' | 'part_paid' | 'paid' | 'no_charge' | 'cancelled'
export type BillLine = {
  id: number
  type: 'usage' | 'plan_fee' | 'adjustment' | 'recharge' | 'discount'
  meterKey: string | null
  description: string      // 'WhatsApp messages: 1,240 used, 1,000 included'
  quantity: number
  unitRate: number
  amount: number           // ₹, negative for a credit adjustment
}
export type BillOnlinePayment = {
  orderId: string; amount: number; status: 'created' | 'paid' | 'failed' | 'expired'; method: string | null
  createdAt: string; paidAt: string | null; note: string | null
  refund: 'pending' | 'success' | 'failed' | null   // set when it was refunded because the bill was already paid
}
export type BillPayment = { id: number; amount: number; method: string; reference: string | null; paidOn: string; recordedBy: string }
export type Bill = {
  id: number
  number: string | null    // null for a ₹0 "no charge" bill
  schoolId: number
  schoolName: string
  kind: 'usage' | 'plan' | 'recharge'   // recharge = a paid WhatsApp credit recharge (tax invoice, already paid)
  title: string            // 'September 2026 usage' / 'Plan · Standard 2026–27'
  billMonth: string | null // 'YYYY-MM' for usage bills
  billDate: string         // 'YYYY-MM-DD'
  dueDate: string
  subtotal: number
  gst: number
  total: number
  paid: number
  status: BillStatus
  lines: BillLine[]
  payments: BillPayment[]
  payUrl: string | null       // secret pay link while something is left to pay (never on a cancelled bill)
  requiresPayment: boolean    // plan bill the school must pay to keep using its plan (DOCS/PAYMENTS-WORKFLOW.md)
  lockFrom: string | null     // unpaid by this day → school locked (requiresPayment only)
  pendingChange: string | null // 'Premium' — a plan change switched on only when this bill is paid
  pendingChangeApplied: boolean
  cancelledReason: string | null
  billTo: { name: string; address: string; stateCode: string | null; gstin: string | null }
  gstLines: { label: string; amount: number }[]   // CGST+SGST (same state as WLYL), IGST, or one GST line if the state is unknown
  isRequest: boolean          // a payment request (PR-…): the tax invoice is issued only once it is paid
  invoiceUrl: string | null   // the PDF (tax invoice once issued, else the payment request)
  onlinePayments: BillOnlinePayment[]  // Cashfree attempts on the pay link (Platform Admin view)
}
// GET /api/platform/billing?month=YYYY-MM  (bills dated in that month, plus every unpaid older bill)
export type BillsResponse = {
  month: string
  lastRun: { at: string; month: string; created: number; failed: { schoolId: number; schoolName: string; error: string }[] } | null
  nextRun: string          // ISO datetime of the next automatic run
  gstDetailsPending: boolean
  bills: Bill[]
  alerts: BillingAlerts
}
// Things Platform Admin must act on (Bills tab, top).
export type BillingAlerts = {
  lockedForPayment: { schoolId: number; schoolName: string; billId: number; number: string; left: number; since: string }[]
  renewalsDue: { schoolId: number; schoolName: string; billId: number; number: string; left: number; lockFrom: string }[]
  refundProblems: { schoolId: number; schoolName: string; billId: number; orderId: string; amount: number; problem: string }[]
}
// POST /api/platform/billing/[billId] body
export type BillAction =
  | { action: 'record_payment'; amount: number; paidOn: string; method: 'bank_transfer' | 'upi' | 'cheque' | 'cash'; reference?: string }
  | { action: 'add_adjustment'; amount: number; description: string }   // goes on the school's next usage bill
  | { action: 'resend' }
  | { action: 'cancel'; reason: string }
  | { action: 'send_link' }               // pay link again on WhatsApp + email   // unpaid bill only; it is never payable again and never locks

// ── Plans (plan_pricing) and a school's plan terms ──────────────────────────
export type PlanRow = {
  tier: Tier
  name: string
  description: string
  monthly: number | null
  yearly: number | null
  staffLimit: number | null
  schools: number          // schools currently on this plan
  shownOnWebsite: boolean
  retired: boolean
}
export type PlanTerm = {
  id: number; tier: string; startDate: string; endDate: string
  billingPeriod: 'monthly' | 'yearly'; listPrice: number; agreedPrice: number; discountReason: string | null
}
