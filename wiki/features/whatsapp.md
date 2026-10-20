# Feature: WhatsApp Credits

**Platform Admin feature key:** `whatsapp`
**Portal:** School Admin (own credit) · Platform Admin (all schools)
**Status:** Partial — wallet, dashboards, online recharge (Cashfree) built; message composer not yet built
**Last updated:** 2026-10-21

---

## What it does

Every WhatsApp message WLYL sends for a school (login details, password resets, account changes, and later announcements) is paid from that school's prepaid WhatsApp credit. Schools see their balance and what it was spent on; platform admin sees every school, what Meta charged us and what we billed.

## How it works

- **One balance per school**, in rupees, with an append-only ledger (`grant`, `topup`, `debit`, `refund`, `adjustment`).
- **Charged per delivered message by Meta category** (authentication, utility, marketing) at the price set in Platform Admin → WhatsApp → Prices. The debit happens when Meta accepts the message; a later "failed" status from the webhook refunds it once.
- **Plan credit:** each plan adds a monthly amount on the 1st (Standard ₹200, Premium ₹1,000 by default; Basic has no WhatsApp). Applied once per month, lazily, so no cron is needed.
- **Never blocks system messages.** If credit runs out the balance goes negative; password and login messages keep going out. The next recharge pays off the debt first. Announcements/campaigns (when built) will require a positive balance.
- **Alerts:** school admins and the principal get one email when the balance drops to the low-balance level (₹50) and one when it goes negative; the state resets after a recharge.
- **Online recharge (Cashfree, WLYL's merchant account):** the school picks the credit (₹100 – ₹1,00,000; presets ₹500 – ₹5,000) and pays it plus 18% GST at Cashfree checkout (UPI, card, net banking). Cashfree needs the school's 10-digit mobile number (School Settings → School Profile).
  - Credit is added only after **Cashfree itself** reports the order PAID, for exactly the amount we asked. The browser and the webhook only say *which* order to check; three paths check it — the return page, the signed webhook (`/api/payments/cashfree/webhook`, HMAC-SHA256 of timestamp + raw body), and every wallet load (pending orders under 2 days old). Each order credits once (ledger key `recharge:<order_id>`), and a negative balance is paid off first.
  - Platform Admin → WhatsApp → *Online recharges* shows money collected (credit + GST), every order with its Cashfree payment id, and a *Check now* button for pending orders.
- **Manual credit:** platform admin can still add a recharge with its payment reference (each reference applies once) or a correction with a reason.
- The old postpaid "WhatsApp messages" overage billing is switched off by the migration (the wallet replaces it).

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

## Database tables

| Table | Role |
|-------|------|
| `whatsapp_wallets` | Balance and alert state per school |
| `whatsapp_wallet_ledger` | Every credit movement, idempotency-keyed |
| `whatsapp_rates` | Our Meta cost and the school price per category |
| `whatsapp_plan_grants` | Monthly credit per plan tier |
| `whatsapp_messages` | `category` and `charge` columns added |
| `whatsapp_recharges` | One row per Cashfree order: credit, GST, total, status, payment id |

<!-- AUTO:evidence:whatsapp:start (generated by scripts/product-docs.mjs — do not edit by hand) -->
**Code evidence** — checked against the repository on every run of `node scripts/product-docs.mjs`.

Screens: `app/school-admin/components/WhatsAppCredits.tsx`, `app/school-admin/components/WhatsAppRecharge.tsx`, `app/platform-admin/whatsapp/page.tsx`

API routes these screens call (all exist):
- `GET` /api/platform/whatsapp
- `PUT` /api/platform/whatsapp/rates
- `POST` /api/platform/whatsapp/recharge-check
- `GET/POST` /api/platform/whatsapp/{}
- `GET/POST` /api/whatsapp/recharge
- `GET` /api/whatsapp/wallet

✅ Every API route the screens call exists.
<!-- AUTO:evidence:whatsapp:end -->

## Not built yet

- Production Cashfree keys and KYC; GST invoice PDF for each recharge.
- Message composer: custom templates submitted to Meta, audience picker, campaign queue.
- Rates are placeholders until set from Meta's India rate card.

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-10-21 | Wallet, school and platform dashboards, manual crediting | — |
| 2026-10-21 | Online recharge through Cashfree | — |
