// Shapes shared by the WhatsApp credit APIs and the screens that read them.
// Server code builds these (lib/whatsappDashboard.ts); client components import the types only.

export type WaCategory = 'authentication' | 'utility' | 'marketing'
export type WaAlertState = 'ok' | 'low' | 'negative'
export type WaLedgerType = 'grant' | 'topup' | 'debit' | 'refund' | 'adjustment' | 'expiry' | 'payout'

export type WaPurposeKey = 'login_details' | 'password_reset' | 'account_changes' | 'announcements' | 'other'

export type WaMessageStatus = { sent: number; delivered: number; read: number; failed: number; blocked: number; queued: number }

export type WaLedgerRow = {
  id: number
  type: WaLedgerType
  amount: number            // ₹, signed
  balanceAfter: number
  category: WaCategory | null
  reference: string | null
  note: string | null
  createdBy: string | null
  createdAt: string
}

export type WaMessageRow = {
  id: number
  purpose: WaPurposeKey
  recipientName: string | null
  recipientPhone: string    // masked: only the last 4 digits are shown
  status: string
  failureReason: string | null
  category: WaCategory | null
  charge: number
  createdAt: string
}

// One school's WhatsApp credits for one IST month. Used by the school screen and, per school, by platform admin.
export type WaDashboard = {
  month: string
  balance: number
  alertState: WaAlertState
  lowBalanceAlert: number
  inPlan: boolean
  planCreditPerMonth: number
  planCreditLeft: number                          // of the balance: this month's plan credit (spent first, expires)
  planCreditExpires: string                       // 'YYYY-MM-DD', last day of the month
  paidCredit: number                              // of the balance: paid credit (never expires; refundable on closure)
  rechargePhone: string | null                   // suggested mobile for Cashfree's receipt (last used, else school profile)
  rechargeFeePercent: number                      // WLYL's fee on every online recharge (₹100 → ₹95 credit at 5%)
  spent: number                                   // ₹ debited this month, net of refunds
  messages: number                                // messages accepted by Meta this month
  byCategory: { category: WaCategory; messages: number; spent: number; price: number }[]
  byPurpose: { purpose: WaPurposeKey; messages: number; spent: number }[]
  status: WaMessageStatus
  daily: { day: string; messages: number; spent: number }[]
  ledger: WaLedgerRow[]
  recent: WaMessageRow[]
}

// GET /api/platform/whatsapp?month=YYYY-MM
export type WaSchoolRow = {
  schoolId: number
  schoolName: string
  schoolCode: string | null
  tier: string | null
  balance: number
  alertState: WaAlertState
  messages: number
  spent: number
  ourCost: number
  byCategory: Record<WaCategory, { messages: number; spent: number }>
  lastRechargeAt: string | null
  deactivated: boolean
}
export type WaPlatformResponse = {
  month: string
  totals: {
    schools: number
    messages: number
    spent: number          // billed to schools
    ourCost: number        // owed to Meta
    margin: number
    credit: number         // paid credit held for schools (never expires; refundable on closure)
    planCredit: number     // free plan credit still unused this month (expires)
    owed: number           // sum of negative balances (schools owe us)
    negativeSchools: number
    lowSchools: number
  }
  byCategory: { category: WaCategory; messages: number; spent: number; ourCost: number }[]
  daily: { day: string; messages: number; spent: number }[]
  rates: Record<WaCategory, { ourCost: number; price: number }>
  // Online recharges (Cashfree) — money collected into WLYL's account this month, and the latest orders.
  recharges: {
    paidCount: number
    credit: number         // credit added to wallets
    gst: number
    collected: number      // recharge amount + GST actually paid
    amount: number         // recharge amounts (before GST)
    fee: number            // WLYL's platform fee kept from those recharges
    feePercent: number     // fee applied to new recharges
    pendingCount: number
    recent: WaRechargeRow[]
  }
  grants: { tier: string; monthlyCredit: number }[]
  schools: WaSchoolRow[]
}

export type WaRechargeRow = {
  orderId: string
  schoolId: number
  schoolName: string
  amount: number           // what the school recharged (before GST)
  fee: number              // WLYL's platform fee
  credit: number
  total: number
  status: 'created' | 'paid' | 'failed' | 'expired'
  paymentId: string | null
  invoiceNumber: string | null
  method: string | null
  failureReason: string | null
  createdBy: string | null
  createdAt: string
  paidAt: string | null
}
