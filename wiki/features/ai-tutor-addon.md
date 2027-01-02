# Feature: AI Tutor Add-on (parents buy it for one child)

**Platform Admin feature key:** none (not a plan feature; listed under "Other parts of the product")
**Portal:** Parent (AI Tutor), Student (AI Hub), Platform Admin (AI Tutor Add-on)
**Status:** Built (#697). Buying online needs Cashfree payment links switched on for WLYL's own account.
**Last updated:** 2027-01-02

---

## What it does

A parent pays WLYL for the AI tutor for one child. That child gets the AI tutor (AI Pro) until the add-on ends, even when the school has no AI plan. Other children at the school are not affected. WLYL sets the price, how long it lasts and how many questions a child can ask in each period.

- **Parent (AI Tutor):** what the tutor does, the price with GST and how long it lasts, the question limit, and a Pay button that opens a Cashfree UPI link (also shown as a QR code). "I've paid" checks Cashfree straight away. Once on, it shows the end date and how many questions were used in this period. Buying again adds its days to the end date. The section shows only when the child has the add-on or the parent can buy it.
- **Student (AI Hub):** a child on the add-on sees the AI tutor exactly as at an AI Pro school. When the period's questions are used up, the tutor says when it comes back.
- **Pay done page (`/pay/done`):** after paying, the parent lands here; it checks the link and says the tutor is on.
- **Platform Admin (AI Tutor Add-on):** children with the add-on now, takings this month and in all, GST inside them; the price and limits; each school's switch (every school offers it unless stopped here); and recent purchases.

## Rules

- Price (`price_rupees`, GST included, ₹99 by default), GST % (18), length (`days`, 365), question cap (`question_cap`, 60) and the cap's period (`cap_period`: day, week or month; month by default) are settings in `ai_addon_settings`, never in the code. A link already made keeps its price.
- Periods follow the Indian calendar: a day ends at midnight IST, a week runs Monday to Sunday, a month is the calendar month.
- The tutor's own limit of 60 questions a day still applies to every child, add-on or not.
- A child on the add-on uses the add-on's cap, never the school's plan allowance for tutor questions. Their questions and tokens are recorded on the meters `addon.tutor.question` and `addon.tutor.tokens`, which are never billed to the school; they show WLYL what the add-on costs in AI.
- A school on AI Pro already gives every student the tutor, so its parents aren't offered the add-on. A school moved to AI Pro later: its children use the school's tutor, and the add-on's days still run.
- Stopping a school in Platform Admin stops new purchases there. Children who have it keep it until it ends.
- The payment link needs the parent's 10-digit mobile number (Profile).
- A payment is recorded once: an order turns paid a single time, whether the news comes by webhook, the daily billing cron, the pay done page or "I've paid". What we believe always comes from Cashfree's API, never from the webhook body.

## Payment

Links are made on WLYL's own Cashfree account with ids `wlyl-ai-<order id>-<random>`, valid for 48 hours, reused for a double tap or a return within that time. Cashfree calls `/api/payments/cashfree/webhook`, which reads the link and its paid orders from Cashfree and marks the order paid. `/api/cron/billing` checks open links daily in case a webhook never came.

## Who can do what

| Who | Can |
|-----|-----|
| Parent | Buy for their own children only; see the add-on and the questions used |
| Student | Use the tutor while the add-on runs |
| Staff with `pricing` | Change the price and limits; switch a school on or off |
| Staff with `billing` or `pricing` | See the page |

## Key files

| File | Purpose |
|------|---------|
| `lib/aiAddon/rules.ts` | Periods, end dates, effective tier, when a parent can buy, GST (unit-tested) |
| `lib/aiAddon/store.ts` | Settings, a student's real AI access, the question cap, orders and their Cashfree links, the platform overview |
| `lib/aiAddon/schema.ts` | Tables and the two add-on meters |
| `app/parent/components/ParentAiAddon.tsx` | Parent screen |
| `app/platform-admin/ai-addon/page.tsx` | Platform screen |
| `app/api/student/tutor/route.ts` | The tutor: uses the add-on's cap for a child on the add-on |
| `app/api/schools/[id]/ai-access/route.ts` | A student session gets its real tier (school or add-on) |

## API endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/parent/ai-addon?student_id=` | Price, state, questions used, open link |
| POST | `/api/parent/ai-addon` | Cashfree link for the add-on |
| POST | `/api/parent/ai-addon/check` | "I've paid": reads Cashfree and answers whether it's on |
| GET | `/api/platform/ai-addon` | Settings, takings, purchases, schools |
| PUT | `/api/platform/ai-addon` | Save the settings |
| PATCH | `/api/platform/ai-addon/schools/[schoolId]` | Let a school's parents buy it, or stop new purchases |

## Database tables

| Table | Holds |
|-------|-------|
| `ai_addon_settings` | One row: price, GST, days, cap, cap period, on sale |
| `ai_addon_school_rules` | Schools stopped (or switched back on); no row means on |
| `student_ai_addons` | One row per child: `valid_until` |
| `ai_addon_orders` | Each purchase: amount, GST, days, status, Cashfree link |
| `ai_addon_usage` | Questions asked per child per period |

## Not covered yet

- The parent mobile app (this is the web parent portal).
- Refunds: done by hand in Cashfree; shorten `student_ai_addons.valid_until` to take the tutor away.
