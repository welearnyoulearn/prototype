# Platform Admin Portal

**Route:** `/platform-admin` (admin subdomain only) · **Cookie:** `wlyl-platform` · **Status:** Built · **Last verified against the code:** 2026-09-21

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
| Admins | — | `/api/platform/admins`, `/admins/{id}/reset` |

## Rules

- Changing a school's plan, or lowering a plan's staff limit, asks for confirmation when it would leave schools with more active staff than the new limit (numbers shown; nobody is disabled). Both are recorded in the audit log with the admin and the seat numbers — see settings.md.
- **Renewals** (`renewals/`, `/api/platform/renewals`): the queue of schools that asked to renew. Each request shows the school, plan, end date and status, who asked, and contact details; the admin can add notes, mark it contacted, dismiss/reopen it, or **Set next plan…** (plan + new end date, with a confirmation if it leaves the school over its staff limit). Applying a plan — here or on the school page — closes the school's waiting request as *Renewed* and records the agreed plan and end date. The nav item shows a badge with the number of new requests.
- Assigning a plan takes an end date (default one year; presets; or *No expiry*). Renew 1 year and the status badges are on the school page and list.
- Feature flags are two-layer: tier (`plan_features`) then per-school override (`school_feature_overrides`); Watchline is per school only.
- The school page's Student/Parent Portal Access toggles (and the AI Access precondition on the same page) show the real gate: an explicit override, or else what the plan tier actually grants — mirroring `schoolHasFeature()`'s tier-inheritance. They used to default to "on" whenever no override existed, even on a plan that didn't include the portal, disagreeing with the school list (which was always correct) and with the login itself. (#251)
- "Reset password" for a school resets only the owner account.
- **School details** (school page): everything from onboarding, editable (needed for older schools — the State drives the invoice GST), the setup checklist progress and the school's Terms acceptance. See `DOCS/SCHOOL-ONBOARDING.md`.
- **Add School (with payment)**: a wizard with these steps (`DOCS/PAYMENTS-WORKFLOW.md` §2.5):
  - School, Admin (name, email, WhatsApp mobile), Plan, Price (optional discount, % or ₹, with a reason, first term or renewals too), and Review & send, which previews the WhatsApp message.
  - Sending creates a payment request and sends the pay link on WhatsApp and email.
  - The **live status** screen follows it to "Paid and verified → plan active → invoice + login sent".
  - The admin's login details go out only after payment. A monthly or complimentary plan sends them at once.
- **Billing → Bills: plan bills paid online** (`DOCS/PAYMENTS-WORKFLOW.md`).
  - **Alerts:** schools locked until paid, renewals waiting for payment, and online payments that need a person (a refund failed or the amount didn't match).
  - **Bill row:** shows "School locked until paid" or "Locks on <date>", and "<plan> switches on when paid" for upgrades.
  - **Drawer:** the pay link (copy), every online attempt with its status and any refund, and **Cancel bill**. Cancel works only while nothing is paid and nobody is mid-payment. A cancelled renewal removes the next term and stops automatic renewal until a plan is saved again.
  - **Recording a payment:** recording an offline payment unlocks the school at once, and applies a paid upgrade.
  - **Changing a plan:** refused while a plan bill is waiting (`PLAN_BILL_OPEN`).
- Billing (Usage, Bills) and Traffic (By school, School Health, a school's users) show 50 rows per page with the shared `app/components/Pagination.tsx` pager. Paging is in the browser over the rows already loaded; changing a search, filter, month or period goes back to page 1. (#400)
- **Known security gap:** several `/api/platform/*` routes and `/api/schools/{id}/subscription` have no auth guard (see `docs/KNOWN_ISSUES.md`).

## Related

- Deep dossier: [Platform Admin](../../docs/product/features/21-platform-admin-portal.md)
- [auth.md](auth.md)
