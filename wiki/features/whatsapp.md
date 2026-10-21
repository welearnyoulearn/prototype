# Feature: WhatsApp Credits

**Platform Admin feature key:** `whatsapp`
**Portal:** School Admin (own credit) · Platform Admin (all schools)
**Status:** Built (code complete; not yet run against real Meta / Cashfree / database — see DOCS/WHATSAPP-HOW-IT-WORKS.md)
**Last updated:** 2026-10-21

---

## What it does

Every WhatsApp message WLYL sends for a school (login details, password resets, account changes, and later announcements) is paid from that school's prepaid WhatsApp credit. Schools see their balance and what it was spent on; platform admin sees every school, what Meta charged us and what we billed.

## How it works

- **One balance per school**, in rupees, with an append-only ledger (`grant`, `topup`, `debit`, `refund`, `adjustment`).
- **Charged per delivered message by Meta category** (authentication, utility, marketing) at the price set in Platform Admin → WhatsApp → Prices. The debit happens when Meta accepts the message; a later "failed" status from the webhook refunds it once.
- **Plan credit:** each plan adds a monthly amount on the 1st (set per plan in Settings). Applied once per month, lazily, so no cron is needed. **Plan credit is spent first and expires at month end; paid credit never expires** (`whatsapp_wallets.plan_credit`, `plan_month`; ledger `expiry`). A plan credit landing on a debt pays the debt first.
- **Account closure (`lib/whatsappClosure.ts`, `/api/platform/whatsapp/[schoolId]/closure`):** WhatsApp off for the school, unfinished messages stopped, plan credit expires, unused paid credit refunded **to the original payments through Cashfree** (newest first, capped per order, credit + GST share; fee kept), offline credit by bank transfer with a required reference (`whatsapp_refunds`, `whatsapp_recharges.refunded_*`, ledger `payout`). Refund results come from Cashfree's webhook / the daily job; a failed refund restores the credit. A deactivated or deleted school never sends (sending checks school status; deactivate/delete stop running messages and warn about unused credit).
- **Never blocks system messages.** If credit runs out the balance goes negative; password and login messages keep going out. The next recharge pays off the debt first. Announcements/campaigns (when built) will require a positive balance.
- **Alerts:** school admins and the principal get one email when the balance drops to the low-balance level (₹50) and one when it goes negative; the state resets after a recharge.
- **Online recharge (Cashfree, WLYL's merchant account):** the school picks a recharge amount (₹100 – ₹1,00,000; presets ₹500 – ₹5,000) and pays it plus 18% GST at Cashfree checkout (UPI, card, net banking). **WLYL keeps a 5% platform fee on every recharge** (₹100 → ₹95 of credit; Platform Admin → WhatsApp → Prices & plan credit can change the %; each order stores the fee it was charged, so a change never rewrites past orders). Cashfree requires a payer mobile on every order: the dialog asks for it, pre-filled with the number from the school's last recharge, else the school's profile number (stored as `whatsapp_recharges.payer_phone`).
  - Credit is added only after **Cashfree itself** reports the order PAID, for exactly the amount we asked. The browser and the webhook only say *which* order to check; three paths check it — the return page, the signed webhook (`/api/payments/cashfree/webhook`, HMAC-SHA256 of timestamp + raw body), and every wallet load (pending orders under 2 days old). Each order credits once (ledger key `recharge:<order_id>`), and a negative balance is paid off first.
  - Platform Admin → WhatsApp → *Online recharges* shows money collected (credit + GST), every order with its Cashfree payment id, and a *Check now* button for pending orders.
- **Tax invoice per paid recharge:** a bill in the existing series (`WLYL-R-YYYYMM-<school>-<id>`, kind `recharge`): recharge amount + 18% GST, already paid (Cashfree payment recorded), stating the credit and fee; emailed and listed in the school's Bills and Platform Admin → Billing. Issued once (only the settle that flips the order to paid; claim on the recharge row); a failed attempt never blocks the credit and the daily job retries it.
- **Replies to our number:** STOP / START change the opt-out and send a confirmation; anything else gets one "this number can't read replies — contact your school" text per number per day (`whatsapp_autoreplies`).
- **Manual credit ("Add credit manually"):** platform admin can still add a recharge with its payment reference (each reference applies once) or a correction with a reason.
- The old postpaid "WhatsApp messages" overage billing is switched off by the migration (the wallet replaces it).
- **Composer (Send message):** schools pick one of 9 ready-made templates (`lib/whatsappTemplates.ts`), fill the blanks (school name and each person's name fill themselves), optionally attach a picture/PDF (uploaded straight to Meta), choose Parents / Teachers / Students and classes, see the exact text, reach, cost and credit, and send. No approval per message: WLYL gets each template approved by Meta **once**; Platform Admin → WhatsApp → *Message templates* submits / syncs them, and Meta's decisions also arrive by webhook.
  - **Needs credit:** a message is accepted only if *available* credit (balance minus what the school's unfinished messages still need) covers all of it — checked under the wallet lock, so two sends can't spend the same rupees. No or negative credit → composer shows why and offers Recharge.
  - **Reach:** each phone number gets one message (a parent of two children, or a teacher who is also a parent, gets one); people without a valid number and those who replied STOP are skipped and counted.
  - **Sending:** in batches right after Send, while *Sent messages* is open, and from the daily cron safety net. If credit runs out mid-way (e.g. password messages used it) the message **pauses** and says so; after an online or manual recharge it resumes by itself. Schools can stop a message; unsent ones cost nothing. Failed messages are refunded.
  - **Limits:** 5,000 people per message, 10 messages per school per day. Variables are flattened to one line (WhatsApp rejects newlines in them).

## Key files

| File | Purpose |
|------|---------|
| `lib/whatsappWallet.ts` | Balance, ledger, charge/refund, monthly grant, alerts |
| `lib/whatsappDashboard.ts` | Read queries for both dashboards |
| `lib/whatsapp.ts` | Sender; charges the wallet when Meta accepts |
| `app/api/whatsapp/webhook/route.ts` | Delivery status; refunds failed messages |
| `app/school-admin/components/WhatsAppCredits.tsx` | School screen |
| `app/platform-admin/whatsapp/page.tsx` | Platform dashboard, recharge form, prices |
| `lib/cashfree.ts`, `lib/whatsappRecharge.ts` | Cashfree client; start/settle a recharge |
| `app/school-admin/components/WhatsAppRecharge.tsx` | Recharge dialog and Cashfree checkout |
| `lib/whatsappTemplates.ts`, `lib/whatsappCampaigns.ts`, `lib/whatsappTemplateAdmin.ts` | Template library; composer engine (preview, credit check, sending, pause/resume, cancel, STOP); Meta submit/sync |
| `app/school-admin/components/WhatsAppComposer.tsx`, `WhatsAppCampaigns.tsx` | Send message; Sent messages |
| `app/platform-admin/whatsapp/TemplatesPanel.tsx` | Template approval status |
| `components/whatsapp/WaDashboardView.tsx`, `components/whatsapp/charts.tsx` | Shared dashboard and charts |

## API endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/whatsapp/wallet?month=` | School's own dashboard (school admin / principal) |
| GET | `/api/platform/whatsapp?month=` | All schools, totals, Meta cost vs billed |
| GET | `/api/platform/whatsapp/[schoolId]?month=` | One school's dashboard |
| POST | `/api/platform/whatsapp/[schoolId]` | Add a recharge (with payment reference) or a correction |
| PUT | `/api/platform/whatsapp/rates` | Prices per category and monthly plan credit |
| POST | `/api/whatsapp/recharge` | Start an online recharge (returns the Cashfree payment session) |
| GET | `/api/whatsapp/recharge?order_id=` | Check a recharge after returning from Cashfree |
| POST | `/api/payments/cashfree/webhook` | Cashfree payment webhook (signature-verified) |
| POST | `/api/platform/whatsapp/recharge-check` | Support: check a pending order now |
| GET | `/api/whatsapp/templates` | Approved templates with price |
| POST | `/api/whatsapp/campaigns/preview` | Text, reach, skipped, cost, credit, what blocks sending |
| GET/POST | `/api/whatsapp/campaigns` | List / send (needs credit) |
| GET | `/api/whatsapp/campaigns/[id]` | Progress and per-person result |
| POST | `/api/whatsapp/campaigns/[id]/cancel` | Stop a message |
| POST | `/api/whatsapp/media` | Upload picture/PDF to Meta |
| GET/POST | `/api/platform/whatsapp/templates` | Template statuses; submit / sync / set |
| GET/POST | `/api/cron/whatsapp-campaigns` | Daily safety net (CRON_SECRET) |

## Database tables

| Table | Role |
|-------|------|
| `whatsapp_wallets` | Balance and alert state per school |
| `whatsapp_wallet_ledger` | Every credit movement, idempotency-keyed |
| `whatsapp_rates` | Our Meta cost and the school price per category |
| `whatsapp_plan_grants` | Monthly credit per plan tier |
| `whatsapp_messages` | `category` and `charge` columns added |
| `whatsapp_recharges` | One row per Cashfree order: recharge amount, fee %, fee, credit, GST, total, status, payment id |
| `whatsapp_settings` | `recharge_fee_percent` (default 5) |
| `whatsapp_templates` | Library status at Meta, category, Meta name |
| `whatsapp_campaigns`, `whatsapp_campaign_recipients` | Each message a school sends; one row per person |
| `whatsapp_optouts` | Numbers that replied STOP |

<!-- AUTO:evidence:whatsapp:start (generated by scripts/product-docs.mjs — do not edit by hand) -->
**Code evidence** — checked against the repository on every run of `node scripts/product-docs.mjs`.

Screens: `app/school-admin/components/WhatsAppCredits.tsx`, `app/school-admin/components/WhatsAppRecharge.tsx`, `app/school-admin/components/WhatsAppComposer.tsx`, `app/school-admin/components/WhatsAppCampaigns.tsx`, `app/platform-admin/whatsapp/page.tsx`, `app/platform-admin/whatsapp/TemplatesPanel.tsx`

API routes these screens call (all exist):
- `GET/POST` /api/classes
- `DELETE/GET/POST` /api/platform/schools/{}/feature-overrides
- `GET` /api/platform/whatsapp
- `PUT` /api/platform/whatsapp/rates
- `POST` /api/platform/whatsapp/recharge-check
- `GET/POST` /api/platform/whatsapp/templates
- `GET/POST` /api/platform/whatsapp/{}
- `GET/POST` /api/platform/whatsapp/{}/closure
- `GET/POST` /api/whatsapp/campaigns
- `POST` /api/whatsapp/campaigns/preview
- `GET` /api/whatsapp/campaigns/{}
- `POST` /api/whatsapp/campaigns/{}/cancel
- `POST` /api/whatsapp/media
- `GET/POST` /api/whatsapp/recharge
- `GET` /api/whatsapp/templates
- `GET` /api/whatsapp/wallet

✅ Every API route the screens call exists.
<!-- AUTO:evidence:whatsapp:end -->

## Not built yet

- Production Cashfree keys and KYC; GST invoice PDF for each recharge.
- Per-school custom templates (only the shared library for now).
- Rates are placeholders until set from Meta's India rate card.

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-10-21 | Wallet, school and platform dashboards, manual crediting | — |
| 2026-10-21 | Online recharge through Cashfree | — |
| 2026-10-21 | Message composer with template library | — |
| 2026-10-21 | 5% platform fee on every recharge | — |
| 2026-10-21 | Payer mobile asked in the recharge dialog (school profile number no longer required) | — |
| 2026-10-21 | One on/off switch (feature), WhatsApp on every plan, tabbed platform page | — |
| 2026-10-21 | Tax invoice per recharge; auto-reply; UX review fixes | — |
| 2026-10-21 | Plan credit expires monthly (spent first); paid credit never; refund on account closure | — |
