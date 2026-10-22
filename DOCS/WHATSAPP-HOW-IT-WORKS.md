# WhatsApp in WLYL — how it works, end to end (plain language)

**Last updated:** 2026-10-21 · **Branch:** `feature/whatsapp-credits-wallet` (built on `feature/152-parent-whatsapp-otp`) · Technical detail: `wiki/features/whatsapp.md` · Meta setup steps: `DOCS/WHATSAPP-SETUP.md`

---

## 1. The big picture

- WLYL owns **one WhatsApp business number** and **one Cashfree account**. Every school uses both.
- Each school has a **WhatsApp credit balance** (in rupees). Every WhatsApp message WLYL sends for a school takes a few paise from it.
- Schools get credit two ways: **free monthly credit from their plan**, and **online recharge** (WLYL keeps 5% of each recharge).
- Meta (WhatsApp) bills WLYL for delivered messages. WLYL earns the 5% recharge fee, plus the difference between what Meta charges us and what we charge per message (if we keep one).

```
 School recharges ₹100 + ₹18 GST ──► Cashfree ──► WLYL's bank account (₹118)
                                                     │  ₹5  = WLYL fee (5%)
                                                     │  ₹18 = GST (paid to government)
                                                     ▼
                              School's WhatsApp credit + ₹95
                                                     │  each message: ₹0.20 (example price)
                                                     ▼
                     Meta delivers the message ──► parent / teacher / student
                                                     │
                                Meta bills WLYL per delivered message
```

---

## 2. Which messages go out on WhatsApp

### a) Automatic "system" messages (the school never presses a button)

| When | Who gets it | Message |
|---|---|---|
| A student is added (single, bulk import) | Student, and parent | Login details with a temporary password |
| A teacher / staff member is added or reactivated | That person | Login details with a temporary password |
| A student or staff member is removed | That person / parent | Account deactivated notice |
| A login phone or email is changed by the school | That person | "Your login was changed" |
| Teacher or student uses **Forgot password** | That person | Password reset link (also sent by email) |
| Parent uses **Forgot password** | Parent | **6-digit code** (OTP) — enter it, then set a new password (#152) |
| Student, teacher or school admin chooses **Forgot password → WhatsApp code** | That person (a student without a number: a parent) | **6-digit code**, then their normal set-password page |
| The school resets a student's or teacher's login | Student + parents / teacher | The new login details (same as when they were added) |
| The school adds a staff account (principal, vice principal, admin) with a mobile | That person | The invite with a set-password link |

These **always go out, even when the school has no credit** — a school must never be locked out of its own accounts. The balance simply goes negative and the next recharge clears it.

**Parent password reset with a code (#152), step by step:**
1. Parent → *Forgot password?* → enters the 10-digit mobile number the school has on record.
2. A 6-digit code arrives on WhatsApp ("123456 is your verification code", with a copy button).
3. Code is valid 5 minutes, works once, locks after 5 wrong tries; a new code can be asked for after 30 seconds (3 per hour per number, 10 per hour per device).
4. Correct code → set a new password → sign in.
5. The screen looks the same whether or not the number is registered, so nobody can use it to find out who is a parent. "Use email instead" sends a reset link by email.

### b) Messages the school sends (the composer)

School Admin → **WhatsApp** → **Send message** — notices, holidays, exams, PTMs, fee reminders, timings, circulars, events (section 6). These **need credit**.

---

## 3. Where credit comes from

| Source | How | Example |
|---|---|---|
| **Plan credit** | Added automatically on the 1st of every month | Standard ₹200, Premium ₹1,000, Basic: no WhatsApp |
| **Online recharge** | School pays through Cashfree; credit added automatically once payment is confirmed | Recharge ₹100 → ₹95 credit |
| **Manual credit** (Platform Admin) | For payments outside Cashfree, or a correction (reason required) | Add ₹500 with UTR reference |

Every change is written in a history that can never be edited: plan credit, recharge, message sent, refund, correction, plan credit expired, refund on closure.

### Plan credit expires, paid credit never does

| | Plan credit (free, from the plan) | Paid credit (recharges) |
|---|---|---|
| Spent | **First** | After plan credit is used up |
| Unused at month end | **Expires** (history: "Plan credit expired") | **Stays** — never expires |
| Refundable | No | **Only when the school's account is closed** |

Example: on 1 Oct the plan adds ₹149; the school also recharges ₹95 of credit → balance ₹244 (₹149 plan + ₹95 paid). They use ₹100 in October → it comes from plan credit → ₹49 plan + ₹95 paid. On 1 Nov the ₹49 expires and a new ₹149 arrives → ₹149 plan + ₹95 paid.

If the school owes money when the new plan credit arrives, the debt is paid first and only the rest is usable that month.

### Closing a school's account

1. The school asks WLYL to close its account.
2. **Platform Admin → WhatsApp → Schools → open the school → *Close WhatsApp account (refund)*.** Before confirming it shows exactly what will happen:
   - WhatsApp is turned off for the school and unfinished messages stop;
   - unused **plan credit expires**;
   - unused **paid credit goes back to the original payments** through Cashfree (the same UPI / card / bank), **newest payment first**, never more than was paid on that payment. Each refund = credit + its GST share (₹95 credit → ₹112.10). WLYL keeps the 5% fee (a service already given);
   - credit that came in **offline** ("Add credit manually") can't go back through Cashfree — pay it by bank transfer and enter its reference (closure won't run without it);
   - any amount the school **owes** is shown; collect it outside the app.
3. Confirm. Refunds are sent to Cashfree (usually 5–7 working days to reach the payer). Their status (processing / refunded / failed) is shown in the same panel and updated by Cashfree's webhook and the daily job. If Cashfree cannot complete a refund, that credit is put back on the balance — press *Close* again to retry, or refund by bank transfer.
4. Then deactivate or delete the school as usual (Platform Admin → Schools). If you try that first, the confirmation warns you: *"WhatsApp: ₹95 of unused paid credit (refund ₹112.10 incl. GST). Refund it first…"*.

Whatever the order, a **deactivated or deleted school never sends WhatsApp** — messages in progress stop and credit is not used. Everything is recorded in the school's credit history and the platform audit log.

---

## 4. Recharging — the money, exactly

The **5% fee is taken from the recharge amount only — never from the GST.** GST is added on top, collected by WLYL and paid to the government; it is not WLYL's income.

| | ₹100 | ₹500 | ₹1,000 | ₹2,000 | ₹5,000 |
|---|---|---|---|---|---|
| WLYL fee (5% of recharge) | ₹5 | ₹25 | ₹50 | ₹100 | ₹250 |
| **Credit the school gets** | **₹95** | **₹475** | **₹950** | **₹1,900** | **₹4,750** |
| GST 18% on the recharge | ₹18 | ₹90 | ₹180 | ₹360 | ₹900 |
| **School pays** | **₹118** | **₹590** | **₹1,180** | **₹2,360** | **₹5,900** |

**Step by step:**
1. School Admin → **WhatsApp** → **Recharge online** → pick ₹500 / ₹1,000 / ₹2,000 / ₹5,000 or type any amount from ₹100 to ₹1,00,000.
2. The screen shows: recharge, platform fee 5%, **credit added**, GST, **you pay**, and the balance after (including any amount owed being cleared).
   It also asks for a **mobile number for the payment receipt** — Cashfree requires one on every payment (it sends the confirmation there and uses it for fraud checks). It is filled in for them: the number used on the school's last recharge, else the school's profile number; they can change it. `+91 98765-43210` is accepted and cleaned.
3. *Pay* opens Cashfree's page (UPI, card, net banking). The money goes to **WLYL's Cashfree account**.
4. Credit is added **only when Cashfree itself confirms** the payment, for exactly the amount asked. We check in three ways so a payment is never missed and never counted twice:
   - when the school comes back from Cashfree,
   - when Cashfree's webhook arrives (signature-checked),
   - whenever the WhatsApp screen is opened (and once a day by the safety-net job).
5. If the balance was negative, the recharge pays that off first (−₹12.50 + ₹95 credit = ₹82.50).
6. Messages that were **paused for lack of credit restart automatically**.
7. A **tax invoice** is issued automatically (e.g. `WLYL-R-202610-147-512`: ₹100 + ₹18 GST = ₹118, marked paid, stating ₹95 credit and ₹5 fee), emailed to the school's admins, and listed in **Settings → Plan & billing → Bills** and **Platform Admin → Billing**.
8. On return the school sees: *"Payment received. ₹95 has been added"*, or *"Waiting for the bank to confirm — no need to pay again"*, or *"Payment not completed"*.

**Settings (Platform Admin → WhatsApp → Prices & plan credit):** the fee % (default 5) can be changed; each recharge keeps the fee it was charged, so a change never rewrites past recharges.

**Accounting note:** GST is charged on the full recharge amount (the school is buying a ₹100 recharge from WLYL). If the accountant decides GST should apply only to the 5% fee, that is a one-line change.

---

## 5. What a message costs

Meta has three kinds of message; we charge per message by kind (Platform Admin → WhatsApp → *Prices & plan credit*):

| Kind | Used for | Example price to school* |
|---|---|---|
| **Authentication** | Password-reset code (OTP) for parents, students, teachers and school staff | ₹0.20 |
| **Utility** | Login details, password reset links, account changes, and 8 of the 9 composer templates | ₹0.20 |
| **Marketing** | "Event / celebration" invitations | ₹1.20 |

\* Placeholders. Set "Our cost" from Meta's current India rate card. "School pays" can equal "Our cost" (profit only from the 5% recharge fee) or be higher (profit from both).

- **Meta decides the final kind** when it approves a template. If it files one under Marketing, the app picks that up and charges the marketing price — we never lose money on it.
- A message is charged only when WhatsApp **accepts** it; one WhatsApp refuses is never charged; one WhatsApp later reports **undelivered is refunded automatically**.

---

## 6. Sending a message (the composer)

School Admin → **WhatsApp** has three tabs: **Send message**, **Sent messages**, **Credit & usage**.

### Send message
1. **Choose a message** — 9 ready-made templates: General notice · Notice with picture · Circular (PDF) · Holiday · Exam schedule · Parent-teacher meeting · Fee reminder · Timing change · Event.
2. **Fill in the blanks.** School name and each person's own name fill themselves. Pictures (JPG/PNG) and PDFs up to 4 MB can be attached where the template has one.
3. **Choose who gets it** — Parents / Teachers / Students (any mix), whole school or chosen classes (6-A, 7-B…; teachers = teachers of those classes).
4. **Preview** — the exact WhatsApp message, how many people it reaches, who is skipped and why (no WhatsApp number · number shared · replied STOP), the cost, and the credit available.
5. **Send** — allowed only if the available credit covers **every** message. Otherwise the screen says *"You have no WhatsApp credit"* or *"Not enough WhatsApp credit… Recharge or narrow the audience"*, with a **Recharge** button.

### Why there is no approval per message
WhatsApp only allows **pre-approved templates** for messages a business starts. WLYL gets each template approved by Meta **once**; after that every school uses it instantly, forever. Schools only see approved templates and only fill in the blanks. Free-text messages are not possible (WhatsApp rule), except replying within 24 hours after a parent messages us.

### Sent messages
Each message shows progress — sent · delivered · read · failed (refunded) · not sent · waiting — and *See who got it* lists every person's result (phone numbers masked). A message can be **stopped**; messages not yet sent cost nothing.

### When credit runs out half-way
Credit for the whole message is **set aside** when the school presses Send, so two sends can never spend the same rupees. If system messages (password resets) use up the credit meanwhile, the message **pauses** and shows: *"Paused: your WhatsApp credit ran out. N messages will go out automatically after you recharge."* After the recharge it **continues by itself, to the same people and classes that were chosen**.

### Safety rules
- **One message per phone number** — a parent of two children, or a teacher who is also a parent, gets one.
- **STOP / START** — anyone who replies STOP gets no more composer messages; START brings them back; both get a confirmation. Every template ends "Reply STOP to stop these messages".
- **Other replies** — a parent who writes to our number gets one automatic message a day: "This number cannot read replies. Please contact your school directly."
- **Limits** — 5,000 people per message, 10 messages per school per day (protects our shared number).
- **No double sending** — messages go out in small batches; even if two batches run at once or a run crashes, nobody gets the same message twice. Stuck messages are retried after 10 minutes.
- Line breaks typed in a blank are joined into one line (WhatsApp rejects them inside blanks).

---

## 7. Alerts

| Who | When | How |
|---|---|---|
| School admins & principal | Credit drops to ₹50 or less | One email |
| School admins & principal | Credit goes negative | One email ("password and login messages keep going; recharge to send announcements") |
| School admin | Composer blocked for credit | On screen, with Recharge button |
| School admin | A message paused for credit | On screen in Sent messages, with Recharge button |

Alerts reset after a recharge, so they come again next time.

---

## 8. What Platform Admin sees (Platform Admin → WhatsApp)

- **Totals for the month:** billed to schools, our Meta cost, **WLYL earnings** (message margin + recharge fees, before Cashfree's fees), credit held for schools, amount schools owe.
- **Messages per day**; cost vs billed for each kind.
- **Online recharges:** money collected, recharge amounts, **WLYL fee earned**, credit given, GST, every order with its Cashfree payment id; *Check now* on a pending payment.
- **Every school:** balance, status (healthy / running low / credit used up), messages, billed, last recharge — schools needing attention first; search and filter.
- **Open a school:** exactly what the school sees, plus *Add credit* (recharge with payment reference — each reference works once) or *Correction* (reason required).
- **Prices & plan credit:** price per kind, our cost per kind, monthly plan credit per plan, recharge fee %.
- **Message templates:** each template's Meta status (not submitted / waiting / approved / rejected / switched off) and kind; *Submit to Meta*, *Sync from Meta*, or set a status by hand. Meta's approvals and rejections also arrive automatically.

---

## 9. One WhatsApp number and one Cashfree account for hundreds of schools

**Cashfree — one account is right.** Schools are buying WLYL's credits, so all money correctly goes to WLYL. Each payment is tagged with its school; hundreds or thousands of schools make no difference. (Only if schools later collect *their own* fees online would we need Cashfree split payments — a separate setup.)

**WhatsApp — one number is right to start, with care:**

| Topic | What to know |
|---|---|
| Sending speed | About 80 messages a second by default — far more than needed. |
| Daily limit | Meta limits how many *different people* one number can message in 24 hours. It starts low and rises automatically (10K → 100K → unlimited) while volume grows and quality stays good. Ramp up gradually. |
| Shared quality | If one school's messages get blocked or reported a lot, the number's rating drops for **every** school (lower limits, a template paused for all). Our protection: approved templates only, STOP, daily limits. |
| Sender name | Parents see **WeLearnYouLearn**; every message names the school inside the text. |
| Parent replies | Replies come to WLYL's number and nobody reads them yet → **auto-reply planned** ("please contact your school"). |
| Single point of failure | If Meta restricts the number, every school's WhatsApp stops (email resets still work). |

**Growth plan:** one number up to ~100 active schools → add more numbers under WLYL's Meta account and assign schools to them (limits problems to one group, multiplies capacity) → optionally "own WhatsApp number" for large schools via Meta Embedded Signup.

---

## 10. What is done, tested, and not yet done

**Built:** wallet and plan credit; negative balance for system messages; online recharge with 5% fee; webhooks for Meta and Cashfree; composer with 9 templates; pause/resume/stop; STOP/START; both dashboards; alerts; parent OTP reset.

**Tested (everything mocked, nothing real touched):**
- 21 wallet & recharge checks and 23 end-to-end scenarios against a throwaway database, using the real code and real webhook handlers (Meta and Cashfree mocked) — including: no credit blocks sending; credit set aside so two sends can't overspend; credit runs out mid-send → pause → school recharges ₹100 → ₹95 added → message resumes to the same people; fee recorded per recharge; forged/replayed webhooks rejected; failed messages refunded; STOP works; no double sending.
- 19 screen tests (school and platform), 32 OTP logic + 12 OTP screen tests.

**Not yet done:**
- Never run against **real** WhatsApp, **real** Cashfree, or a **real** database (migrations 56–60 not applied anywhere safe yet).
- Auto-reply to parent replies; Platform Admin "pause this school's sending"; GST invoice PDF per recharge; queuing messages when Meta's daily limit is hit; per-school custom templates; multiple WhatsApp numbers.
- GitHub issues / PRs; nothing pushed; production (`wlylV1_main`) needs explicit approval.

---

## 11. Go-live checklist

| # | Item | Who | Where |
|---|---|---|---|
| 1 | Safe database to run migrations 56–60 and the database tests | WLYL | local Postgres or a dev Supabase (not the main database) |
| 2 | Meta Business verification, WhatsApp number, display name **WeLearnYouLearn**, payment method | WLYL | business.facebook.com — `DOCS/WHATSAPP-SETUP.md` |
| 3 | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | WLYL | Vercel env vars |
| 4 | Meta webhook → `https://<domain>/api/whatsapp/webhook`, subscribe to **messages** and **message_template_status_update** | WLYL | Meta app dashboard |
| 5 | **System templates** created in WhatsApp Manager (exact names): `student_credentials`, `parent_credentials`, `staff_credentials`, `staff_reactivated`, `student_removed`, `staff_removed`, `contact_info_changed`, `password_reset`, `staff_invite` (Utility) and `wlyl_parent_otp` (Authentication, copy-code button) | WLYL | WhatsApp Manager — texts in `lib/whatsapp.ts` |
| 5a | **The complete list of every template** (21: WLYL's own, system, OTP, composer) with the exact name, category, body, samples and buttons is in **`DOCS/WHATSAPP-TEMPLATES.md`**. It is generated from the code by `npx tsx scripts/whatsapp-templates-doc.ts`. | WLYL | — |
| 5b | **WLYL's own templates** (Utility, paid by WLYL, never from a school's credit):<br>• `plan_payment_link` — the body is the `PLATFORM_TEMPLATES` text in `lib/whatsapp.ts`, with a **URL button "Pay now"** whose URL is `https://<domain>/{{1}}`.<br>• `plan_payment_received` — a **document header** (the invoice PDF), the same body text, and a **URL button "Sign in"** whose URL is `https://<domain>/{{1}}`.<br>Until these are approved, the pay link and the invoice go by email only. | WLYL | WhatsApp Manager |
| 6 | **Composer templates** — submit the 9 (Platform Admin → WhatsApp → Message templates); picture/PDF ones created in WhatsApp Manager | WLYL | Platform Admin |
| 7 | Real "Our cost" per kind from Meta's India rate card; decide "School pays" | Platform Admin | Prices & plan credit |
| 8 | Cashfree account + KYC; `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY` (sandbox first, then `CASHFREE_ENV=production`) | WLYL | Vercel env vars |
| 9 | Cashfree webhook → `https://<domain>/api/payments/cashfree/webhook` (payment events) | WLYL | Cashfree dashboard |
| 10 | `CRON_SECRET` (daily safety net `/api/cron/whatsapp-campaigns`) | WLYL | Vercel env vars |
| 11 | Commercial hosting plan (Vercel Hobby forbids commercial use) | WLYL | — |
| 12 | Accountant confirms GST treatment of recharges | WLYL | — |
| 13 | Real test: one sandbox payment, one real WhatsApp message to your own phone, one parent OTP | WLYL + Claude | — |

---

## 12. Yes / no — what happens

| Question | Answer |
|---|---|
| Every plan has WhatsApp? | **Yes** (on/off per school in Platform Admin → WhatsApp → Schools) |
| Free plan credit added on the 1st, once a month? | **Yes** |
| Unused plan credit carries to next month? | **No** — it expires at month end (used first) |
| Paid (recharged) credit expires? | **No** — never |
| Paid credit refundable? | **Only on account closure** |
| School can recharge online? | **Yes** (Cashfree) |
| ₹100 recharge → pay ₹118, get ₹95 credit, WLYL keeps ₹5? | **Yes** |
| 5% taken from GST? | **No** |
| Credit added automatically after payment? | **Yes** — "Add credit manually" is only for offline payments / corrections |
| Credit added for a failed / unpaid / wrong-amount payment? | **No** |
| Same payment credited twice? | **No** |
| Tax invoice for every paid recharge, emailed? | **Yes** |
| Password / login / OTP messages sent at ₹0 or below? | **Yes** (balance goes negative) |
| School can send notices at ₹0 or below, or without enough credit? | **No** |
| Any credit added pays the debt first? | **Yes** |
| A message paused for credit continues after recharge, to the same people? | **Yes** |
| Approval needed per message? | **No** — templates approved once |
| Free text messages? | **No** (WhatsApp rule) — templates with blanks |
| Same person gets a notice twice? | **No** (one per number) |
| People who replied STOP get notices? | **No** |
| Message charged if WhatsApp refuses / doesn't deliver it? | **No** / **refunded** |
| Real WhatsApp messages today? | **No** — needs Meta setup |
| Real payments today? | **Test mode yes** (sandbox keys); live after Cashfree KYC |

## 13. Quality checks (what is tested)

| Area | How | Result |
|---|---|---|
| Wallet, recharge, fee, invoice, payer mobile, webhook signature, platform totals | 22 checks on a throwaway database with the real code; Cashfree mocked | All pass |
| End to end: audience, dedupe, opt-out, credit checks, reservation, sending, delivery and refunds, pause → recharge → resume, owing money, cancel, crash recovery, limits, auto-reply, ledger integrity | 27 scenarios with the real code and real webhook handlers; Meta and Cashfree mocked | All pass |
| Screens: school (send, sent, credit, recharge, return) and platform (5 tabs, drawer, switch, settings, templates) | 24 browser tests with mocked APIs and no database | All pass |
| Parent OTP | 32 logic + 12 screen tests | All pass |
| Real Cashfree sandbox payment | Manual, 21 Oct 2026: ₹118 paid by test net banking → ₹95 credited once, payment id stored | Pass |
| Real WhatsApp delivery | Needs Meta setup | Not yet tested |
