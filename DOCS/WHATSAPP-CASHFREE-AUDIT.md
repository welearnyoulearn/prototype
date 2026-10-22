# WhatsApp and Cashfree — where they are used, and the audit (2026-10-22)

**Scope:** branch `feature/whatsapp-credits-wallet`. It covers every place the code sends WhatsApp or takes money through Cashfree, what was checked, what was fixed, and what is still missing.

---

## 1. WhatsApp — every place it is used

### 1a. Messages to people in a school (charged to the school's WhatsApp credit)

| When | Template | Where in the code |
|---|---|---|
| Student added (one / bulk / onboarding) | `student_credentials`, `parent_credentials` | `app/api/students/route.ts`, `app/api/students/bulk/route.ts`, `lib/studentOnboarding.ts` |
| Student's login reset by the school | `student_credentials`, `parent_credentials` | `app/api/students/[id]/reset-credentials` (**added in this audit**) |
| Student removed | `student_removed` | `app/api/students/[id]/route.ts` |
| Teacher added (bulk = also single) | `staff_credentials` | `app/api/teachers/bulk/route.ts` |
| Teacher's login reset by the school | `staff_credentials` | `app/api/teachers/[id]/reset-credentials` (**added in this audit**) |
| School staff account added or invite resent (principal, vice principal, admin) — if a mobile is given | `staff_invite` | `app/api/school-admin/staff-accounts` (+ `/resend`) (**added**) |
| Teacher reactivated / phone changed / removed | `staff_reactivated`, `contact_info_changed`, `staff_removed` | `app/api/teachers/[id]/route.ts` |
| Forgot password (email link also sent on WhatsApp) | `password_reset` | `app/api/student/auth/forgot-password`, `app/api/teacher/auth/forgot-password` |
| Forgot password by **code** — parents | `wlyl_parent_otp` (authentication) | `app/api/parent/auth/otp/*` |
| Forgot password by **code** — students, teachers, school admin / principal / vice principal | `wlyl_parent_otp` (authentication) | `lib/accountOtp.ts`, `app/api/auth/otp/*`, the three forgot-password pages (**new**) |
| Notices the school sends (composer) | 9 composer templates | `lib/whatsappCampaigns.ts` (drain, pause/resume, stop) |
| Replies: STOP / START / anything else | free text inside the 24-hour window | `handleIncomingText` in `lib/whatsappCampaigns.ts`. A reply from a school's own admin, principal, accountant or correspondent is **emailed to the WLYL team** (`LEGAL_CONTACT_EMAIL`), and they are told so (**added**). |

**Every call was checked:** the parameters sent match each template exactly (17 call sites, all correct, plus the 2 new staff-invite sends).

### 1b. WLYL's own messages to the school (paid by WLYL, never from the school's credit)

| When | Template | Where |
|---|---|---|
| Pay link: onboarding, "send link again", **renewal bill, plan ended, pause tomorrow** | `plan_payment_link` | `sendPayLink` in `lib/planOnboarding.ts`; renewals in `lib/planRenewal.ts` (**added in this audit**) |
| Payment received + invoice PDF | `plan_payment_received` | `onRequestPaid` in `lib/planOnboarding.ts` |
| Welcome + checklist + sign-in | `school_welcome` | `onRequestPaid` |

### 1c. The machinery

- **Sending:**
  - `lib/whatsapp.ts`: system sends (`sendWhatsappMessage`), OTP sends, composer sends, WLYL's own sends, media upload and text replies.
  - All sends go from one WLYL number.
- **Credit:**
  - `lib/whatsappWallet.ts`: the plan gate, the monthly plan credit (and its expiry), charges, refunds and alerts.
- **Recharge and closure:**
  - `lib/whatsappRecharge.ts` and `lib/whatsappClosure.ts`: recharges through Cashfree, invoices, and refunds on account closure.
- **Meta webhook:** `app/api/whatsapp/webhook`. It checks the signature, then handles:
  - delivered / read / failed (a failed message is refunded);
  - inbound replies;
  - template approval status.
- **Screens:**
  - School: WhatsApp → Send / Sent / Credit.
  - Platform Admin: WhatsApp (overview, schools, recharges, settings, templates).
- **Template list:** all 21 templates, generated from the code: `DOCS/WHATSAPP-TEMPLATES.md`.

## 2. Cashfree — every place it is used

| Flow | Order prefix | Create | Confirm (return page / webhook / daily) | Refund |
|---|---|---|---|---|
| Plan bills, and **monthly usage bills (added in this audit)** — pay link | `pl_` | `startBillPayment` (`lib/billPayments.ts`) | `settleBillOrder`, webhook, `/api/cron/billing` | Automatic when already paid (`brf_`) |
| WhatsApp recharge | `wa_` | `startRecharge` (`lib/whatsappRecharge.ts`) | `settleRecharge`, webhook, `/api/cron/whatsapp-campaigns`, opening the Credit screen | On account closure (`wrf_`) |
| School fees | `fe_` (planned) | — | — | Designed in `DOCS/FEE-SETTLEMENT.md`; waiting for Easy Split |

- **API wrapper:** `lib/cashfree.ts`. It covers order, payment and refund calls, the webhook signature check, and sandbox/production.
- **Webhook:** `/api/payments/cashfree/webhook`. It checks the signature, then looks the order or refund up at Cashfree, so it never trusts the payload.
- **Both daily jobs are scheduled** in `vercel.json`: `/api/cron/billing` (06:00 IST) and `/api/cron/whatsapp-campaigns`.

---

## 3. Found and fixed in this audit

| # | Problem | Effect | Fix |
|---|---|---|---|
| 1 | Students, teachers and school staff had no WhatsApp **code** reset (only parents did) | They could only use the email link | New code flow for all three (`lib/accountOtp.ts`): login → code on WhatsApp (a student without a number gets it on a parent's) → their portal's normal reset page |
| 2 | The school resetting a student's or teacher's login sent **email only** | People without email never got the new password | Also on WhatsApp, the same templates as when they were added |
| 3 | Every one-time code was logged as `parent_otp` | Student / teacher / staff codes would show as parent codes in usage | Logged by purpose; counted under "Password reset" |
| 4 | One-time codes were sent even when the school's WhatsApp was **off or the school closed** | Charged a closed school; broke the "closed schools never send" promise | Same rule as all system messages: nothing sent, the person uses email |
| 5 | The parent reset ticket was stored **unhashed** | A database leak would expose 10-minute tickets | Stored hashed like every other reset token (old tickets still work until they expire) |
| 6 | The daily cap on code sends counted parent codes only | The new flow could double the WhatsApp spend | One shared cap |
| 7 | Cashfree checkouts had **no expiry** (default 30 days) | An old checkout could be paid after a bill was cancelled (it would be refunded, but money moves needlessly) | Every order expires after 30 minutes |
| 8 | Monthly **usage bills had no pay link** | Monthly-plan schools couldn't pay online | Pay link + PDF on usage bills too |
| 9 | Renewal bills and reminders were **email only** | Easy to miss | Pay link on WhatsApp when the renewal is billed, on the end day and the day before the pause |
| 10 | The old "plan ending — request a renewal" emails kept going after the renewal was billed | Contradictory messages | They stop once the next term is billed |

## 4. Still missing / recommended next

| # | Gap | Why it matters | Suggestion |
|---|---|---|---|
| G1 | ~~Staff invites email only~~ | — | **Fixed:** an optional WhatsApp mobile on "Add staff account" (saved to their profile); the invite and its resend also go on WhatsApp (`staff_invite`, link redacted in the log) |
| G2 | **Platform admins** have no WhatsApp code reset | — | Keep email only (more secure for the highest-privilege accounts) |
| G3 | ~~Admins got the parents' auto-reply~~ | — | **Fixed:** a school's own staff get "the WLYL team has received your message", and every message they send is emailed to the WLYL team. If the lookup fails, they get the normal reply. |
| G4 | ~~Webhook failures not retried~~ | — | **Fixed:** a processing failure answers 500, so Meta resends the event; every step is safe to repeat |
| G5 | Fee reminders and receipts are not on WhatsApp | The biggest parent use case | Part of the fee-collection phase (`DOCS/FEE-SETTLEMENT.md`) |
| G6 | Classes run only goes up to class 10 (`GRADE_SEQUENCE`) | Schools with classes 11–12 can't pick them at onboarding | App-wide decision; add 11–12 to the grade list when supported |
| G7 | A code request for a school whose WhatsApp is off says "sent if a number is on file" | The person waits for a code that never comes | Acceptable (anti-enumeration); the page also offers the email link |

## 5. Tests run for this audit

| Suite | What | Result |
|---|---|---|
| Plan bills (`bill-test`) | 21 payment scenarios (pay link, lock, renewals, refunds, upgrades, cancel) | Pass |
| Onboarding (`onboarding-test`) | 12 (request → invoice, WhatsApp order, discounts, part payments) | Pass |
| School details (`details-test`) | 9 (GST split, Terms, frozen invoice, checklist, template list) | Pass |
| Account codes (`account-otp-test`) | 6 (teacher/student/staff codes, nothing revealed, limits, binding) | Pass |
| WhatsApp wallet (`wallet-test`) | 26 (credit, recharge, invoices, expiry) | Pass |
| Campaigns + closure (`campaign-test`) | 34 (composer, pause/resume, opt-out, closure refunds) | Pass |
| Screens (Playwright, mocked APIs) | Pay page, lock screen, pay bar, Platform Admin billing, Add School wizard, WhatsApp code tab ×3, parent forgot password, WhatsApp screens | Pass |
| TypeScript, lint | All changed files | Clean (the only lint errors were already on `dev`) |

**Not run:**
- the database-backed e2e specs (they need a real database);
- a real Cashfree sandbox payment or a real WhatsApp send. These need the main database, and your Meta setup for real WhatsApp sends.
