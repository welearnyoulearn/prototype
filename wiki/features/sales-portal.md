# Feature: Sales portal (quotes, approvals, onboarding from a quote, sales kit)

**Portal:** Platform Admin (`/platform-admin/sales`)
**Status:** Built (on dev for testing)
**Last updated:** 2026-12-27

---

## What it does

Gives the WLYL sales team one place to price a school, get a bigger discount approved, share the quote, and add the school when it says yes. It also holds the sales kit: pitch deck, leaflet, posters, videos, playbook and a printable price sheet. It replaces the separate quote tool (wlyl-quotes).

## Who can use it

Only sales roles, plus the people above them (`lib/staff/roles.ts`):

| Role | Can |
|---|---|
| Sales | Make and share their own quotes, open the sales kit, add the school from a won quote (without a plan) |
| Sales manager (new) | All quotes, approve or turn down discounts above the limit, edit the sales kit, manage sales people in Team |
| Senior manager, founder | Everything above, plus Quote settings; can also set the plan from a won quote |

Finance, onboarding, support, content and technical do not see the Sales section. When a school is added from a quote, the agreed price and terms go into the school's notes, so finance can set the plan.

## How it works

1. **New quote**: school and contact details, plan, term (monthly, yearly, 3 years), staff logins, add-ons, one-time charges and a special discount. The price updates as you type and is checked again on the server.
2. **Approval**: a special discount above the approval limit (default 10%) must be approved by a sales manager before the quote can be shared. Nobody can go above the highest discount (default 20%). Changing an approved quote sends it back for approval.
3. **Share**: print or save as PDF, send on WhatsApp, or copy the message. Marking it sent starts the validity period (default 15 days).
4. **Pay online when they say yes** (#657): on a quote that can be shared (or a won one without its plan set yet), **Get pay link and QR** makes a Cashfree UPI link for the quote's *First payment* (GST included), on WLYL's own Cashfree account. The link is added to the WhatsApp message, and the panel can also copy it, send it on WhatsApp or email, or show the QR. It works until the end of the quote's last valid day (at least 7 days, at most 30). Paying it is the school's yes: the quote turns **Won** by itself. The payment waits against the quote until the school is added and its plan set from the quote; then it is applied to the plan bill before that bill is emailed, and anything more than the bill (one-time charges, say, which are billed separately) becomes a credit on the next bill. A monthly plan has no plan bill, so the whole payment is a credit. Each payment is recorded once from Cashfree's own API (webhook, the `/pay/done` return page and the daily billing cron only tell WLYL to look) and written to the platform audit log. Changing the first payment or the contact's mobile, marking the quote lost or deleting it closes the open link; a quote the school has paid can't be deleted. Test mode (Cashfree sandbox) unless `CASHFREE_ENV=production`.
5. **Result**: mark it won or lost (with a reason). A lost quote can be reopened. **School said yes** still marks it won when the school pays another way.
6. **Onboard**: on a won quote, **Add school** opens the 7-step Add School wizard filled in from the quote; the school is linked to the quote and the salesperson becomes its sales owner. **Set plan from this quote** (people who can set plans) applies the quoted plan, term and price. For a yearly plan it makes the plan bill, and **Get pay link and QR for the plan bill** gives the Cashfree UPI link and QR to send the school by WhatsApp or email, or show on screen (#650).

Price order: list price → yearly or 3-year discount → special discount (capped) → GST. One-time charges get no discount and carry their own GST. Three years = the yearly price × 3. Amounts round to the rupee.

## Key files

| File | Purpose |
|------|---------|
| `app/platform-admin/sales/page.tsx` | Quotes list, numbers for the month, filters |
| `app/platform-admin/sales/quotes/new/page.tsx`, `components/QuoteForm.tsx` | Quote builder |
| `app/platform-admin/sales/quotes/[id]/page.tsx` | One quote: share, approve, won or lost, add school, set plan |
| `app/platform-admin/sales/kit/page.tsx` | Sales kit and printable price sheet |
| `app/platform-admin/sales/settings/page.tsx` | Quote settings |
| `lib/sales/calc.ts` | Price calculation (shared by screen and server) |
| `lib/sales/quotes.ts` | Quote details check, status rules, WhatsApp message |
| `lib/sales/quotePay.ts`, `lib/quotePayLinks.ts`, `app/platform-admin/sales/components/QuoteOnlinePay.tsx` | Paying the first payment online with the quote (#657) |
| `lib/sales/settings.ts` | Quote settings and defaults |
| `lib/sales/server.ts`, `lib/sales/schema.ts` | Database access and tables |

## API endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/platform/sales/config` | Plans, settings and permissions for the builder |
| GET, PUT | `/api/platform/sales/settings` | Quote settings (`sales.settings`) |
| GET, POST | `/api/platform/sales/quotes` | List (views, mine, counts) and create |
| GET, PATCH, DELETE | `/api/platform/sales/quotes/{id}` | Read, change, delete |
| POST | `/api/platform/sales/quotes/{id}/status` | submit, approve, reject, sent, won, lost, reopen |
| POST | `/api/platform/sales/quotes/{id}/school` | Link the school added from a won quote |
| POST | `/api/platform/sales/quotes/{id}/plan` | Record that the quoted plan was set (`schools.plan`); applies a payment made with the quote |
| GET, POST | `/api/platform/sales/quotes/{id}/online-pay` | What was paid online with the quote and its live link (GET); make or reuse the pay link and QR (POST, owner or sales manager) (#657) |
| GET, POST | `/api/platform/sales/kit` | Sales kit items |
| PATCH, DELETE | `/api/platform/sales/kit/{id}` | Change or remove a kit item (`sales.kit.edit`) |

Kit files are uploaded to Cloudinary through `/api/upload/sign` with folder `sales-kit` (`sales.kit.edit`).

## Database tables

| Table | Role |
|-------|------|
| `sales_settings` | One row of quote settings (JSON) |
| `sales_quotes` | Quotes: details, input, totals, status, approver, school link |
| `sales_kit_items` | Sales kit links (deck, leaflet, poster, video, playbook, price sheet, other) |
| `sales_quote_pay_links` | Cashfree links made for a quote's first payment (#657) |
| `sales_quote_pay_orders` | Each paid Cashfree order, recorded once; where it went (plan bill payment, credit) (#657) |

Schema 92 (`lib/sales/schema.ts`); schema 107 adds the two quote payment tables (`lib/quotePayLinksSchema.ts`).

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-12-23 | Initial build: quotes, approvals, onboarding from a quote, sales kit, sales manager role | #597 |
| 2026-12-26 | Pay link and QR for the plan bill after Set plan | #650 |
| 2026-12-27 | The school pays the first payment online when it accepts the quote; the quote turns won and the payment goes on the plan bill | #657 |

## Known issues

- [ ] Kit items start empty; the deck, leaflet, posters and playbook are added through the kit page (the repo is public, so they are not committed).
- [ ] Quotes saved in the old wlyl-quotes tool are not moved across yet.

## Notes

- Builds on the staff roles change (#594). The repo is public: never commit sales collateral or prices documents; add them as links or uploads in the kit.
