# Online school fees — collection and settlement, end to end

**Status:** design agreed 2026-10-22 (all of §10 as recommended). Not built yet: it waits for Cashfree to enable Easy Split and to answer how the card convenience fee is charged (`DOCS/CASHFREE-MARKETPLACE-REQUEST.md`, questions 5 and 10).
**Scope:** **online** fee payments only. Cash, cheque and UPI-QR fees are paid straight to the school; they never pass through WLYL or Cashfree, so there is nothing to settle (see §8).

---

## 1. The one rule

**WLYL never holds or moves a school's fee money.**

- The parent pays through WLYL's Cashfree account. Every payment is tagged "this money belongs to School X" (Easy Split).
- Cashfree keeps the money and **pays it straight to the school's bank account** on a schedule.
- WLYL's job:
  - create the payment;
  - verify it;
  - issue the receipt;
  - track the settlement until it reaches the school's bank;
  - show everyone the truth.

This is why WLYL needs no RBI payment-aggregator licence, and why a WLYL problem can never block a school's money.

```
 Parent ──pays ₹10,000──► Cashfree (WLYL merchant account, order tagged: vendor = School X, ₹10,000)
                              │  money held by Cashfree (regulated escrow), never by WLYL
                              │  weekly settlement run
                              ▼
                       School X's bank account  ◄── UTR (bank reference) reported back to WLYL
 WLYL: verifies payment → receipt to parent → ledger updated → tracks settlement → reconciles daily
```

---

## 2. Who is who

| Party | Account | What they do |
|---|---|---|
| **WLYL** | One Cashfree merchant account | Platform. Creates orders, verifies, records, tracks, reconciles. Money for schools only passes through Cashfree, never into WLYL's own balance. |
| **School** | A **vendor** under WLYL's account. It has no Cashfree login of its own. | Gives its bank account and KYC once. Receives settlements. Sees everything in WLYL. |
| **Parent** | None | Pays from the parent portal or a WhatsApp/SMS fee link. Gets a receipt. |
| **Cashfree** | — | Holds the money, settles to the school, handles cards, UPI and refunds at the bank level. |

---

## 3. One-time school setup (school admin, with Platform Admin approval)

| Step | What | Safeguard |
|---|---|---|
| 1 | Start "Online fee collection" setup | OTP to the admin's registered mobile **and** email |
| 2 | Legal details: the entity, PAN, GSTIN if any (pre-filled from onboarding) | Must match onboarding; PAN name checked through Cashfree |
| 3 | Bank account: account number, IFSC, account holder name | **₹1 penny drop.** The name at the bank must match the legal name. A mismatch goes to Platform Admin review. |
| 4 | KYC documents (trust deed / society registration, PAN, cancelled cheque) | Uploaded to Cashfree vendor KYC; status shown live |
| 5 | Fee rules: which fee heads can be paid online; **part payment** of a head (decision F2) | — |
| 6 | **₹1 live test:** the admin pays ₹1 by UPI | It must reach the school's bank in the next settlement, and the admin confirms with the UTR |
| 7 | Platform Admin approves | Then the parent portal shows **Pay online** |

**Changing the bank account later:**
- OTP, then a new penny drop;
- an email and WhatsApp to **every** school admin, the correspondent and the accountant;
- a **48-hour hold** before it is used.

This is where fraud would happen, so it is guarded hardest.

---

## 4. A parent pays (step by step)

1. **Parent portal → Fees.** The parent sees the dues **from the school's own fee ledger**: head, period, amount, due date and any late fee. The parent picks one or more dues.
2. **The server works out the amount.** The parent never types an amount. The server re-reads the ledger, so if a due was just paid or changed, the parent sees the new amount.
3. **Payment method and charges, shown before paying:**
   - **UPI and RuPay debit cards:** ₹0 extra. Government rules mean these have no gateway fee.
   - **Credit cards, other debit cards, net banking, wallets:** a convenience fee shown in rupees, for example "+ ₹180 card charge" (decision F1).
   - The school always receives the **full fee**.
4. **Order:** one Cashfree order with the split "School X gets ₹fee". The convenience fee, if any, stays separate.
5. **Parent pays on Cashfree's page.** Card details never touch WLYL.
6. **Verification:** the same as plan bills. Cashfree must say PAID for exactly this amount. It is recorded once, whether through the return page, the webhook or the daily job.
7. **Receipt, instantly:**
   - a row in the school's **existing** `fee_payments` (mode `online`, the school's own receipt number series, the Cashfree payment ID as the reference);
   - the ledger dues are marked paid;
   - the parent sees the receipt in the portal, and gets it by WhatsApp and email (PDF);
   - the school sees it in Collections at once.
8. **Settlement status on the receipt:** **Received → Settlement due on <date> → Settled to bank on <date>, UTR <number>.**

---

## 5. Settlement (Cashfree → school's bank)

**Schedule:**
- Weekly by default, for example every **Monday** for the payments of the previous Monday–Sunday (decision F3).
- Cashfree pays the **sum of that week's payments**, minus any refunds or chargebacks taken back in that week, as one bank transfer with a **UTR**.

**What WLYL records for every settlement** (Cashfree's settlement webhook, plus a daily report pull as the safety net):

| Field | Example |
|---|---|
| Settlement ID, date, UTR | `ST-88231`, 3 Nov 2026, `HDFCN52026110312345` |
| Period | 26 Oct – 1 Nov 2026 |
| Gross | ₹4,85,000 from 52 payments |
| Deductions | − ₹10,000 refund (receipt R-1043) |
| Net to bank | ₹4,75,000 |
| Payments in it | the 52 Cashfree payment IDs → each linked to its receipt |

**Daily reconciliation** (automatic):
1. Every online receipt must belong to a settlement by its expected date + 2 days. If not, it is flagged "settlement late" to Platform Admin and the school.
2. For every settlement, the sum of its receipts minus deductions must equal the net settled. If not, it is flagged "mismatch", with a red alert to Platform Admin.
3. Every Cashfree payment must have a WLYL receipt. A paid order with no receipt is recorded at once and flagged.
4. Every refund must appear as a deduction in a settlement.

Nothing is ever "fixed" silently. Every difference becomes an alert, with the payment IDs involved.

---

## 6. What each person sees

### Parent (parent portal → Fees)
- **Dues:** what is due, the due dates and late fees.
- **Paid:** every payment, **online and offline**, with its receipt (PDF): number, date, mode, heads paid.
- **Refunds:** status from "Refund started" to "Refunded to your account on <date>".
- **Not shown:** nothing about the school's settlements, which are none of the parent's business.

### School (admin, accountant → Fees → Online collections)

| Tab | Shows |
|---|---|
| **Today / Collections** | Every payment by date, class, student and mode (online and offline), with totals by mode. Uses the existing day-close. |
| **Online payments** | Each online receipt: student, amount, mode (UPI / card / …), Cashfree reference and **settlement status** |
| **Settlements** | Each bank transfer: date, UTR, period, gross, deductions, net, and the receipts in it. **Download the statement** (Excel/PDF) to match against the bank passbook by UTR. |
| **Next settlement** | "₹X from N payments, expected on <Monday>" |
| **Refunds** | Refunds started, by whom, why, and their status |
| **Bank & setup** | Verified bank (last 4 digits), KYC status, schedule; change the bank (OTP + 48-hour hold) |

**Reconciliation summary**, always balanced:
**Online collected = Settled + Waiting for settlement + Refunded + Held (disputes).**

### Platform Admin (Fees → all schools)
- **Per school:** collected, settled, pending, refunds, disputes, KYC and bank status.
- **Alerts:** late settlement, mismatch, failed settlement (bank rejected), chargeback, bank change in its 48-hour hold.
- **Read-only:** Platform Admin cannot move money. It can pause a school's online collection (fraud or dispute) and approve or reject setups.

---

## 7. Every scenario

| # | What happens | Handling |
|---|---|---|
| F-1 | Parent pays by UPI | ₹0 charge; receipt in seconds; settled on the next run |
| F-2 | Parent pays by credit card | Convenience fee shown first (F1); school gets the full fee |
| F-3 | Payment fails or is abandoned | No receipt; the dues stay open; "not completed" shown |
| F-4 | Paid, but the browser closed | Webhook or daily job records it; receipt sent |
| F-5 | Two parents (mother and father) pay the same due | First recorded; second **refunded automatically** in full (decision D4) |
| F-6 | Due paid in cash at the office while the parent is paying online | Online payment refunded automatically; parent told why |
| F-7 | School changes the fee while a parent is paying | Amount re-checked when the order is created; a payment for an old amount counts only if it still covers the dues, otherwise it is refunded |
| F-8 | School needs to refund (admission cancelled, excess paid) | Admin or accountant starts it **with an OTP and a reason**. Cashfree refunds the parent and takes it from the next settlement. The receipt shows "Refunded". |
| F-9 | Refund bigger than the next settlement | Cashfree carries the balance to later settlements. The school's screen shows "₹X to be adjusted". |
| F-10 | Chargeback (parent disputes with the bank) | Cashfree holds that amount and asks for proof. The school is alerted and uploads the receipt and enrolment proof through WLYL. If the dispute is lost, it is deducted from the settlement. |
| F-11 | Settlement fails (bank account closed) | Cashfree keeps the money. Red alert to the school and Platform Admin. The school re-verifies a bank (OTP + penny drop), and Cashfree pays again. |
| F-12 | Bank account changed | OTP + penny drop + 48-hour hold + alerts to all senior contacts; the old account is used until the hold ends |
| F-13 | School deactivated or plan locked | Online collection pauses for new payments (decision F4). Money already collected is **still settled** to the school. |
| F-14 | School leaves WLYL | Online collection stops; final settlement; statements stay downloadable |
| F-15 | Cashfree is down | "Online payment unavailable — pay at the school office"; nothing recorded |
| F-16 | Amount mismatch from the gateway | Not recorded; flagged; checked by a person |
| F-17 | Receipt needs cancelling | **An online receipt is never cancelled or deleted.** Money is only ever reversed through a refund. Offline receipts keep today's cancel-with-reason. |
| F-18 | Late fee due on the day of payment | Calculated by the server at order time and shown before paying |

---

## 8. Offline payments (unchanged — not settled by WLYL)

- **Cash, cheque, DD and UPI QR to the school's own account:**
  - staff record it, or the parent reports a UPI payment and staff approve it;
  - the receipt is issued at once, and the parent sees it in the portal like an online one;
  - the ledger is updated.
- **No settlement:** the money is already in the school's hands.
- **Same ledger:** offline and online payments sit in **one** ledger with one receipt series, so dues, reports, day-close and the parent's history always show everything.
- **Cancelling:** an offline receipt can only be cancelled with a reason, the cancellation is audited, and the parent sees it as cancelled.

---

## 9. Money-safety rules (never broken)

1. WLYL never holds school fee money; only Cashfree does, and it settles straight to the school.
2. Amounts are always worked out by the server from the ledger; the browser never sets an amount.
3. A payment counts only when Cashfree confirms it. It is recorded once, by order ID, under a row lock.
4. One ledger and one receipt series for online and offline payments.
5. Online money is reversed only by a refund through Cashfree, never by editing or deleting.
6. Refunds need an OTP and a reason, and are audited.
7. Bank changes need an OTP, a penny drop and a 48-hour hold, and every senior contact is alerted.
8. Reconciliation runs every day; any difference is an alert with the payment IDs, never a silent fix.
9. Statements are downloadable for every settlement, so the school can match its bank passbook by UTR.
10. Platform Admin can see and pause, but never move or redirect money.

---

## 10. Decisions (agreed 2026-10-22)

| # | Question | Decision |
|---|---|---|
| F1 | Card and net-banking charges | The parent pays a convenience fee shown before paying. UPI and RuPay debit stay free. The school always gets the full fee. (Ask Cashfree whether it can charge this directly — otherwise WLYL must invoice the parent for it with GST.) |
| F2 | Can a parent pay part of one fee head? | Only if the school allows it in setup; off by default |
| F3 | Settlement schedule | Weekly, every Monday; the school can choose T+2 (daily) |
| F4 | A locked school (plan unpaid): can parents still pay fees online? | No new online payments while locked (the portal is locked). Already-collected money is always settled. |
| F5 | Who can start a refund | School admin or accountant, with OTP; Platform Admin only sees |
