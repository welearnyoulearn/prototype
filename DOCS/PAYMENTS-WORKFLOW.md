# WLYL Payments — product workflow

**Status:**
- The design was approved on 2026-10-21.
- Flow A (Phase 1) is built and tested on branch `feature/whatsapp-credits-wallet`, but not pushed. Section 7 maps it to the code.
- Flows B and C are as described below.
**Scope:** every rupee that moves through WLYL. There are three money flows:

| # | Flow | Who pays | Who receives | Gateway | State |
|---|------|----------|--------------|---------|-------|
| A | Plan subscription | School | WLYL | Cashfree (WLYL account) + offline | Phase 1 (code drafted, not committed) |
| B | WhatsApp credit recharge | School | WLYL | Cashfree (WLYL account) | Built and tested |
| C | School fees | Parent | School | Cashfree Easy Split (school = vendor) + offline | Waiting on Cashfree's reply |

---

## 1. Rules every flow follows

These rules are not negotiable, for any flow, at any time.

1. **Only the gateway says "paid".** A payment counts only after WLYL's server asks Cashfree and Cashfree says `PAID` for exactly the expected amount in INR. The browser, the return URL and the webhook body are never trusted by themselves.
2. **Three ways to learn about a payment, all safe to repeat:**
   - the payer returns to the page;
   - the Cashfree webhook arrives, with its signature checked;
   - the daily job re-checks every pending order from the last 3 days.

   Whichever arrives first records the payment. The others do nothing.
3. **Recorded exactly once.** Every payment has a unique key (the order id). A second attempt to record it is a no-op. Database row locks stop two requests racing.
4. **Overpayment is refunded automatically.** If money arrives for something already paid (paid twice, or paid by cheque meanwhile), it goes back in full to the original payment method. That refund is logged and visible to Platform Admin. If the automatic refund fails, the order is flagged "REFUND MANUALLY" on the dashboard.
5. **No surprises before paying.** The payer sees the exact amount, what it is for, any fee and the GST before the gateway opens. The amount is fixed by WLYL's server; the payer can never type it.
6. **Proof right away.** Each payment produces:
   - a receipt or invoice on screen;
   - an email to the school admins;
   - for fees, the receipt in the parent portal.
7. **WLYL never holds a parent's money.** Fees settle from Cashfree directly to the school's bank (Easy Split). WLYL only ever receives money owed to WLYL. This keeps us outside RBI payment-aggregator licensing.
8. **People can always step in, with an audit trail.** Platform Admin can record an offline payment, waive, extend or refund. Every such action records who did it, when and why. No payment is ever deleted; it can only be reversed or voided with a reason.
9. **Locking is clear and gentle.**
   - A locked school sees why it is locked, how much to pay, and a Pay button.
   - Its data is never deleted, and exports keep working.
   - Payment unlocks it within seconds.
10. **Secrets stay out of code and chat.** Gateway keys live in Vercel and `.env.local`. Bank details are verified by penny drop and never shown in full.

---

## 1A. Every checkout on the platform, side by side

All checkouts use one engine:
- **one** Cashfree account (WLYL's);
- **one** way to create an order;
- **one** verification rule (rule 1: only Cashfree's PAID for the exact amount counts);
- **three** ways to learn the result: the return page, the signed webhook and the daily job;
- **one-time recording** by order ID;
- **automatic full refund** when money arrives that can't be used.

The checkouts differ only in what is being paid for and what happens after.

| | **Plan bill** (school → WLYL) | **WhatsApp recharge** (school → WLYL) | **School fee** (parent → school) |
|---|---|---|---|
| Status | Built (Phase 1 + onboarding) | Built | Designed (`DOCS/FEE-SETTLEMENT.md`), waiting for Cashfree Easy Split |
| Where it starts | Pay link `/pay/<token>` (WhatsApp / email / lock screen / Bills → Pay now). No login needed. | School admin → WhatsApp → Recharge | Parent portal → Fees, or a fee-reminder link |
| Who sets the amount | Server: what is left on the bill | Server: the chosen credit, + 18% GST | Server: the selected dues from the ledger (+ late fee, + card charge if not UPI) |
| Before paying | Bill, GST split, billing details to confirm, **Terms tick**, mobile | Fee split (5%), credit, GST, mobile, refund policy | Dues, charges by payment method, mobile |
| Order ID prefix | `pl_<bill>_…` | `wa_<school>_…` | `fe_<school>_…` (planned) |
| Money goes to | WLYL | WLYL | **The school's bank** (Cashfree split; WLYL never holds it) |
| Once verified | Payment recorded on the bill. A payment request becomes a **tax invoice** (PDF). The school unlocks or the upgrade switches on. Invoice → welcome → login (new school). | Credit added (any debt cleared first). **Tax invoice** (PDF). Paused messages resume. | **Receipt** in the school's fee ledger (school's own series). Dues marked paid. The parent gets the receipt on WhatsApp/email. Settlement tracking starts. |
| Paid twice / no longer due | Second payment refunded in full automatically | Each payment is its own credit (no duplicate) | Second payment refunded in full automatically |
| Abandoned / failed | "Not completed", the link still works | "Not completed", no credit | "Not completed", the dues stay open |
| Webhook lost | Return page or daily job records it | Return page or daily job credits it | Return page or daily job records it |
| Refund later | Refund policy: none for a started term; duplicates automatic | Only on account closure, to the original payments | School starts it (OTP + reason); taken from the next settlement |
| Proof | Tax invoice (WLYL-P-…) | Tax invoice (WLYL-R-…) | Fee receipt (school's) + settlement statement with UTR |
| Who sees it | School: Bills. Platform Admin: Billing (alerts, attempts, refunds). | School: WhatsApp → Credit. Platform Admin: WhatsApp → Recharges. | Parent: receipts. School: collections, settlements, refunds. Platform Admin: all schools, alerts. |
| Daily safety net | `/api/cron/billing` re-checks open orders and refunds | `/api/cron/whatsapp-campaigns` re-checks open recharges and issues missing invoices; opening the Credit screen also re-checks | Reconciliation: receipts ↔ settlements ↔ bank UTR |

**Checks every checkout passes, in this order:**
1. The link or session is valid, and the thing being paid is still payable (not cancelled, not already paid).
2. The server works out the amount; nothing from the browser is trusted.
3. The rate limit is not exceeded (10 attempts an hour per bill).
4. Consent is given where needed (Terms on plan bills).
5. The order is created at Cashfree with our order ID and a return URL.
6. The parent or school pays on **Cashfree's own page** (WLYL never sees card or bank details).
7. Return page, webhook (signature checked) or daily job: ask Cashfree for the order → PAID and exact amount → flip the order row created→paid once → record → after-payment actions.
8. Money that can't be applied is refunded in full to the source, and tracked until the refund succeeds. A failure becomes a "refund manually" alert.

## 2. Flow A — Plan subscription

### 2.1 Happy path

```
Platform Admin onboards school → picks plan & term → bill created (GST invoice) + secret pay link
        → email to school admins: "Pay ₹X to activate"
School admin opens link (no login needed — can forward to accountant)
        → sees bill → enters mobile → Cashfree checkout (UPI / card / net banking)
        → Cashfree PAID → WLYL records payment → school unlocked → "payment received" email
```

### 2.2 Recommended rules (best fit for WLYL)

| Situation | Recommendation | Why |
|---|---|---|
| **New school** | Pay first. The school admin can sign in, but sees only the "Activate your plan" screen. Teachers, students and parents are blocked until it is paid. | Matches your rule. Nothing is used before money arrives. |
| **Renewal (existing customer)** | The bill and link go out **15 days before** the term ends, with reminders at 7, 3 and 1 days. If it is still unpaid on the last day, lock. Optionally, a short banner-only grace (decision D1). | Never surprise a paying school. Locking 500 students on day 1 because an accountant was on leave hurts the relationship more than 7 days of revenue. |
| **Mid-term upgrade** | A pro-rata bill. The school keeps its current plan; the new plan switches on **when the upgrade bill is paid**. Never lock for an upgrade (decision D2). | No risk of locking a customer who is giving you more money. |
| **School pays by bank transfer / cheque** | Platform Admin records the payment, and the school unlocks immediately. | Many schools (trusts) can only pay by NEFT or cheque. |
| **Free / ₹0 plan** | No bill and no lock. | — |
| **Old bills (before this release)** | Unchanged. They never lock. | No school is locked on deploy day. |

### 2.3 Every scenario

| # | What happens | What WLYL does | What the school sees |
|---|---|---|---|
| A1 | Pays online, success | Records the payment and unlocks | "Payment received", the bill marked Paid, an email |
| A2 | Payment fails or is abandoned | Nothing is recorded; the order expires | "Payment not completed — try again"; the link still works |
| A3 | Paid, but the browser closed before returning | The webhook or the daily job records it | Unlocked anyway, and the email arrives |
| A4 | Paid in two tabs (twice) | The first is recorded; the second is **refunded automatically** | One payment and one refund, both visible |
| A5 | Paid online after Platform Admin recorded a cheque | Online payment refunded automatically | Same as A4 |
| A6 | Paid part offline, rest online | The link charges only the amount left | "₹X left to pay" |
| A7 | Bill cancelled or corrected after the link was sent | The link always shows the current amount; a cancelled bill's link stops working | Current amount, or "link no longer valid" |
| A8 | Link forwarded to an accountant | Works without login; shows only that bill and the school name | — |
| A9 | Link leaked | It can only be used to pay; it exposes no student data | — |
| A10 | Cashfree is down or not configured | Clear message, plus WLYL bank details for NEFT | "Online payment unavailable — pay by bank transfer" |
| A11 | Amount mismatch from the gateway (should never happen) | Not recorded; flagged for Platform Admin | "Contact support" |
| A12 | Automatic refund fails | Flagged "REFUND MANUALLY" on the Platform Admin dashboard | Support contacts the school |
| A13 | School closes mid-term | Follows the refund policy (decision D3) | — |

### 2.4 Platform Admin view

- **Bills:** each bill shows its status (Unpaid / Part paid / Paid / Refunded), the pay link (copy or resend), online attempts and refunds.
- **Dashboard flags:** schools locked for payment, renewals due in 15 days, failed refunds.

### 2.5 Onboarding a school, step by step (decisions O1–O4 agreed 2026-10-22 — built, see §7)

Today, "Add school" sets the plan with no bill. That is a gap: the school gets the plan free. This section replaces it.

**Platform Admin → Add school** is one wizard with a live summary on the right:

| Step | What Platform Admin does | Safeguard |
|---|---|---|
| 1. School | Name, type, city, address | Existing duplicate check |
| 2. Admin contact | Admin name, email, **WhatsApp mobile** | Valid Indian mobile; the pay link goes here, so it is shown again on step 5 |
| 3. Plan | Plan and billing period (yearly / monthly), start date (today by default). The list price is shown. | A paid plan can't be set without this step (the plan dropdown in the schools list sends you here) |
| 4. Price | **Discount**: none, % off or ₹ off. A reason is required. It applies to the first term only (default) or to renewals too. | Live: list price − discount = price, + 18% GST = **total to pay in full** |
| 5. Review & send | Shows the WhatsApp and email messages exactly as the school will receive them | **Send payment link** creates the school, its plan term and the payment request, all in one step |
| 6. Live status | The screen stays open: Sent ✓ → Delivered ✓ → Read ✓ (WhatsApp) → Payment started → **Paid, verified with Cashfree** → Plan active → Invoice sent | Updates every 5 seconds. Buttons: Resend link, Copy link, Record offline payment, Cancel |

**Discount (real-world handling):**
- The discount is a line on the bill: list price, discount (with reason), net. GST is charged on the net. This is allowed when the discount is on the invoice.
- "First term only" means the renewal is billed at the list price of that time. The school is told this in the bill and in the renewal notice.
- "Renewals too" means the renewal keeps the same price. This is how automatic renewal works today.
- Every discount records who gave it and why, in the audit log.
- 100% off = a complimentary plan: no payment, the plan is active at once, and the invoice says ₹0.

**Partial payment (O2: full payment only):**
- The pay link always asks for the full total, and the plan becomes active only when it is paid in full.
- **Paying in parts offline:** if a school must split the payment (for example two cheques), Platform Admin records each part. The plan becomes active when the bill is fully paid, and the pay link then charges only what is left.
- **No instalments online:** there are no online instalments and no open "pay any amount" links.

**The "5-minute" wait — what actually happens:**
- **Link expiry:** the pay link does **not** expire after 5 minutes. A school often needs its accountant or trustee to pay, sometimes hours later. The link works until the payment request is paid or cancelled.
- **The checkout window:** the Cashfree checkout opened from the link is valid for 15 minutes. If it times out, the school taps the link again and nothing is lost.
- **Verification speed:** it happens **within seconds** of payment. The webhook and the return page are both checked with Cashfree.
- **Platform Admin's screen:** it shows "Waiting for payment…" with a running clock and turns green the moment payment is verified. If 5 minutes pass, it just keeps waiting; Platform Admin can close it, and the school's row stays "Awaiting payment" with the live status.

**After payment (automatic, within seconds):**
1. Cashfree confirms PAID for the exact amount, and the payment is recorded once.
2. The plan is switched on and the term starts.
3. The **tax invoice** (WLYL-P-…) is issued **now, as a PDF** (O1). Before payment the school only had a **payment request**, which has no GST invoice number. A school that never pays, or is cancelled, never gets a tax invoice, so no credit note is ever needed. The CA should confirm.
4. A WhatsApp message goes to the admin: "Payment received, your plan is active", with the **invoice PDF attached** and the login link. An email with the same invoice is sent too.
5. The admin's **login details** are sent with this message, not before (O4). Nobody can sign in to a locked account.

**WhatsApp messages (WLYL's own messages to the school, paid by WLYL, not from the school's credit):**
- `plan_payment_link` (utility): school name, plan, amount, due date, and a **Pay now** button with the link.
- `plan_payment_received` (utility): the invoice PDF in the header, amount, plan, valid until, and a **Log in** button.
- Meta must approve both before go-live. Until then the same messages go by email.

---

## 3. Flow B — WhatsApp recharge (built)

- **Fee and credit:** recharge ₹100 → pay ₹118 (GST on the full ₹100) → ₹95 credit (5% WLYL fee).
- **Order of use:** a debt is cleared first, and plan credit is used before paid credit.
- **Proof:** a GST invoice is issued once and emailed.
- **Payment checks:** follows the same rules 1–4 as above (verify, three paths, once only, refund).
- **Expiry and refunds:**
  - Plan credit expires monthly; paid credit never expires.
  - Paid credit is refunded only on account closure, back to the source payment.
- **Campaigns:** campaigns paused for lack of credit resume after a recharge.

---

## 4. Flow C — School fees (parent → school)

### 4.1 Model: Cashfree Easy Split

- Each school is a **vendor** under WLYL's Cashfree account.
- The parent pays through WLYL, and Cashfree settles straight to the school's verified bank account on the school's schedule (weekly by default).
- WLYL never touches the money.

### 4.2 School setup wizard (one time, school admin)

| Step | What | Safeguard |
|---|---|---|
| 1 | Start setup | Requires an OTP to the school admin's registered mobile **and** email |
| 2 | School legal details (trust / society / company, PAN, GSTIN if any) | Validated format; PAN name match via Cashfree |
| 3 | Bank account | **₹1 penny drop**: the name at the bank must match the legal name. A mismatch needs Platform Admin review. |
| 4 | KYC documents | Uploaded to Cashfree vendor KYC; status shown live |
| 5 | Fee payment rules | Which fee heads can be paid online, part payment on or off, card fee passed to the parent (UPI free) |
| 6 | **₹1 live test** | The admin pays ₹1 by UPI. It must reach the school's bank in the next settlement; the admin confirms it arrived. |
| 7 | Go live | Platform Admin approves, and the parent portal shows "Pay online" |

**Changing the bank account later:**
- requires an OTP and a new penny drop;
- triggers an email to **all** school admins;
- applies only after a **48-hour hold**.

This is the main fraud risk (a staff member diverting fees to their own account), so it gets the strongest guard.

### 4.3 Parent payment

```
Parent portal → Fees → selects dues → sees amount + card fee (if card) → pays
   → Cashfree PAID → receipt in the school's fee ledger (same ledger as cash) → parent sees receipt
   → WhatsApp/email receipt (optional) → money settles to school weekly
```

### 4.4 Every scenario

| # | What happens | Handling |
|---|---|---|
| C1 | Pays by UPI | ₹0 fee to the parent (subject to Cashfree confirming 0% on UPI) |
| C2 | Pays by card or net banking | The gateway fee is shown and added **before** paying; the school receives the full fee |
| C3 | Two parents pay the same due at the same time | The first is recorded; the second is refunded automatically, or kept as advance (decision D4) |
| C4 | The fee changes after the parent opened the page | The amount is re-checked on the server when the payment starts |
| C5 | Paid, browser closed | The webhook or the daily job records it; the receipt still appears |
| C6 | School wants to refund (admission cancelled) | The school admin starts it, with an OTP. Cashfree recovers it from the school's next settlement. The parent sees "Refunded". |
| C7 | Chargeback by parent's bank | Cashfree debits the school's settlement; both the school and Platform Admin are alerted |
| C8 | Settlement fails (bank account closed) | Cashfree holds the money; the school is alerted and must re-verify its bank |
| C9 | School deactivated on WLYL | Online payment is switched off; pending settlements still reach the school |
| C10 | Reconciliation | Daily report per school: payments, refunds, fees, settlements, with each receipt mapped to a settlement UTR |

### 4.5 Offline fees (cash / cheque / UPI QR) — any school, any plan

- Staff record the payment, and the receipt is generated instantly with the school's own receipt number.
- The parent sees the receipt in the parent portal.
- A receipt can't be edited or deleted, only **voided with a reason**, and the void is shown to the parent.
- The UPI QR flow is unchanged: the parent reports the payment, the school approves it, and a receipt is issued.

---

## 5. Build order

| Phase | What | Depends on |
|---|---|---|
| 1 | Plan pay link, pay-first for new schools, renewal reminders, offline record, Platform Admin view | Your decisions D1–D3 |
| 2 | Offline fee receipts audit: every path creates a receipt the parent can see; void instead of delete | — |
| 3 | Easy Split: setup wizard, parent online payment, refunds, reconciliation | Cashfree enabling Easy Split |
| 4 | WhatsApp fee reminders with a pay link; reports | Phases 2–3 |

Each phase ships with:
- an automated test for every scenario row above;
- a sandbox payment run end to end;
- an updated how-it-works guide.

## 6. Decisions (agreed 2026-10-21)

| # | Question | Decision |
|---|---|---|
| D1 | Renewal not paid by the end date | Bill and link 15 days before the end, with reminders at 7, 3 and 1 days. After the end date there are 7 days of warning banner, then the school is locked. New schools pay first, with no grace. |
| D2 | Mid-term upgrade | The current plan keeps working; the new plan switches on when the upgrade bill is paid. An upgrade never locks the school. |
| D3 | Plan refund on school closure | No refund for the current term. WhatsApp paid credit is refunded to the source payment, as today. |
| D4 | Duplicate fee payment | Refunded to the parent automatically |
| D5 | WLYL commission on fees | None at launch |

---

## 7. Flow A as built (Phase 1)

| Rule / scenario | Where |
|---|---|
| When a bill locks: new school today, renewal at end + 7, first bill of a running school at due + 7 | `payFirstWindow()` in `lib/bills.ts` |
| Lock enforced (always on, only for bills that have a lock day) | `paymentDueSchoolIds()` / `lockedSchoolIds()` in `lib/planAccess.ts` → `proxy.ts` |
| Pay link, public pay page, starting a payment (10 tries per hour per bill), settling once, automatic refund | `lib/payLink.ts`, `lib/billPayments.ts`, `app/api/pay/[token]`, `app/pay/[token]` |
| Webhook (orders `pl_…`, refunds `brf_…`), daily re-check of payments and refunds | `app/api/payments/cashfree/webhook`, `settlePendingBillOrders()` in `app/api/cron/billing` |
| Renewal bill 15 days before the end (same deal, or the downgrade already saved); reminders at 7, 3 and 1 days before, on the end day, the day before the pause, and on the pause | `lib/planRenewal.ts`, run by the daily `/api/cron/billing` |
| Upgrade switches on only when paid in full (any payment method), exactly once | `on_paid` on the bill; `applyPaidPlanChange()` in `lib/bills.ts`; subscription route |
| One open plan bill at a time: a plan can't be changed while a bill is waiting | `app/api/schools/[id]/subscription` (409 `PLAN_BILL_OPEN`) |
| Cancel an unpaid bill (not while someone is paying). A cancelled renewal removes the next term and turns off automatic renewal | `cancelBill()`; Platform Admin → Billing → bill → Cancel |
| Screens | lock screen and pay bar: `components/PlanNotice.tsx`; Pay now: `SchoolSettings.tsx` (Bills); alerts, pay link, attempts, cancel: `app/platform-admin/billing/page.tsx` |
| Onboarding wizard: plan, discount, review & send, live status | `app/platform-admin/components/AddSchoolWizard.tsx`; `POST /api/schools` (with `plan`); `GET /api/platform/schools/[id]/onboarding` |
| Payment request → tax invoice once paid; the term starts on the payment day; WhatsApp and email with the invoice PDF and the set-password link (valid 3 days) | `lib/planOnboarding.ts` (`startNewSchoolPlan`, `sendPayLink`, `onRequestPaid`), `issueTaxInvoice()` in `lib/bills.ts` |
| Invoice PDF (public with the bill's secret, so WhatsApp can attach it) | `lib/invoicePdf.ts`, `GET /api/pay/[token]/invoice` |
| WLYL's own WhatsApp messages (`platform.*`, ₹0 to the school, not counted in its usage) | `sendPlatformTemplate()` in `lib/whatsapp.ts` |
| Discount for the first term only → renewal at the list price of that time | `renew_at_list` on the term; `lib/planRenewal.ts` |
| Schema | `SCHEMA_VERSION` 68: `is_request`, `invoice_issued_at`, `link_sent_at`, `link_wa_message_id` and `receipt_wa_message_id` on the bill; `welcome_pending` on the school; `renew_at_list` on the term. Before that, v67: `saas_invoices` gets `pay_token`, `requires_payment`, `lock_from`, `service_from`, `on_paid`, `cancelled_at`, `pay_reminders`; `schools` gets `plan_auto_renew`; new table `bill_payment_orders` |

**Environment:**
- Cashfree uses the same keys as WhatsApp recharge: `CASHFREE_APP_ID` and `CASHFREE_SECRET_KEY`.
- Bank details for NEFT go in `BILLING_BANK_ACCOUNT`, `BILLING_BANK_IFSC` and `BILLING_BANK_NAME`. They are shown on the pay page.
- Without them, the page says to write to the support email.
- `PLAN_AUTO_RENEWAL=false` stops the daily job from creating renewal bills (it is on by default). Bills already made keep their reminders and lock days. Use it until existing schools have been told about automatic renewal.

**Tests:**
- 21 scenario checks against the real code and a real Postgres engine (PGlite), with Cashfree mocked, plus 12 onboarding checks with Cashfree and Meta mocked.
- `e2e/plan-pay-ui.spec.ts` and `e2e/add-school-wizard-ui.spec.ts` cover the screens.

**Not covered yet:**
- **Monthly-billed plans** are not pay-first. They are still billed monthly in arrears.
- **Plans renewed by hand** keep the old way of storing dates: the end date moves as soon as the plan is saved. The lock follows the bill, not the end date.
- **Cancelling a bill** means the tax invoice needs a GST credit note. Ask the CA.
