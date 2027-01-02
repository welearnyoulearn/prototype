# Changelog

All notable changes to the WLYL School prototype are documented here.

## [Unreleased] - AI tutor add-on: parents buy the AI tutor for one child (#697)

### Added
- **Parent → AI Tutor:** a parent pays WLYL for the AI tutor for one child (₹99 a year with GST by default), by a Cashfree UPI link. The child gets the AI tutor in the AI Hub even when the school has no AI plan, up to a set number of questions each month (60 by default). The parent sees the end date and the questions used, and can buy more time.
- **Platform Admin → AI Tutor Add-on:** the price, length, question cap and whether it resets each day, week or month are settings; takings, purchases, and a switch per school.

### Changed
- The AI tutor, the student's AI Hub and the textbook files the tutor links to now go by the student's real AI access: the school's plan, or the child's own add-on. A child on the add-on uses the add-on's cap, not the school's plan allowance, and their AI use is recorded on its own meters that no school is billed for.

## [Unreleased] - WhatsApp credits: schools recharge and send approved templates (#696)

### Added
- **School → WhatsApp:** schools buy WhatsApp credits from WLYL (packs with free extra credits, or any amount, with GST, paid by a Cashfree pay link) and send approved templates for holidays, fees, exams, meetings and notices to all parents, chosen classes, chosen students or staff. Blanks can be typed once or filled with each student's, parent's or class's name. The cost shows before sending, and messages WhatsApp can't deliver give their credits back.
- Schools can see each send's delivered, read and failed counts, stop a send that is still going, and ask WLYL for a template of their own.
- **Platform Admin → WhatsApp Credits:** prices and packs as settings, takings and margin against Meta's cost, each school's balance and use, payments made another way, free credits and corrections, and the template library with sending to Meta and reading its answers.
- A big send carries itself on until every message has gone; a daily cron catches anything left and reads Meta's template answers.

## [Unreleased] - Cashfree payments are seen again after paying a pay link (#684)

### Fixed
- **Check Cashfree for payment** failed with "status : should be ALL" after a school paid, and the bill stayed unpaid. WLYL now asks Cashfree for all of a link's orders and keeps the paid ones, so the button and Cashfree's payment message mark bills, school fees, quotes and expert sessions paid.

## [Unreleased] - Cashfree pay links can be made again (#682)

### Fixed
- **Get pay link and QR** on bills, school fees, sales quotes and expert sessions failed with "link_meta.upi_intent should be bool". WLYL now sends that setting to Cashfree as a true/false value instead of text.

## [Unreleased] - Staff sign-in works again on databases without the old payment tables (#680)

### Fixed
- Staff and Platform Admin sign-in failed with "Login failed" on a database that never had `school_payment_config` and `payment_transactions` (wlyl-dev did). The school-fee pay link step (#652) now creates them, and `payment_webhook_log`, before adding its columns. No schema version change.

## [Unreleased] - Class Timetable: reliable swap and undo (#670)

### Changed
- Swapping two lessons is refused when it puts a teacher in a period they can't teach, and the message names the teacher and the period.

### Fixed
- The timetable screen shows a swap or an undo only once it is saved. A refused swap no longer ends up in the undo list.
- "Swap this slot to fix" now appears when the lesson's own teacher is busy, and says why a swap was refused. Before, it could almost never appear.
- A teacher's lessons are up to date straight after a swap, and every timetable after a change of period times. Before, they could be up to 30 seconds old.

The feature is still off on every plan.

## [Unreleased] - Schools pay a sales quote's first payment online when they accept it (#657)

### Added
- Sales → a quote → **Pay online when they say yes** → **Get pay link and QR**: a Cashfree UPI link for the quote's first payment (GST included) on WLYL's own Cashfree account, with Copy, WhatsApp, Email and Download QR. The link is also added to the quote's WhatsApp message.
- Paying is the school's yes: the quote turns **Won** by itself. The payment waits against the quote and goes on the school's plan bill when the plan is set from the quote, before that bill is emailed; anything more becomes a credit on the next bill (a monthly plan: all of it).
- Each paid Cashfree order is recorded once from Cashfree's API (webhook, `/pay/done`, daily billing cron) in `sales_quote_pay_orders`, and every step is in the platform audit log (`sales_quote_pay_link`, `cashfree_quote_payment`, `cashfree_quote_payment_applied`).
- Changing the first payment or the contact's mobile, marking the quote lost or deleting it closes the open link. A quote the school has paid can't be deleted.
- `GET/POST /api/platform/sales/quotes/{id}/online-pay`; `GET /api/payments/cashfree/link-status` answers quote links too.
- Schema 108: `sales_quote_pay_links`, `sales_quote_pay_orders`.

### Tests
- `lib/sales/quotePay.test.ts`, `lib/cashfreeWebhook.test.ts` (quote link ids), `lib/sales/quotes.test.ts` (pay link in the WhatsApp message).

## [Unreleased] - Class Timetable: school isolation and who can edit (#669)

### Changed
- The Academic Coordinator can open and edit the timetable, but not publish it. The Accountant and Receptionist have no access to it.
- Teachers no longer change lessons, not even their own. They can still mark the times they can't teach. They see only the classes they teach, the class they are class teacher of, and their own week.

### Fixed
- Swapping two lessons from the admin screen works; the server refused the values the screen sends.

### Security
- A school can no longer reach another school's lessons, teachers or templates through a lesson edit, or see its timetable from a saved (cached) answer.
- Students see only their own class and parents only their children's classes. Leave details behind an absence stay with the school office.
- Every timetable change is checked with Zod.

The feature is still off on every plan.

## [Unreleased] - Parents pay school fees through the school's own Cashfree account (#652)

### Added
- Fees → Fee Plan → **Online fee payments with Cashfree**: a five-step guide from opening the school's Cashfree account to the first test payment. The school admin pastes the App ID and Secret key and confirms with their password; WLYL checks the keys with Cashfree before saving, stores the secret encrypted (`lib/encryption.ts`, `ENCRYPTION_KEY`) and never shows it again. Switch on / off, **Check keys**, and the latest online payments with any refund due.
- Test mode (Cashfree sandbox) by default. Live mode for schools only once `CASHFREE_SCHOOL_LIVE=true`.
- Parent portal → Fees: **Pay ₹X online (UPI)** opens Cashfree's page for the chosen bills and amount (`POST /api/parent/fees/pay-online`). The UPI QR stays as a second choice.
- A paid link is recorded by itself as completed fee payments: one receipt, split oldest bill first, ledger updated, "Payment Confirmed" email. Triggered by Cashfree's webhook (checked with that school's secret), the return page `/pay/done` and the daily billing cron; what is paid always comes from Cashfree's API, and each Cashfree order is recorded once (`fee_pay_orders`).
- Money a bill can no longer take is kept as a refund due and shown to the school.
- `GET/PUT/POST /api/fees/cashfree` (changes need the `settings` permission); `GET /api/parent/fees` gains `pay_online`; `GET /api/payments/cashfree/link-status` answers fee links too.
- Activity log: `fees.online_keys` when the keys or on/off change (never the keys themselves).
- Env vars: `ENCRYPTION_KEY` (64 hex characters), `CASHFREE_SCHOOL_LIVE`, optional `CASHFREE_FEE_PAYMENT_METHODS`.
- Schema 107: columns on `payment_transactions` and `school_payment_config`, new `fee_pay_orders`.

### Tests
- `lib/encryption.test.ts`, `lib/feePayAllocate.test.ts`, `lib/cashfreeWebhook.test.ts` (fee link ids), `lib/school/apiAccess.test.ts` (only the school admin changes the keys).

## [Unreleased] - Cashfree pay links on school bills (#650)

### Added
- Every unpaid WLYL bill to a school can be paid by UPI through Cashfree: one link and QR code per bill, for the amount left to pay. Opening the link on a phone goes straight to the UPI app.
- Platform Admin → Billing → a bill: **Get pay link and QR** (Copy, WhatsApp, Email, Download QR) and **Check Cashfree for payment**. Sales → a won quote, after **Set plan**: **Get pay link and QR for the plan bill**.
- School admin → Settings → Plan → Bills → a bill: **Pay ₹X online**. Allowed for school administrators and principals (permission `plan`), also after the plan has ended.
- The bill email and overdue reminders carry a **Pay now by UPI** button.
- A payment marks the bill paid by itself: from Cashfree's webhook (`/api/payments/cashfree/webhook`, signature checked), from the payer's return page `/pay/done`, and from the daily billing cron as a fallback. Each Cashfree order is recorded once; what is paid always comes from Cashfree's API, never from the webhook body.
- Paying more than is left becomes a credit on the next bill. A payment recorded by hand closes the bill's open link.
- Records: `saas_payments` (method `cashfree`, reference = Cashfree order id), `platform_audit_log` (`cashfree_bill_payment`, `bill_pay_link`), `payment_webhook_log` for every Cashfree notice.
- Env vars `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` (sandbox unless `production`), optional `CASHFREE_BILL_PAYMENT_METHODS`. Unset = bills work exactly as before.
- API: `POST /api/plan/bills/{id}/pay`, `POST /api/platform/sales/quotes/{id}/pay-link`, `GET /api/payments/cashfree/link-status`, `POST /api/payments/cashfree/webhook`; `POST /api/platform/billing/{id}` gains `pay_link` and `check_payment`.
- Schema 106: `saas_bill_pay_links`, `saas_bill_pay_orders`.

### Tests
- `lib/cashfreeWebhook.test.ts`, `lib/school/apiAccess.test.ts`.

## [Unreleased] - Customized Quiz

### Added
- Student portal → Daily quiz → **Create a customized quiz**: pick one or more subjects and chapters and get every question the question bank has for them (up to 200). Correct answers, wrong answers and explanations show as soon as the student finishes; past quizzes can be reviewed again.
- Private to the student who made it: no parent, teacher or admin screen or API, no notices, points, levels or leaderboard. Part of the `daily-quiz` feature, no key of its own.
- Questions of a weekly test before its results, and of the student's own unfinished daily quiz, are left out.
- API: `/api/student/quiz/custom/**`. Schema 99: `custom_quizzes`, `custom_quiz_answers`.

## [Unreleased] - Class Timetable, brought up to date (#175)

### Added
- The September timetable workflow now runs on today's `dev`: School Admin → Timetable, Teacher → Timetable, Student → My timetable, Parent → Today's Schedule. **Off on every plan** under a new switch, "Class Timetable" (`class-timetable`). While it is off nothing shows and the server refuses every timetable route.
- Changing or removing a subject, teacher or class keeps saved lessons in step.
- Schema 98: adds the switch, off at every tier. No tables change.

### Security
- `GET /api/timetable` always reads the signed-in person's own school. Before, leaving out `school_id` returned a teacher's lessons at any school.

## [Unreleased] - Daily Quiz: how to earn points

### Added
- Daily Quiz results (the score screen and the answers page) show students a short "How to earn reward points" note. The numbers come from the point rules themselves. Points are awarded exactly as before.

## [Unreleased] - Weekly Test: own result at once, ranks on Wednesday

### Changed
- Weekly Test: a student sees their own score, marks per subject, and the right answers with explanations as soon as they finish.
- Class ranking, classmates' scores, highest and average stay hidden until **Wednesday 7 AM** (was Thursday). The notice is now "Weekly test ranks are out", on Wednesday.
- Parents see their own child's score and subjects as soon as the child finishes, and the class rank from Wednesday.
- Opening and closing times, reminders, questions and reward points are unchanged.
- Schema 97: tests already made move their ranking from Thursday to Wednesday.

## [Unreleased] - Class Circle Leaderboard

### Added
- Student portal → Class circle → **Leaderboard**: every student of the same grade and section, ranked by all the reward points they have earned in any feature (daily quiz, doubts, newspaper, exams, older streaks). Equal points share a rank. Store orders and refunds are left out, so spending never lowers a rank.
- It refreshes on opening or returning to the page, and every minute while it is on screen. `GET /api/student/class-circle/leaderboard`.
- No change to how points are awarded, to the database, or to the Daily Quiz's weekly leaderboard.

## [Unreleased] - Rewards Marketplace (#486)

### Added
- **Rewards Marketplace** (feature `rewards-marketplace`, OFF at every tier):
  - Students, or parents for their own child, order simple stationery with reward points. Points are held at once; up to 500 points' worth per child per month; cancel until the month's run closes.
  - WLYL gets an email on every order with the school's running item counts. Platform Admin → **Rewards**: open run per school, shopping list with cost, Close run, CSV, Sent per school, parcel table (Ordered · Sent · At school · Collected · Waiting, late in red), totals, catalog editor.
  - School Admin → **Rewards delivery**: Parcel arrived, then tick children Collected (one by one or the whole class); Can't deliver refunds the points.
  - Children and parents get a bell notice at every step, telling them to collect from the school management (school office).
  - Tables `reward_items`, `reward_runs`, `reward_orders` and the 7-item starter catalog (pencil, eraser, sharpener 150 points; blue pen 250; black pen 400; ruler and glue stick 500), added once; WLYL owns it afterwards. Spending is a negative row in the shared `student_points` ledger and a refund a positive one, under a per-student lock; 500 points per child per month.
  - The Daily Newspaper shows a goal bar ("100 points to a Black pen") when the marketplace is on.

### Tests
- Marketplace service tests (ordering, refusals, monthly limit, two orders at once, cancel, the monthly cycle with every notice, school isolation, late flags, CSV, alert email) and ledger spend / refund tests, on a local database.
- `e2e/newspaper-rewards.spec.ts`: the whole flow through all four portals with real logins.

## [Unreleased] - Weekly Test & Class Ranking

### Added
- Student portal → **Weekly test**: 30 questions per class every week, 15 from that week's daily quizzes and 15 new to the class from the question bank, on the topics completed that week. A short week is filled from the previous week's daily quizzes, so every week has a test. Opens Sunday 7 AM, closes Tuesday 9 PM (the server refuses answers after that), results Thursday 7 AM.
- Results: every student's score and rank, number of participants, own answers with the right ones; history of all past tests.
- New feature key `weekly-test`, OFF at every tier. API: `/api/student/weekly-test/**`, job `/api/cron/weekly-test` (7 schedules, each at most once a day as Vercel's Hobby plan requires).
- Notices to students: "open" on Sunday 7 AM, reminders at 7 AM, 4 PM and 8 PM until Tuesday for those who haven't finished, "results are out" on Thursday 7 AM.
- Parent portal → **Weekly Test**, the same way as the Daily Quiz: this week's test done or missed, and from Thursday their own child's score, class rank and subjects (never a classmate's). Notices: open, one reminder on Tuesday 8 PM if not finished, completed or missed, and the result. `GET /api/parent/weekly-test`.
- Schema 93: `class_weekly_tests`, `class_weekly_test_questions`, `class_weekly_test_attempts`, `class_weekly_test_answers`.

### Changed
- The Daily Quiz avoids questions that are in the class's weekly test until that test's results are out.

### Tests
- `lib/weeklyTest/rules.test.ts`, `lib/weeklyTest/subjects.test.ts`, `lib/weeklyTest/service.test.ts` (needs a local database), `e2e/weekly-test.spec.ts`.

## [Unreleased] - Sales portal (#597)

### Added
- **Platform Admin → Sales**: quotes with a live price (plan, term, staff logins, add-ons, one-time charges, special discount, GST), shared by PDF or WhatsApp, marked won or lost. Replaces the separate wlyl-quotes tool. Doc: `wiki/features/sales-portal.md`.
- Discounts above the approval limit wait for a sales manager; nobody can quote above the highest discount. The server checks every price again.
- On a won quote, **Add school** opens the Add School wizard filled in from the quote and links the school; **Set plan from this quote** applies the quoted plan and price.
- **Sales kit** (deck, leaflet, posters, videos, playbook, printable price sheet) and **Quote settings** (GST, term discounts, discount limits, validity, add-ons, one-time charges).
- New staff role **sales manager**. Sales and sales manager start on Sales. Only sales, sales manager, senior manager and founder see the section.
- API: `/api/platform/sales/config`, `/settings`, `/quotes`, `/quotes/{id}`, `/quotes/{id}/status`, `/quotes/{id}/school`, `/quotes/{id}/plan`, `/kit`, `/kit/{id}`. Upload folder `sales-kit`.
- Schema 92: `sales_settings`, `sales_quotes`, `sales_kit_items`.

### Changed
- Manager now runs the onboarding and support teams; sales people are managed by the sales manager.

### Tests
- `lib/sales/calc.test.ts`, `lib/sales/quotes.test.ts`; `lib/staff/roles.test.ts` covers who sees Sales.

## [Unreleased] - Errors and bad internet handled everywhere (#628)

### Added
- Every `/api` call goes through `lib/network/safeFetch.ts` (installed by `instrumentation-client.ts`): loads are retried and wait while offline, saves are never repeated, and server or database text is replaced with a plain message.
- One slim connection notice (offline, back online, slow, some information not loaded), replacing the full-screen offline cover.
- Error pages (`app/error.tsx`, `global-error.tsx`, `not-found.tsx`); in the staff and student portals a crash in one section leaves the rest usable. An open tab reloads once after a release when an old page file is gone.
- Teachers see attendance waiting on the device and can send it again (#525).

### Fixed
- A server failure at start no longer signs people out, says "No Plan Assigned" or mentions PostgreSQL; it offers a retry.
- Parent: a fee payment that was not recorded showed nothing; it now says so, and trying again cannot record it twice. Fees that failed to load no longer read "No fee entries". An account with no child linked was an empty page.
- Saves that failed silently: fee heads, expenses attachments, exam mark set-up, textbook library, attendance reports, feedback, notices, Watchline switch. Sign-out says so when it did not happen.
- API routes that returned raw database messages.

### Tests
- `lib/network/safeFetch.test.ts`, `e2e/error-handling.spec.ts` (no database needed).

## [Unreleased] - New school roles (#626)

### Added
- **Accountant** (fee collection, fee reports, expenses), **Receptionist** (students, fee collection, notices) and **Academic Coordinator** (classes, syllabus, exams, marks, attendance) staff roles. The school admin picks them under Settings → Staff, with a line saying what each can do.
- Each role sees only its own menu items, and the server refuses calls outside its area with 403 `ROLE_NOT_ALLOWED` (`lib/school/apiAccess.ts`, checked in `proxy.ts` and in the staff session check).

### Changed
- The school role list is the one in `lib/school/roles.ts` everywhere (login, portal landing, syllabus writes, setup checklist, staff invites).
- Changing a staff member's role signs them out.

### Tests
- `lib/school/apiAccess.test.ts`; `lib/school/roles.test.ts` updated.

## [Unreleased] - School audit trail (#624)

### Added
- **School portal → Tools → Activity log** for the school admin and the principal: who added, edited, removed, promoted or merged students, reset their logins; edited or removed teachers; saved marks (flagged after release) or released results; marked or corrected attendance; added, switched off, switched on or re-invited staff logins. Filters by area, newest first. API: `GET /api/school-admin/activity`.
- `audit` school permission (school admin, principal).
- Schema 90: `school_audit_log`.

### Tests
- `lib/school/auditPath.test.ts`; `lib/school/roles.test.ts` updated.

## [Unreleased] - School roles: one permission table (#622)

### Changed
- School staff permissions live in `lib/school/roles.ts`: school admin (everything), principal (everything except settings, staff logins and year-end fee settings), vice principal (the day-to-day portal). Routes and the school portal menu read it; `/api/auth/me` returns `permissions`.
- The school staff session reads the role and school from the database on every request, so role changes apply at once.

### Fixed
- Changing school details (`PUT /api/schools/{id}`) and re-sending a staff invite are limited to the school admin, matching the menu.

### Tests
- `lib/school/roles.test.ts`.

## [Unreleased] - Two-step sign-in for Platform Admin (#620)

### Added
- Platform Admin → Two-step sign-in: set up with an authenticator app (QR code), 8 recovery codes, new codes, turn off.
- A code step after the password on both Platform sign-in pages, accepting the 6-digit code or a recovery code.
- `PLATFORM_REQUIRE_TWO_STEP=true` makes it compulsory for all staff.
- Audit log lines for turning it on or off, new recovery codes and using a recovery code; sign-ins record how they were made.

### Changed
- Team → Send a new sign-in link also clears the person's two-step sign-in.
- The end of a staff sign-in moved to `lib/staff/platformSignIn.ts`, shared by both steps. The `/admin` page now sends a first sign-in to set a password, as `/login` already did.
- Schema 89: `users.two_step_secret`, `two_step_pending`, `two_step_enabled_at`, `two_step_recovery`, `two_step_last_step`.

## [Unreleased] - Every Platform Admin change in the audit log (#618)

### Added
- `lib/staff/auditedRoute.ts` and `lib/staff/auditPath.ts`: one wrapper that writes an audit line after any successful Platform change.
- Platform staff sign-ins are recorded in the audit log with the IP.

### Changed
- 29 Platform write routes (syllabus, quiz bank, help, tickets, renewals, feature overrides, quiz settings, newspaper, tasks and others) now write an audit line.
- The Audit Log screen labels these lines ("Added · subjects › chapters") and the API caps a page at 200 rows.

## [Unreleased] - Encrypted backups (#616)

### Security
- With `BACKUP_ENCRYPTION_KEY` set, the daily R2 backup is encrypted with AES-256-GCM before upload; restore decrypts it and refuses a wrong key or a changed file. Older plain backups still restore. Unset key: no change, a warning in the log.

### Tests
- `lib/backupCrypto.test.ts`.

## [Unreleased] - Private expense bills (#614)

### Security
- New expense bills are uploaded to Cloudinary as `authenticated` files, so a copied link no longer opens them. `GET /api/expenses/attachments/{id}` checks fee access and redirects to a download link that expires after 10 minutes; the expense screen links there. Bills uploaded earlier stay public files and still open.

### Tests
- `lib/expenseBills.test.ts`; `e2e/security-authz.spec.ts` (bills refused without fee access).

## [Unreleased] - Database certificate check; digest-only reset tokens (#612)

### Security
- New `PG_CA_CERT`: when set, the database connection verifies the server certificate (`lib/db.ts`).
- Password reset and invite links are looked up only by their SHA-256 digest; plaintext tokens from before hashing are no longer accepted (`lib/passwordReset.ts`).

## [Unreleased] - Unused phones sign out; fairer login limits (#610)

### Security
- Parent, teacher and student apps sign out after 90 days without being opened (`MOBILE_IDLE_DAYS`); active users stay signed in.
- Login and password-reset limits are counted per device+account, per internet address (looser, so a school on one connection isn't locked out) and per account (so one person can't lock someone out with a few wrong tries). A successful login no longer resets the address counter.

### Tests
- `lib/portalSessionPolicy.test.ts` updated.

## [Unreleased] - Browser security headers (#608)

### Security
- Every response sets `X-Frame-Options`, a `frame-ancestors`/`object-src`/`base-uri` CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and HSTS; `X-Powered-By` is no longer sent (`next.config.mjs`).

### Tests
- `e2e/security-headers.spec.ts`.

## [Unreleased] - Platform Admin on its own address (#605)

### Security
- New `PLATFORM_ADMIN_HOST`: when set, Platform Admin sign-in, pages, `/api/platform/*` and the platform session work only on that host (`lib/platformHost.ts`, `proxy.ts`, `app/api/auth/login`, `getPlatformSession`). Unset = no change.

### Tests
- `lib/platformHost.test.ts`.

## [Unreleased] - Scheduled jobs and restore require their secret (#603)

### Security
- `billing`, `birthday-sweep`, `notification-retention`, `usage-digest`, `newspaper` and `syllabus-coverage-snapshot` crons refuse calls when `CRON_SECRET` is unset (503) instead of running open. Every job and log cleanup compares the secret in constant time (`lib/cronAuth.ts`).
- `POST /api/restore` takes its own `RESTORE_SECRET` (falls back to `CRON_SECRET` until set) and reads only `db/supabase-<time>.jsonl.gz` backup files.

### Tests
- `e2e/cron-auth.spec.ts`; `e2e/billing-bills-api.spec.ts` no longer skips when the secret is unset.

## [Unreleased] - WLYL teams: roles and workspaces (#594)

### Added
- Nine WLYL staff roles (founder, senior manager, manager, sales, onboarding, support, finance, content, technical). Every platform API checks a named permission; each role has its own menu and first page. Plan: `DOCS/WLYL-TEAMS-PLAN.md`.
- **Platform Admin → Team**: add a person with a role, change role, switch off or on, send a new sign-in link. Replaces the "Admin team" window on Schools. API: `PATCH /api/platform/admins/{id}`, `GET /api/platform/me`; `POST /api/platform/admins` now needs `platform_role`.
- Support tickets have a team, an owner and pass-up (manager, senior manager, founder); filters for mine, nobody's and escalated.
- **Home** for founders and managers: tickets waiting for their decision, open and late tickets per team, plans ending soon, schools not set up. API: `GET /api/platform/overview`. Passing a ticket up emails the people at that level.
- **Demo School**: address and sign-ins of a school with invented data on the test website, so staff can see a problem themselves; linked from every ticket. Managers edit it; the live website is refused. API: `GET/PUT /api/platform/demo`.
- Sales can add new schools. Sales and onboarding add them without a plan; finance or a senior manager sets it.
- Schema 88: `users.platform_role`; `support_demo_school`; `support_tickets.team`, `assigned_to`, `escalated_to`. Existing platform admins become founders.

### Changed
- Opening a school's own records (students, teachers, fees, exams) as WLYL staff needs the `schools.data` permission. Plan renewal emails go only to staff who work on renewals.
- Deleting a school records who did it in the audit log.

### Fixed
- Restoring a school that does not exist returns 404 instead of 500.
- Renewals showed "grace to null" instead of the date the grace period ends.

### Tests
- `lib/staff/roles.test.ts`; `e2e/staff-roles.spec.ts` (every role against 30 API calls, menus, Team, ticket hand-over).

## [Unreleased] - Help Centre (#590)

### Added
- Public Help Centre at `/help` (no login), laid out like a wiki: topic sidebar, header search, role pages at `/help/for/<role>`, breadcrumbs, "On this page" contents, next/previous and related guides. Home: search as you type in plain words, popular guides, sections per role; `/help/<slug>` shows numbered steps with optional screenshots, an optional YouTube video and "Was this helpful?".
- **WLYL Help** tab in the School Admin, Teacher, Student and Parent portals: that role's guides, search, Ask AI and support contact, opened without leaving the portal. API: `GET /api/help/guides?role=`, `GET /api/help/guides/{slug}`; `POST /api/help/ask` takes an optional `role`.
- **Help chat and support tickets**: WLYL Help answers from the guides; if that does not solve it, school staff, teachers, parents and students raise a ticket (`WLYL-1024`), follow it, reply, and close or reopen it. API: `/api/support/tickets`, `/api/support/tickets/{id}`, `/api/help/report`.
- **Platform Admin → Support Tickets**: queue with contact details, the chat, replies, private notes and status, plus reported AI answers (help chat, AI tutor, quiz hints). API: `/api/platform/tickets`, `/api/platform/tickets/{id}`, `/api/platform/ai-reports`. Schema 86.
- 83 more help guides (109 in all). `POST /api/help/ask` takes `previous` and returns `steps` (the closest guide) when there is no AI answer; signed-in people get 40 questions an hour each instead of 20 per address.
- Ask box on `/help`: a short AI answer written only from the best-matching guides, with links to them; falls back to the search results when AI is off, unsure, rate-limited or the question is flagged.
- Platform Admin → Help Centre: add, edit, publish/unpublish and delete guides, upload a screenshot per step, top searches and searches with no result.
- Tables `help_guides` and `help_searches`; first guides seeded from `lib/help/seedGuides.ts`. API: `POST /api/help/ask`, `POST /api/help/feedback`, `POST /api/help/search-log`, `GET/POST /api/platform/help`, `PUT/DELETE /api/platform/help/{id}`.

### Tests
- `lib/help/guides.test.ts` (search, YouTube links, guide validation, ask prompt); `e2e/help-centre.spec.ts`.

## [Unreleased] - Games work offline in the Student app (#586)

### Added
- `pnpm build:offline-games`: one self-contained `games.html` of all games for the Student app, so games play with no internet.
- `POST /api/student/games/results` accepts optional `playedAt` (≤ 7 days old) so offline Dailies count on the day they were played.

### Tests
- `lib/games/schema.test.ts` (playedAt rules); `e2e/student-games.spec.ts` offline-daily case.

## [Unreleased] - Student memory games (#582)

### Added
- Student portal Games (nav item, dashboard tile, `/student/games`): Flip Pairs, Echo, Glimpse, Number Recall and Odd Shade, each with Classic and one Daily a day, personal bests saved to `/api/student/games/results`. Hidden while `student-games` is off (OFF at every tier).
- `/student/games/<key>?skin=app&embed=1` for the Student app's WebView: app colours, no portal chrome, Back posts `wlyl-game-exit` to the app.
- `lib/games/`: GameShell, `web`/`app` skins, loaders, a trimmed copy of brain-arcade's core, and `_template/` for adding a game.

### Tests
- `e2e/student-games.spec.ts`: the list shows five games; a Classic Glimpse run reaches the result screen and saves its score.
- `lib/games/skins.test.ts`: body text in both skins reaches 4.5:1.

## [Unreleased] - Student app: a Teacher Chat reply push opens the chat (#560)

### Changed
- `studentAppLink`: `chat_reply` opens `/chat/<thread_id>` in the WLYL Student app; other chat notifications open `/chat` (the teacher list) instead of Notifications.

### Tests
- `lib/pushLinks.test.ts`: chat reply links, with and without a thread id.

## [Unreleased] - Student app privacy and account deletion pages (#569)

### Added
- `/privacy/student-app` and `/privacy/student-app/delete-account`: the WLYL Student Android app's privacy policy and account-deletion pages, on our own domain, for its Google Play listing and the app's Me screen. Public, no sign-in.

### Tests
- `e2e/student-app-legal.spec.ts`: both pages open without signing in (never redirected to the student sign-in).

## [Unreleased] - Student mobile app: long sessions and Expo push (#552)

### Added
- **Student mobile app sessions**: a student login sent with `x-wlyl-client: mobile` gets the long-lived session the parent and teacher apps have (persistent cookie, no 20-minute idle timeout). It ends on logout, a password change or reset, a credentials reset by the school, deactivation, or the school switching Student Portal Access off. Web student logins keep 20 min idle / 12 h.
- **Reporting AI answers**: `POST /api/student/ai-report` lets a student flag an AI tutor answer or a WLYL AI quiz hint; reports are stored in the new `ai_content_reports` table (`SCHEMA_VERSION` 80). Needed for Google Play's AI-generated content policy.
- **Student push via Expo**: `POST/DELETE /api/student/push/expo` registers the student app's Expo push token in `device_tokens` (platform `expo`). The dispatcher sends students a deep link into the student app (`studentAppLink`: result, doubts, daily quiz, newspaper, Class Circle, else Notifications).

### Changed
- Deactivating a student, resetting their credentials, a student password reset, and Student Portal Access being switched off now delete the student's push devices (`removeStudentDevices`). Students of a school with Student Portal Access off get no pushes.

### Tests
- `lib/portalSessionPolicy.test.ts`, `lib/pushLinks.test.ts`.

## [Unreleased] - QA fixes from the 25 November pass (#527)

### Fixed
- **Students:** viewing, editing, removing and restoring a student no longer fails with a server error (#496).
- **Platform billing:** renewing or saving a plan cancels a downgrade still waiting to start, which the school page now shows with a cancel button (#497). The monthly run no longer charges a monthly plan fee after a newer term has replaced it (#498).
- **Closed fee year:** dues left open can be collected, waived, carried forward or written off after the year is closed, also after rollover (#495). A reported payment waiting for approval blocks carry forward, write-off and passout (#509).
- **Exams:** marks with one or two decimals are accepted (#502). A class without a class teacher can be released by the school admin (#500), and a student who joins after marks are submitted no longer blocks release (#501).
- **Results:** the marks CSV lists only the exam's students and shows no result without marks (#506). Report cards print one page per student (#499).
- **Teacher portal:** exam notifications open the class (#511). The class overview shows real results and attendance (#503). Teachers can save their phone number and qualification (#504).
- **Attendance:** late counts as attended in the admin day register, the teacher's today card and Class Management (#505).

## [Unreleased] - Teacher mobile app: long sessions and Expo push

### Added
- **Teacher mobile app sessions**: a teacher login sent with `x-wlyl-client: mobile` gets the same long-lived session as the parent mobile app (persistent cookie, no 20-minute idle timeout; ends on logout, password change or reset, deactivation, removal or a login-email change). Web teacher logins keep 20 min idle / 12 h.
- **Teacher push via Expo**: `POST/DELETE /api/teacher/push/expo` registers the teacher app's Expo push token in `device_tokens` (platform `expo`), mirroring `/api/parent/push/expo`. The dispatcher sends teachers a deep link into the teacher app (`teacherAppLink`: class Marks & Results, Exam Schedule, Doubts, Syllabus, else Notifications); `marks_*` notifications use the `results` sound channel.

### Changed
- Deactivating, reactivating, removing a teacher, resetting their credentials or changing their login email now also deletes their push devices (`removeTeacherDevices`), so a signed-out phone stops receiving pushes; a login-email change also ends their sessions.

### Tests
- `lib/portalSessionPolicy.test.ts`, `lib/pushLinks.test.ts`, `lib/expoPush.test.ts`.

## [Unreleased] - Daily Newspaper (#484, PR #485)

### Added
- **Daily Newspaper** (feature `daily-newspaper`, new *Learning* category, OFF at every tier):
  - A nightly job (04:00 IST) builds one edition a day for grades 6-10 (one shared band; other grades get no newspaper) from an allow-list of real feeds (NASA, ESA, Science News Explores, ScienceDaily, WHO, PIB). A block-list removes unsuitable stories; the writer may use only the source text; a second blind model call rejects any note with a claim not in the source, an unsuitable topic or activity, or a different answer. An edition needs 3 passing notes, otherwise it is one "Today's Big Idea" from the reviewed topic bank. Nothing unchecked is published.
  - Students see it from 06:00 to 06:00 IST: 3-4 short notes, "I've read it" (after a 20 second minimum), one question graded on the server (the key is never sent before answering). +2 points for answering, +3 more when right, paid once per student per edition into the shared points ledger (`student_points`, the same balance as the Daily Quiz).
  - Both jobs run every day of the week, weekends and holidays included.
  - A 07:00 IST job sends one bell + push to students who have not finished; it also builds any missing edition first.
  - Student screen (Learning section, a dashboard card and a task in the Today dial) and a Platform Admin **Newspaper** page: last 7 days of editions, Pull / Restore a note or an edition, and Build today's editions now.
  - Tables `news_editions`, `news_items`, `news_questions`, `news_attempts` (`lib/newspaperSchema.ts`); cron schedules in `vercel.json`; `CRON_SECRET` is required in production.

### Tests
- Unit and database tests for the pipeline, the overnight build, the student flow, the reminder and the points (database tests run only against a local database via `TEST_DATABASE_URL`).
- `e2e/newspaper.spec.ts`: platform admin builds, student reads and answers, reload and repeat answers, pull, with real logins on a throwaway local database (`E2E_LOCAL_DATABASE_URL`).
- `DOCS/openapi.json` documents the new operations.

## [Unreleased] - Announcement popup shows once (#536)

### Fixed
- **Announcement popup came back on every visit** in the teacher, student and parent portals when the same browser was also signed in to the school-admin portal. The admin login took priority, so "seen" and "acknowledged" were never saved. Each portal now sends `as=teacher|student|parent` to the announcement APIs, and only that portal's login is used.
- Tapping "I have read this" in the popup now closes it.
- `/parent?tab=<section>` links now open that section. Before, picking the only child on page load reset the tab to Overview.

## [Unreleased] - Parent session revoke (#468)

### Fixed
- **Parent login change**: changing a parent's email or phone on the student record now ends that parent's sessions, so the old contact cannot stay signed in.

## [Unreleased] - School onboarding details (branch feature/school-onboarding-details)

### Added
- **Add School wizard**: School → Tax → Profile → Contacts → Size & needs → Plan → Review. It collects:
  - the legal entity, State and PIN, GSTIN and PAN;
  - board, medium, classes run and the academic year start month (default June → 1 June – 31 May), UDISE+ code, affiliation no.;
  - the admin's name and mobile, plus principal, correspondent and accountant;
  - size, WLYL contact, referral, go-live date and needs.

  Each step is checked before moving on. The classes run (section A) and the academic year are created with the school.
- **School details** on Platform Admin's school page: edit everything above (needed for older schools) and see the setup checklist.
- **Setup checklist** on the school's Overview: logo and receipt header, classes, staff, students, fee structure. It ticks itself and disappears when done.
- **GST on bills**: CGST 9% + SGST 9% in WLYL's state, IGST 18% elsewhere. Each bill keeps its own "bill to" (legal name, address, State, GSTIN), and later edits never change it.
- **Accountant copies**: bill emails and reminders also go to the school's accountant.
- **Public policy pages** (Terms, Privacy, Refund & Cancellation, Contact, Pricing), linked from the home page footer.

### Changed
- `POST /api/schools` accepts `admin_name`, `admin_mobile` and `details`. Callers that send only the old fields work as before (April–March year, no details).

Format follows [Keep a Changelog](https://keepachangelog.com/).

<!-- 
## [version] - YYYY-MM-DD

### Added
- **Student 360 profile** (school admin): click a student's name in Class Management or Student Management (or "Full profile" from the attendance dashboard) to open one page with parent contacts, automatic talking points for the parent meeting, attendance, marks (exam-wise, subject-wise, class average, teacher remarks), fees (due/paid/balance, overdue, payments) and learning activity — for any academic year the student was enrolled in. (#158)
- New feature description (#issue-number)

### Fixed
- Bug fix description (#issue-number)

### Changed
- School-admin Attendance page: the separate Month / Year / Insights tabs are replaced by **Overview** (with a period switch) and **Day register**; their old 85%/70% colour thresholds are gone in favour of the shared 90%/75%. (#153)
- Change description (#issue-number)

### Changed
- **Watchline** is now switched per school only (Platform Admin → school → Watchline). It is no longer a row in the plan feature-config matrix, where it controlled nothing. (#195)

### Removed
- **All timetable** taken off `dev` (admin, teacher, student and parent screens; class-management tab; overview stats; substitutes panel; `/api/class-timetable`, `/api/timetable`, `/api/parent/timetable`, `/api/substitutes`; the `timetable` feature key). The complete, secured workflow is on `feature/175-timetable-full-workflow` (draft PR #177). Tables are untouched. (#176)
- Removed feature description (#issue-number)
-->

## [Unreleased]
- **AI tutor metered per school.** Each answered tutor question and the tokens it used are recorded. A school gets 10,000 questions a month by default (no extra charge); after that its students are told the tutor is back on the 1st. Limits and prices are set in Plans & Pricing and per school in Billing, and Billing → Usage shows a new **Our cost** column per school. (#441)
- **Student AI tutor (#407):** AI Pro students can ask questions in AI Hub and get answers drawn only from their board and grade textbooks, cited by book and page, with chats saved to `ai_chat_sessions` and 60 questions per student per day. Retrieval combines vector (Cloudflare `@cf/baai/bge-m3`) and keyword search; the answer comes from OmniRoute (Claude Haiku 4.5, then GPT-5.4 mini). Garbled legacy-font PDF text is filtered out, and the indexer stops cleanly on Cloudflare's daily quota and resumes on re-run. About 25 books can't be read yet (see Known Issues).
- **Parent mobile app stays signed in for life.** A login from the app now lasts until the parent taps Logout or changes their password, with no idle timeout and no 1-year cap (technically 50 years). The web parent portal keeps its 20-minute idle timeout and 12-hour cap. (#424)
- **Platform Admin: Billing and Traffic tables page 50 rows at a time.** Billing → Usage and Bills, and Traffic → By school, School Health and a school's users list now have Previous/Next and a "Showing X–Y of Z" line instead of one long list. Changing a search, filter, month or period goes back to page 1. (#400)
- **Usage tracking, service prices and limits.** Every school's WhatsApp messages, AI tokens and requests, emails and exports are now recorded once each, with daily totals, after the provider accepts. Platform Admin → Billing → Usage shows each school's month against its plan, with daily usage and per-school own prices in a drawer. Plans & Pricing → Service prices sets what each plan includes, the price per extra unit and the monthly limit, and the changes apply from next month. School admins and principals see this month's usage and estimated extra charges. Admins get one email at 80% and one at 100% of the included amount. WhatsApp now really sends through Meta when the platform number is configured, pauses at the monthly limit except for login and password messages, and stores no passwords or reset links in its log. A Meta delivery-status webhook is added at `/api/whatsapp/webhook`. Bills are created automatically on the 1st at 06:00 IST for the month before. They carry GST and accept part payments, and corrections land on the next bill. Overdue bills get a reminder every 7 days. Plans have monthly and yearly prices. A school can get an agreed price with a reason, a yearly term creates a plan bill, and the quick Renew carries the last deal forward. File uploads and API requests are counted, and emails are counted per school. Platform Admin → Traffic shows the busiest hours and links to Cloudflare Web Analytics for website visitors. School admins get their own Traffic page. (#358, #359)
- **School admin: Student List loads 50 students per page** with server-side search, status, grade and section filters. Totals and the grade/section options come from a small summary (`GET /api/students?summary=1`), so they stay accurate across pages. The plain `/api/students` read still returns the whole roster, which the fee screens rely on. (#352)
- **School admin sidebar:** larger, higher-contrast menu with focus rings, collapsible sections, menu search, recently-visited chips, a per-user "Arrange menu" order, and a distinct icon per item. (#353)
- **School admin: Staff and Student onboarding tabs open faster.** The onboarding panels now mount only when their sub-tab is first opened, instead of firing their requests as soon as the Staff or Students page loads. Student onboarding no longer downloads the whole student roster just to check roll numbers: `GET /api/students?rolls_only=1` returns only grade, section, roll number and status. (#348)
- **First-login "Set Your Password" screens (all 5 portals):** no longer ask for the current/temp password — the signed-in session already proves who you are, so a reused link, a double submit, or two tabs racing can no longer strand someone on a "Current password is incorrect" dead end with nowhere valid to type one. Just New Password + Confirm, with a live checklist (8+ characters, uppercase, lowercase, number, symbol) shared by every portal's screen (`app/components/PasswordStrengthChecklist.tsx`, rules in `lib/passwordPolicy.ts`). `lib/auth.ts`'s `validateNewPassword()` — already the one password rule behind every change-password and reset-password route — now also requires a symbol, so the client checklist and the server's real check can't drift apart. (#277)
- **Student & Parent portals — who teaches what, who to call:** each subject panel on Syllabus now shows a "Taught by …" chip (the class_subjects assignment, separate from the topics/coverage data the rest of that screen uses). Parent Overview gets a **Contact & Support** card — tap-to-call the class teacher and the school administration (`tel:` links) and the school's address, refetched whenever the selected child changes. New `GET /api/student/subjects` and `GET /api/parent/subjects` (session-scoped; a parent can only ever see a child linked to them). Ungated — like Overview/Profile, on every plan.
- **Authentication and portal hardening:** password changes now enforce the shared password policy and revoke other sessions; login/reset paths use consistent rate limiting and generic recovery responses; deactivated portal identities stop authorizing existing cookies; feature API gating fails closed through a per-school entitlement check; teacher access to student rosters is limited to assigned classes.
- **Staff Accounts:** the onboarding admin (the school's recovery login, the only account `/api/platform/schools/reset-password` recovers) is now marked `users.is_primary_admin` and can no longer be deactivated from Staff Accounts by any school administrator — the Deactivate button is hidden and shows a "Setup account" badge instead; the DELETE handler refuses it server-side (403) regardless of who asks. Follow-up to #245. (#247)
- **Security — backend authorization and tenant boundaries (#253):** every protected API now checks the caller on the server and takes the school from the session. Closed: unauthenticated notification create / mark-read (now session-derived, recipients must be in the caller's school), master-task writes and platform catalog/stats reads (platform admin only), textbook list/upload/delete (school from the session; `grade` validated before it becomes a folder name), `academic-year/current`, the per-id student/teacher change-password routes (own account only; a student with no password can no longer skip the check), and usage heartbeats (only the caller's own usage session). Students and parents can no longer list `/api/students` or `/api/teachers`. `/api/upload/sign` signs only for school staff and platform admins, into server-chosen folders (school logo fixed per school, expense bills under `expense-bills/school-{id}`); expense attachments must point at that folder. **Plan features are enforced on the API:** `proxy.ts` refuses a school's requests to a feature area it does not have (attendance, fees, expenses, announcements, feedback, calendar, exams, syllabus, library) with `403 FEATURE_DISABLED`, using the same rules as `schoolHasFeature` via the new `/api/internal/feature-denials`; the public feedback form also stops for a school without Feedback Management. The unused legacy `POST /api/parent/lookup` is removed. New `e2e/security-authz.spec.ts`.
- **Platform Admin:** fixed the school page's Student/Parent Portal Access toggles (and the AI Access precondition) defaulting to "on" whenever no override existed, even when the plan tier didn't actually grant the portal — they now fall back to what the plan grants, matching the school list and the real login check. (#251)
- **School Settings:** removed the Danger Zone tab (Export My Data / Request Account Closure) — Export My Data sent a manual request to WLYL support with up to a 2-business-day wait, now superseded by the instant Excel export on Settings → Plan; Request Account Closure had no replacement. `POST /api/school-admin/account-request` is gone. (#249)
- **Plan end date:** re-saving a plan or changing tier no longer silently renews it for a year; the term moves only on first activation, an expired plan, or an explicit Renew / end date by the platform admin. Status badges (active / expiring / grace / expired) in the school list and school page, dates and a banner for the school, reminder emails via new daily cron `/api/cron/plan-expiry`, end date (or No expiry) chosen when assigning a plan, and an optional **lock** after the grace period (behind `PLAN_EXPIRY_ENFORCED`, off by default): teachers, students and parents lose portal access (no fee payments either), school administrators can only export their data and request a renewal, everything else is refused; nothing is deleted and renewal restores access at once. Banner and daily login reminder for the school administrator. Renewal requests go to a new **Renewals** queue in Platform Admin, where the next plan and end date are set. New tables `plan_expiry_notices`, `plan_renewal_requests`. (#236)
- **Documentation rebuilt from the code:** per-feature dossiers, architecture, roles/plans and deck storyline in `docs/product/features/`; factbook and wiki corrected (per-exam report card exists, exam flow is class-teacher review + admin release, auth all Built, no Cashfree/WhatsApp panels in fee screens); stale docs removed (old handbook, testing guide, four feature READMEs, admin guide, syllabus integration plan, database ERD, four portal pages, task log rewritten).
- **Admin Student Leaderboard** deleted, and the unauthenticated `GET /api/students/{id}/rewards` route with it (#180). **Year-in-Review**, **Parent Engagement** and **Class Analytics** (with the Student Management performance tab) taken out of `dev` and preserved on their own feature branches (#181, #182, #183). The feature keys `leaderboard`, `year-review`, `parent-engagement` and `class-analytics` are gone from the Platform Admin feature config. Tables untouched.
- **Daily Briefing** (screen and `GET /api/admin/briefing`), **Student-Teacher Analysis** and the **Notification Center** page taken out of `dev` and preserved on their own branches (#188, #189, #190): none was linked from any menu. Feature keys `briefing`, `analysis`, `notifications` removed from the Platform Admin config. The header notification bell is unchanged.

### Removed
- **Display / TV kiosk** (`/display`) deleted permanently — its backend routes no longer existed. (#163)
- Taken out of `dev` and preserved on their own feature branches (each unreachable from any menu, calling API routes that do not exist): **Student Learning Hub & Daily Knowledge** (#164), **Rewards Marketplace** for students, parents and admin (#165), **Teacher Lesson Planner** (#166), **Teacher Class Performance** (#167), **Weekly Test** with its student and teacher screens and the weekly cron (#168). Their database tables are left as they are. `DOCS/openapi.json` no longer lists `/api/weekly-test` and `/api/cron/weekly-test`.

### Added
- **Timetable, full workflow** (feature branch `feature/175-timetable-full-workflow`): school schedule and templates, teacher availability, generate, conflicts / health / validation / teacher load, swap, manual edit, publish (circulate), and the teacher / student / parent views — restored from history and covered by 11 end-to-end tests. (#175)

### Fixed
- **Security:** the restored timetable routes (generate, circulate, swap, sync, conflicts, health, templates, schedule, availability, modes, versions) now require a school-admin login and check that every id belongs to the caller's school. Students, parents and teachers could previously change a school's timetable through `PUT/PATCH/DELETE /api/class-timetable`; that is now school staff only. (#175)

### Added
- **Push notifications — backend (FCM):** devices can now register for push. New `device_tokens` table and `POST` / `DELETE /api/devices` (owner taken from the session; teacher, student, parent and school-admin sessions); `notifications.push_sent_at` marks which notifications have been pushed. `lib/push.ts` sends over Firebase Cloud Messaging HTTP v1 (no `firebase-admin` dependency) and `dispatchPendingPushes()` pushes every unsent notification, called after the response by every route that creates notifications (exams, class broadcast, syllabus and fee nudges, write-off requests, `POST /api/notifications`) and, in bulk, by the exam, birthday and fee year-end crons; `/api/cron/push-dispatch` is the catch-all. Browser push stays off until `FIREBASE_SERVICE_ACCOUNT` is set. **Parent mobile app (`wlyl-parent-mobile`, Expo):** `POST`/`DELETE /api/parent/push/expo` (from #133) now keep the phone's Expo token in the same `device_tokens` table (platform `expo`), and the same dispatcher sends it through Expo's push service with the app's sound channel per notification type (exams, results, fees, absent, messages, birthday) and a screen the app can open. Expo needs no key on the server (`EXPO_ACCESS_TOKEN` only with Expo's enhanced push security), so these pushes go even without Firebase. Tokens Expo reports as no longer registered are deleted. Databases that ran #133's `expo_push_tokens` table have their tokens moved across. **Web:** the main notification bell offers "Turn on" for push on the device (`lib/pushClient.ts`, `public/firebase-messaging-sw.js`, new `firebase` dependency, `NEXT_PUBLIC_FIREBASE_*` env vars); the token is registered on enabling and on later visits, and removed on logout in all four portals. After sign-in the main bell also shows a small "Turn on notifications?" card (Allow / Not now): Allow opens the browser's own permission dialog, Not now hides the card for 7 days, and declining leaves the bell and 30-second refresh working as before. Browsers with no push service (embedded browsers, Brave with Google push off) get a plain explanation instead of a generic error. Hidden when Firebase is not configured or the browser cannot do push (including iPhones until the site is added to the Home Screen). Push to parents carries a deep link (`data.url`, e.g. `/exams/12` for a released result) for the installed parent app, `wlyl-parent-app`, an Android PWA that proxies to this API: its devices register through the same `/api/devices` with its own parent cookie.
- **Export Data** (#206): "Export & Reports" is rebuilt as one tab with 24 exports grouped as People, Academics, Attendance, Fees, Expenses, Calendar & notices and Backup — student / staff / parent lists, class rolls, classes and subjects, exam schedule and full results, syllabus progress, class history, attendance register / absentees / monthly summary / low-attendance, fee structure / ledger / defaulters / payments / day collection / waivers, expenses and summaries, holidays, announcement history, and a full-school backup workbook. Excel or CSV, filters per export, only the modules the school's plan includes, formula-safe cells, and a "Recent exports" log of who downloaded what. Report cards still print from their own tab.
- **Day register → Absentees** (#208): school admins see every student absent in the Morning (or Afternoon) on one page, class by class — with roll number, parent and phone, a Whole day / one-session tag, the classes that have not marked yet, and print / CSV. New `GET /api/attendance/absentees`.
- **Announcement Board workflow** (#205): festival, holiday and school templates that open as animated greeting cards for teachers, students and parents (Pongal, Diwali, Eid, Christmas, Republic Day and more) with a live preview before sending; target whole grades or single sections with a live "reaches N people" count; drafts and scheduling; pinning; acknowledgement ("I have read this"); optional Telugu / Hindi text; "seen by N of M" with the list of who has not; archive and deleted tabs with a full audit history. Readers get a notice centre (NEW marks, search, filters, pop-up for unseen greetings / urgent / action-needed notices). In-app only.
- **Year Rollover exceptions** (#201): before running the rollover, mark individual students to repeat the year or to be promoted into a different section. The class history records each student's outcome (promoted / repeated / moved / graduated). Bad exceptions are refused before anything changes.
- **Academic Calendar** (school admin): a month calendar with holidays, exams, events and meetings (date or range, "everyone" or "staff only"), weekly-off days, and clear warnings. Teachers, students and parents get a read-only **School Calendar** tab. A **holiday closes attendance** for its dates — the screens say why, the server refuses, and those dates are left out of every percentage. (#153)
- **Attendance session locking**: any teacher can mark any class, Morning or Afternoon; the first submit locks the session and other teachers see "Already marked by <name> at <time>" (no overwriting, including when two submit at the same moment). The marking teacher can correct it the same day; the school admin any time; teachers can "Report a mistake" to the admin. (#153)
- Admin Attendance page: **Today** panel (classes marked / not marked with the teacher to ask, holiday banner, "Mark today as a holiday", mistake reports); daily absentee list export. (#153)
- Parent and student apps: a colour-coded **attendance calendar** with month and year percentages, six-month trend and upcoming holidays (a parent sees only their own children, a student only themself). (#153)
- **Attendance dashboards for every role**: school admin *Overview* (KPIs, trend, class ranking, students needing attention, student search, drill-down school → class → student); class-teacher *My class* dashboard (student list with filters, weekday pattern, absent today); richer parent/student view (streak, chart). One colour/threshold rule everywhere (90% / 75%). (#153)
- `docs/ATTENDANCE.md`: the whole flow, rules, API, data model and how to test it.

### Fixed
- **Parent app sign-in through the proxy:** the cross-site guard on sign-in, sign-out and password routes (#262) rejected every login from the installed parent app (`wlyl-parent-app`), because that PWA proxies `/api/*` here, so its browser's origin never matches our host. The guard now lives in `lib/crossSite.ts` and trusts the origins listed in the new `TRUSTED_APP_ORIGINS` env var (exact origins, comma-separated) and nothing else; set it to the parent app's address wherever this version is deployed. Everything else is still refused.
- **API now runs in Mumbai (bom1), next to the database.** Functions were executing in Washington (iad1) while Supabase is in Mumbai, so every query crossed the world (~250 ms each) and parent-app screens took 6–15 s. `vercel.json` now pins `regions: ["bom1"]`. (#393)
- **Plan changes and staff seats** (#235): downgrading a school (for example Standard with 5 active staff → Basic, limit 2), or lowering a plan's staff limit, used to be silent — nothing warned the platform admin, nothing told the school, and the school just found out when an Add was refused. Now a change that would leave a school over its limit is refused until the platform admin confirms it, with the exact numbers (active accounts vs the new limit); the same confirmation lists the affected schools when a plan's limit is lowered for everyone. Nobody is ever switched off: the school keeps every account working but can't add or reactivate until it deactivates enough accounts or upgrades. Its administrators get an email and a banner in Settings → Staff Accounts. Deactivating first and then downgrading raises no warning; upgrading frees seats but never reactivates anyone by itself. Every plan change and limit change is now written to the platform audit log with the admin's email, the from/to plan and the seat numbers (the audit page listed "Changed Plan" but nothing was writing it). The plan endpoint also reports `active_staff` and `seats_over`, and the platform Feature Plans page now shows the server's reason when a limit is rejected instead of a bare "Failed to save".
- **Staff accounts hardening** (#234): `PUT/GET /api/schools/{id}/subscription` had no login check and `/api/` is public in the proxy, so anyone could read or change any school's plan (and with it the feature set and staff limit) by id — reading now needs the platform admin or that school's staff, changing needs the platform admin. Creating a staff account trusted the `school_id` in the request body, so any staff login could create a School Administrator inside another school; the school now always comes from the login, and only a School Administrator can add, deactivate or reactivate (a Vice Principal could previously invite a second administrator). Reactivating an account now needs a free seat (deactivate → add someone → reactivate used to go over the plan limit), seats are counted under a per-school lock so two simultaneous adds can't both take the last one, and the check no longer fails open on a database error. The last active School Administrator can't be deactivated, and a platform "reset password" now also reactivates the owner, so a locked-out school can be recovered. A blank ("unlimited") plan limit was reset to the default the next time the schema version changed, and unreadable values typed into the limit box were silently saved as unlimited; limits are now seeded only once, validated (whole number 1–1000 or blank), and saved together with the feature matrix so a failure is reported instead of swallowed. Deactivating an account now voids its unused invite/reset links, deactivated accounts no longer receive password-reset emails or accept reset links, and each create/deactivate/reactivate is recorded with who and when. Settings → Staff Accounts now loads the plan itself (the limit was only known after opening the Plan tab), shows the server's refusal instead of flipping the row anyway, hides actions from roles that can't use them, disables Reactivate when full, and a newly added account no longer shows a Reactivate button until reload. A deactivated email now gets a message pointing to Reactivate. Account-closure/export request emails escape the reason text.
- **Fee module financial-integrity audit fixes**: (1) approving an online payment no longer silently caps the ledger credit while marking the full receipt "completed" — if an offline collection already used up the bill's remaining room, approval is now rejected until the overlap is reconciled, so receipts and the ledger can't drift apart and a later cancellation can't wipe out an unrelated payment; (2) admin payment/waiver creation now verifies the ledger actually belongs to the submitted student, not just the school; (3) correcting a waiver now checks it against *all* other active waivers on the same bill, not just payments, so a correction can no longer push the combined waived total past the bill amount; (4) that same correction now locks the waiver row, closing a race where two concurrent corrections could both apply and corrupt the ledger's waiver total; (5) editing a bill's amount now checks it against payments **and** waivers combined, and locks the row, so a bill can no longer be cut below what's already covered; (6) deleting a ledger entry is now blocked whenever *any* payment or waiver history exists for it (including cancelled/revoked/pending rows), not just the current running totals — those rows were being cascade-deleted along with the bill; (7) carrying a balance forward a second time (e.g. after reopening a closed year and cancelling a payment) now adds to the existing carried-forward bill instead of overwriting it; (8) year-end apply now locks the ledger rows it's closing out, so a payment collected mid-run can no longer leave year-end carrying forward or writing off a stale balance; (9) a parent paying several bills at once no longer double-allocates to a bill that already has a payment awaiting verification; (10) resubmitting a day's cash reconciliation now recalculates every total (not just the actual-cash difference), so the saved record can't go stale after more collections come in; (11) online payment submission and approval no longer risk timing out on Vercel's single-connection pool by requesting a second connection while already holding the only one. **Follow-up review found the first pass incomplete in four places, now also fixed:** the pool-deadlock fix (11) missed `requireFeeAccess`'s own session-validation query — every fee route that calls it after already holding a connection (payment verify/cancel, waiver correct/revoke, ledger edit) could still self-deadlock on Vercel; a payment cancellation could still race a concurrent year-end close and resurrect debt in an already-closed year (the closed-year check ran before the transaction's row lock, so it could act on stale state); carrying a balance forward only checked that the destination year *exists*, not that it's still open, so a reopened source year's dues could be carried into an already-closed destination year; and two of the five new regression tests (`WVCOR-101`, `DAYCLOSE-101`) built their test bill for the wrong grade (9 instead of studentC's actual grade 8) and used `if (!entry) return` with no assertion on the setup calls, so they could pass without exercising anything — all five now assert every setup response and fail loudly if the target bill doesn't exist. **A third review found four more gaps, now also fixed:** the same missing-`client` pool-deadlock pattern was still present in category update/delete, category-assignments and structure amendments (fixed the same way, `requireFeeAccess(id, client)`); an explicit year-end **close** doesn't lock any ledger row (it only writes an aggregate), so the earlier row-lock fix only serialized cancellation against year-end *apply*, not against a plain *close* — payment cancellation, payment/waiver creation, waiver correction/revocation and ledger edit/delete now all take the same `pg_advisory_xact_lock` (`lockYearClose`) year-end itself uses, before re-checking closed-year state; carrying a balance forward locked only the *source* year, leaving a gap where the *destination* year could be closed between the check and the insert — now locks both; and the five new regression tests asserted `structRes.status` as 200 (the endpoint actually returns 201) and built their bills in `AY`, which is closed and structure-locked by the point in the suite where these tests run (an earlier `/api/fees/generate` call auto-locks the plan, and `YE-010` closes the year with no later reopen) — all five now use `AY_NEXT` (created for the carry-forward tests, never locked or closed) and assert 201. **A fourth review found three more gaps:** structure amendments, variable-fee assignments and bill generation still checked closure without holding `lockYearClose` (only the row-locking routes had been converted) — all three now take it, in the same "year lock first" order as everything else; the newly-added locks introduced an ordering inconsistency of their own — payment verification and waiver correction locked their own row *before* the year, while cancellation and waiver revocation locked the year *before* their row, so a concurrent approve-vs-cancel or correct-vs-revoke on the same payment/waiver could deadlock (Postgres safely aborts one side, but it's a needless retry) — every route now takes `lockYearClose` first, consistently; and switching the five regression tests to the shared `AY_NEXT` only moved the shared-state problem onto itself (the first test's own `/api/fees/generate` call auto-locks `AY_NEXT` for every test after it, and filtering to just these five tests via `--grep` skips `YE-004`, which is what creates `AY_NEXT` at all) — each of the five now creates and uses its own dedicated academic year (`testYear(1)`–`testYear(5)`, year labels far in the future), making them fully independent of `AY`, `AY_NEXT`, `YE-004`, and each other. **A fifth review found one more gap:** bill generation read the year's fee structures and variable assignments (the actual amounts it bills) via the autocommit pool *before* acquiring `lockYearClose`, not after — so a fee-structure amendment that committed in that window was silently ignored, generating bills at the pre-amendment amount while reporting success. All three reads (structures, variable-category assignments, the student list) now happen inside the transaction, through the locked connection, after `lockYearClose` — the same fix already applied to every other mutating fee route in the earlier rounds, just missed here because this route reads billing data before it writes it, which the earlier passes didn't specifically check for.
- **Fee module audit, wider scope (broader source review beyond the original 11 findings)**: a student or teacher session could read or submit a payment against ANY same-school student's fees via `/api/parent/fees` — the route only checked the parent-link relationship when the role was literally `parent`, letting the other two roles (neither of which has any such link to check) straight through; it's now parent-only, matching its only real caller. Bill generation's grade-resync path floored a resynced amount against `amount_paid` alone, the same class of bug already fixed elsewhere for payments/waivers, letting a heavily-waived bill's amount_due drop below what's already covered. The ledger-amount PATCH accepted the literal string `"NaN"` — every `<=`/`<` comparison against it evaluates to false, so it sailed past every guard into the database, and Postgres's own `>= 0` CHECK constraint doesn't exclude the special numeric value NaN either (it sorts above every finite number); both now explicitly reject it, and require two-decimal precision. A variable-fee reduction's overpay check kept only the LAST of several monthly ledger rows sharing a `student:category` key (a stale `Map` collision), so a category billed across multiple periods could be reduced below what one of those periods had already collected. Removing a variable-fee assignment could delete a ledger row — and, through it, cascade-delete linked payment/waiver history — without checking for that history first, the same gap already closed on the direct ledger-delete route. Duplicate-student cleanup's "already has this bill" check compared a column to itself (an unaliased self-join subquery resolved to its own inner scope, not the outer row being updated), making it a tautology that blocked the ENTIRE remap once the kept record had any ledger row at all — payments/waivers got their `student_id` reassigned regardless, but the ledger rows those very payments depended on (via `ledger_id`, `ON DELETE CASCADE`) were left behind and destroyed when the duplicate was deleted; cleanup now correlates the check correctly and refuses to delete a duplicate that still has any real financial history attached. A passout bill's status wasn't recalculated when more debt was added to an already-settled one, hiding a real balance from the passout list's outstanding-only filter. Year-end's carried/write-off counters were replaced by each apply batch instead of accumulating, so a second partial batch could zero out an earlier one's totals. Two `document.write`-based print paths (the admin audit/student report, and the parent receipt) interpolated stored names/reasons/references into raw HTML unescaped; both now escape every text field. Day-close's saved totals and receipt count/range came from two separate autocommit reads that could straddle an intervening payment; now one query, one snapshot. The passbook timeline double-counted every amendment (using the bill's current, already-amended amount as the base, then separately replaying each historical delta on top); it now reconstructs the original amount first. A category report's discretionary-waiver fallback couldn't distinguish "the query failed" from "this category legitimately has none," so a carry-only category reported its whole carried-forward total as a discretionary waiver that was never granted. The parent portal's fee summary counted waivers from every year while every other figure on the same screen was scoped to the one selected year. The parent-side single-bill payment form never sent the structured transaction reference the multi-bill form did. And the parent receipt printout showed only the ONE allocation row that was clicked as if it were the whole receipt, even though several allocations can share one receipt number — it now groups and totals every completed allocation under that receipt.
- **UI gaps from the fixes above**: two of them added new information to an API response that the screen calling it was silently dropping. Duplicate-student cleanup (F09) can now finish "successfully" while still skipping individual duplicates that have real financial history — the Students → Duplicates panel only ever showed a full-request error banner, with no way to see a partial skip; it now shows a result banner naming each skipped student and why. Removing a variable-fee assignment (F08-A) can now leave a bill in place instead of deleting it, when payment/waiver history exists — the Fee Plan/Setup screen's save confirmation only reported `upserted`/`ledgerUpdated` counts; it now also reports how many removals were skipped for that reason.
- **Announcement Board security** (#203): publishing, editing and deleting notices required no login and no school check — anyone could post to or delete any school's notices. Now only that school's own admin / principal / vice principal can (or a platform admin). The author name comes from the signed-in user, and input is validated (lengths, dates, enums).
- Announcement expiry is judged in India time (a notice expiring today stays up until midnight IST). The board can now edit a notice and remove its expiry, and asks before deleting.
- **Security:** any logged-in user (students and parents included) could read every class's attendance and write attendance for any class as any teacher; a parent could read any child's records; the calendar, admin briefing, overview and export routes had no login or school check; one attendance route was open to SQL injection. Identity now comes only from the signed login and every route is scoped to the caller's school. (#153)
- Admin, teacher, parent and student screens each computed attendance % differently (morning only, late counted as absent, late as half…). They now share one rule, so the same child shows the same numbers everywhere. (#153)
- Admin "today" used UTC, showing yesterday between 00:00 and 05:30 IST. (#153)
- Offline attendance replays that the server refuses (already marked, holiday) are shown with the reason instead of retrying forever. (#153)
- Absence emails now go through the standard sender, after the response, with names HTML-escaped. (#153)

### Changed
- **Year Rollover is now the one central place** to move the whole school to the next academic year (#199). It is blocked until Fee Management → Year-End is closed (popup on screen, `409 FEES_NOT_CLOSED` on the server; schools without Fee Management are not gated). Fee Year-End no longer creates academic years or has its own "Start Year Rollover" action (`POST /api/fees/year-rollover` removed), and a fee year cannot be reopened once rolled over. After a school's first year, the active year can only change through Year Rollover; creating or switching years now needs a school-admin login.
- Year Rollover keeps class roll numbers (it used to fail on the unique roll-number index when, for example, grade 9 roll 1 moved into grade 10 roll 1). The old roll number is stored in the class history; graduated students' roll numbers are cleared; students whose number is already taken in the new class are reported.
- Attendance percentage everywhere = (present + late) ÷ marked sessions; holidays and weekly-off days are excluded; unmarked days are gaps, not absences. (#153)
- Schools now have a weekly-off setting (default Sunday). (#153)

### Changed
- School staff (school admin, principal, vice principal) now sign in with **their own email + password**. The School ID is no longer a login credential; `POST /api/auth/login` takes `{ email, password }`. Every school must be created with an admin email, and older owner accounts without one are backfilled from the school's contact email. (#145)
- School staff sessions are now tracked server-side (`user_sessions`): logout, deactivation, password reset and logging in as someone else in the same browser all end the session immediately on the server, not just in the browser. Sessions end after 20 minutes without activity or 12 hours in total, and the cookie is dropped when the browser closes (was a 7-day cookie). (#145)
- Adding a staff member now emails a one-time set-password link valid for 48 hours instead of a temporary password; "Resend Credentials" became "Resend Invite Link" and voids earlier links. (#145)
- The login page no longer offers "You're still signed in as ... / Continue to Dashboard". It always requires a password and instead shows the **last-used account** (name + email) on that browser; clicking it asks only for the password. Authenticated school-admin pages are sent with `Cache-Control: no-store`. (#145)
- Platform "Reset Password" for a school now resets only the school's owner account (the onboarding admin) instead of every `school_admin` in the school, so other admins added later keep their own passwords. (#145)
- `DOCS/openapi.json` regenerated from the route handlers: all 247 paths and 362 operations, grouped into 9 sections and 43 subcategories, each with parameters, request body, responses, accepted sessions, in-handler checks, server-side feature flag and source file. (#131)
- `/api-docs` now uses Scalar instead of Swagger UI: a sidebar of 9 sections and 43 subcategories, coloured badges showing who can call each route, Inter and JetBrains Mono fonts, and a Test Request panel. Scalar telemetry, Ask AI and MCP export are turned off. (#131)
- `GET /api/openapi` and `/api-docs` stay public (no sign-in), by product decision. The wildcard `Access-Control-Allow-Origin: *` header was removed, so other sites can't read the spec from a browser. (#131)

### Fixed
- `GET /api/openapi` read `docs/openapi.json` at runtime while the file lives in `DOCS/`, so it failed on Vercel's case-sensitive filesystem. The spec is now imported at build time. (#131)
- `/api-docs` rendered a blank page: Swagger's StandaloneLayout was used without the DownloadUrl plugin and threw before the spec was fetched. Replaced by the Scalar viewer above. (#131)

### Added
- Daily Supabase → Cloudflare R2 backup: Vercel Cron (`02:30 UTC`) → `POST /api/cron/backup` streams every public table row-by-row through gzip into an R2 multipart upload (`db/supabase-<ts>.jsonl.gz` + `db/latest.json`) so memory stays flat regardless of DB size; retains the newest 14 backups (paginated listing + batched deletes). (#NN)
- Non-destructive restore: `POST /api/restore` re-inserts only rows missing from the live DB (matched by primary key) via `INSERT ... ON CONFLICT DO NOTHING`; supports `dryRun`; never updates/deletes/truncates. Tables without a primary key are skipped and reported. (#NN)
