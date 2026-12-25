# Feature: Sales portal (quotes, approvals, onboarding from a quote, sales kit)

**Portal:** Platform Admin (`/platform-admin/sales`)
**Status:** Built (on dev for testing)
**Last updated:** 2026-12-23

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
4. **Result**: mark it won or lost (with a reason). A lost quote can be reopened.
5. **Onboard**: on a won quote, **Add school** opens the 7-step Add School wizard filled in from the quote; the school is linked to the quote and the salesperson becomes its sales owner. **Set plan from this quote** (people who can set plans) applies the quoted plan, term and price. For a yearly plan it makes the plan bill, and **Get pay link and QR for the plan bill** gives the Cashfree UPI link and QR to send the school by WhatsApp or email, or show on screen (#650).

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
| POST | `/api/platform/sales/quotes/{id}/plan` | Record that the quoted plan was set (`schools.plan`) |
| GET, POST | `/api/platform/sales/kit` | Sales kit items |
| PATCH, DELETE | `/api/platform/sales/kit/{id}` | Change or remove a kit item (`sales.kit.edit`) |

Kit files are uploaded to Cloudinary through `/api/upload/sign` with folder `sales-kit` (`sales.kit.edit`).

## Database tables

| Table | Role |
|-------|------|
| `sales_settings` | One row of quote settings (JSON) |
| `sales_quotes` | Quotes: details, input, totals, status, approver, school link |
| `sales_kit_items` | Sales kit links (deck, leaflet, poster, video, playbook, price sheet, other) |

Schema 92 (`lib/sales/schema.ts`).

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-12-23 | Initial build: quotes, approvals, onboarding from a quote, sales kit, sales manager role | #597 |
| 2026-12-26 | Pay link and QR for the plan bill after Set plan | #650 |

## Known issues

- [ ] Kit items start empty; the deck, leaflet, posters and playbook are added through the kit page (the repo is public, so they are not committed).
- [ ] Quotes saved in the old wlyl-quotes tool are not moved across yet.

## Notes

- Builds on the staff roles change (#594). The repo is public: never commit sales collateral or prices documents; add them as links or uploads in the kit.
