# Platform Admin Portal

**Route:** `/platform-admin` (admin subdomain only) · **Cookie:** `wlyl-platform` · **Status:** Built · **Last verified against the code:** 2026-12-22

Full detail: [`docs/product/features/21-platform-admin-portal.md`](../../docs/product/features/21-platform-admin-portal.md).

## What it does

The WLYL team's console: create schools, set plans, switch features per plan and per school, manage the master syllabus and library, watch usage and API health, and keep an audit trail.

| Section | Screen | Main API |
|---|---|---|
| Schools | `app/platform-admin/page.tsx`, `schools/[id]` | `/api/schools`, `/api/schools/{id}`, `/subscription`, `/ai-access`, `/api/platform/schools/{id}/feature-overrides`, `/api/platform/schools/reset-password` |
| Master Syllabus | `curriculum/` | `/api/platform/subjects`, `/chapters`, `/topics`, `/tasks`, `/syllabus/bulk-import` |
| Digital Library | `library/` | `/api/platform/library`, `/materials` |
| Feature Plans | `features/` | `/api/platform/features` |
| Usage Analytics | `usage-analytics/` | `/api/platform/usage-analytics` (+ growth, feature-adoption, school-health) |
| Watchline | `logs/` | `/api/platform/watchline`, `/api/internal/*` |
| Audit Log | `audit/` | `/api/platform/audit` |
| Home | `home/` | `/api/platform/overview` |
| Demo School | `demo/` | `/api/platform/demo` |
| Sales | `sales/`, `sales/kit`, `sales/settings` ([doc](sales-portal.md)) | `/api/platform/sales/*` |
| Team | `team/` | `/api/platform/admins`, `/admins/{id}`, `/admins/{id}/reset`, `/api/platform/me` |

## Rules

- **Staff roles** (#594, `lib/staff/roles.ts`, [plan](../../DOCS/WLYL-TEAMS-PLAN.md)): founder, senior manager, manager, sales manager, sales, onboarding, support, finance, content, technical. Each sees only its own menu and starts on its own page; every platform API checks a named permission, and an account without a role can do nothing. Roles are given in **Team**: nobody can give access they do not have, change themselves, or manage their own level (founders excepted). Changes work on the person's next click.
- **Sales** (#597, [doc](sales-portal.md)): quotes with a live price, approval of bigger discounts by a sales manager, share by PDF or WhatsApp, won or lost, then Add School filled in from the quote. Also the sales kit and Quote settings. Only sales, sales manager, senior manager and founder see it.
- **Home** (founder, senior manager, manager): decisions passed up to them, tickets per team with late ones (no progress for 48 hours, 24 when urgent), plans ending in 30 days, schools without teachers or students.
- **Two-step sign-in** (#620, `lib/staff/totp.ts`, `lib/staff/twoStep.ts`, `security/`): each staff member can turn it on from the menu (Two-step sign-in) with any authenticator app: scan the QR code, enter a code, save 8 recovery codes (shown once, stored as hashes). After that, signing in asks for the 6-digit code or a recovery code after the password (`/api/auth/platform-two-step`, with a 5-minute ticket from `/api/auth/login`). A code works once, wrong codes are rate limited, turning it off or making new recovery codes needs a current code. **Send a new sign-in link** in Team also clears it, for someone who lost their phone and codes. `PLATFORM_REQUIRE_TWO_STEP=true` makes it compulsory: until it's on, every Platform API refuses and every page shows a "Turn on two-step sign-in first" screen. Secrets are encrypted with a key made from `JWT_SECRET`.

- **Audit Log** (#618): every successful change made in Platform Admin leaves a line with who, when and what. Actions that write their own detailed line (schools, plans, pricing, billing, staff) keep it; every other write route is wrapped with `audited()` from `lib/staff/auditedRoute.ts`, which records the method, path and record id after a success. Staff sign-ins are recorded with the IP. The screen shows 'Added · subjects › chapters' style labels for these lines.
- **Demo School**: shared sign-ins to a school with invented data on the test website, shown to support, sales, onboarding, technical and managers. The passwords are stored readable on purpose, so never enter a real school's sign-in; the live website is refused.
- Changing a school's plan, or lowering a plan's staff limit, asks for confirmation when it would leave schools with more active staff than the new limit (numbers shown; nobody is disabled). Both are recorded in the audit log with the admin and the seat numbers — see settings.md.
- **Renewals** (`renewals/`, `/api/platform/renewals`): the queue of schools that asked to renew. Each request shows the school, plan, end date and status, who asked, and contact details; the admin can add notes, mark it contacted, dismiss/reopen it, or **Set next plan…** (plan + new end date, with a confirmation if it leaves the school over its staff limit). Applying a plan — here or on the school page — closes the school's waiting request as *Renewed* and records the agreed plan and end date. The nav item shows a badge with the number of new requests.
- Assigning a plan takes an end date (default one year; presets; or *No expiry*). Renew 1 year and the status badges are on the school page and list.
- Feature flags are two-layer: tier (`plan_features`) then per-school override (`school_feature_overrides`); Watchline is per school only.
- The school page's Student/Parent Portal Access toggles (and the AI Access precondition on the same page) show the real gate: an explicit override, or else what the plan tier actually grants — mirroring `schoolHasFeature()`'s tier-inheritance. They used to default to "on" whenever no override existed, even on a plan that didn't include the portal, disagreeing with the school list (which was always correct) and with the login itself. (#251)
- "Reset password" for a school resets only the owner account.
- **Add School** is a 7-step wizard (`DOCS/SCHOOL-ONBOARDING.md`):
  - **Collects:** the legal entity, State and PIN, GSTIN and PAN, board and classes, academic year start (default June), contacts including the accountant, size and needs.
  - **Creates:** the school, its classes (section A) and its academic year.
  - **Plan:** chosen as before; its price and dates are set on the school's page.
- **School details** on the school page: edit all onboarding details (an older school needs its State for the GST split on bills) and see the setup checklist progress.
- Billing (Usage, Bills) and Traffic (By school, School Health, a school's users) show 50 rows per page with the shared `app/components/Pagination.tsx` pager. Paging is in the browser over the rows already loaded; changing a search, filter, month or period goes back to page 1. (#400)
- Billing → Usage shows each school's **Our cost** for the month (every meter with a cost set, e.g. AI tutor tokens). The AI tutor's monthly question limit (`tutor.question`) and token cost (`tutor.tokens`) are ordinary meters in Plans & Pricing and the Billing drawer. (#441)
- A newer plan decision replaces older ones: renewing or saving a plan cancels a downgrade still waiting to start (the school page shows it, with **Cancel this change**), and the monthly run stops charging a monthly plan fee once a newer term has replaced it (#497, #498).
- **Pay links on bills (#650):** with Cashfree switched on (`CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`), every unpaid bill can be paid by UPI through WLYL's Cashfree account. Billing → a bill → **Get pay link and QR** gives the link and a QR code for what is left to pay, with Copy, WhatsApp (to the school's accountant, else another contact, else the school phone), Email and Download QR. The bill email and overdue reminders carry a **Pay now by UPI** button with the same link. When Cashfree confirms the payment the bill records it by itself (method *Paid online (Cashfree)*, reference = Cashfree order id), so nobody types it in. **Check Cashfree for payment** asks Cashfree straight away. A bill has one live link at a time, for the exact amount left; a payment recorded by hand closes it. Paying more than is left (it was also paid by hand, say) becomes a credit on the school's next bill. Every payment is written to the audit log (`cashfree_bill_payment`) and every Cashfree notice to `payment_webhook_log`. Card or bank details never reach WLYL. With the keys unset, bills work exactly as before.
- **One address only (#605):** with `PLATFORM_ADMIN_HOST` set (production: `admin.welearnyoulearn.com`), Platform Admin sign-in, pages, `/api/platform/*` and the platform session work only on that host. Other hosts refuse sign-in (403 `WRONG_HOST`, after the password check), return 404 for the Platform API, send `/admin`, `/login?role=platform` and `/platform-admin` to the admin address, and ignore a platform cookie. Unset = no restriction.

## Related

- Deep dossier: [Platform Admin](../../docs/product/features/21-platform-admin-portal.md)
- [auth.md](auth.md)
