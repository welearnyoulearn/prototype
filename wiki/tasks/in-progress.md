# In Progress

Move an entry to [completed.md](completed.md) when it ships. Add new entries at the top.

---

### AI tutor add-on (#697)
**Type:** Feature
**Portals:** Parent, Student, Platform Admin
**Branch:** `feature/697-ai-addon` (built on `feature/696-whatsapp-credits`)
**Started:** 2027-01-02
**Summary:** A parent buys the AI tutor for one child; WLYL sets the price, length and the question cap per day, week or month. See [ai-tutor-addon.md](../features/ai-tutor-addon.md).
**Progress:**
- [x] Tables, settings, Cashfree links, tutor cap, parent and platform screens, docs, unit tests
- [ ] Review and merge after #696; switch on Cashfree links on WLYL's account

### WhatsApp credits (#696)
**Type:** Feature
**Portals:** School Admin, Platform Admin
**Branch:** `feature/696-whatsapp-credits`
**Started:** 2027-01-02
**Summary:** Schools recharge WhatsApp credits from WLYL and spend them on Meta-approved templates; WLYL sets the prices and keeps the library. See [whatsapp-messaging.md](../features/whatsapp-messaging.md).
**Progress:**
- [x] Credits, recharge, templates, sending, refunds, platform screen, docs, unit tests
- [ ] Review and merge; set the WhatsApp keys; send the starter templates to Meta

### Class Timetable: reliable swap and undo
**Type:** Bug fix
**Portals:** School Admin
**Branch:** `feature/670-timetable-swap-undo`
**Started:** 2026-12-27
**Summary:** What the timetable screen shows after a swap or an undo is always what is saved (#670). See [timetable-workflow.md](../features/timetable-workflow.md).
**Progress:**
- [x] Swap and undo, blocked periods, tests, docs
- [ ] Review and merge

### Cashfree payments, one place at a time (#650, #652, #657)
**Type:** Feature
**Portals:** Platform Admin, School Admin, Parent
**Branch:** `feature/650-cashfree-bill-pay-links`, then `feature/652-cashfree-school-fees`, then `feature/657-cashfree-quote-pay` (each built on the one before)
**Started:** 2026-12-25
**Summary:** Connect WLYL's Cashfree account: first WLYL's bills to schools (pay link + QR, bill marks itself paid), then school fees, then sales quotes. See [platform-admin.md](../features/platform-admin.md).
**Progress:**
- [x] Step 1: pay links and QR on school bills, sandbox only
- [ ] Review, PR, merge; set the Cashfree keys; switch on live payments
- [x] Step 2: school fees into each school's own Cashfree account, guided setup in Fee Plan, test mode (#652, see [online-payments.md](../features/online-payments.md))
- [ ] Set ENCRYPTION_KEY; later CASHFREE_SCHOOL_LIVE=true for schools' live keys
- [x] Step 3: sales quotes: the school pays the first payment when it accepts the quote, test mode (#657, see [sales-portal.md](../features/sales-portal.md))

### Customized quiz
**Type:** Feature
**Portals:** Student
**Branch:** `feature/custom-quiz`
**Started:** 2026-12-26
**Summary:** Under the Daily quiz a student picks subjects and chapters and practises every question the bank has for them, with answers and explanations on finishing. Private to that student. See [daily-quiz.md](../features/daily-quiz.md).
**Progress:**
- [x] Tables, API, student screens, tests, docs
- [ ] Review and merge

### Class Timetable: school isolation and who can edit
**Type:** Feature, security
**Portals:** School Admin, Teacher, Student, Parent
**Branch:** `feature/669-timetable-school-isolation`
**Started:** 2026-12-27
**Summary:** Each person sees and changes only what they should, enforced by the server (#669). See [timetable-workflow.md](../features/timetable-workflow.md).
**Progress:**
- [x] School isolation, roles, viewing rules, checked input, tests, docs
- [ ] Review and merge

### Daily Quiz: how to earn points note
**Type:** Feature change
**Portals:** Student
**Branch:** `feature/daily-quiz-points-note`
**Started:** 2026-12-26
**Summary:** A short note in the Daily Quiz results on how reward points are earned. See [daily-quiz.md](../features/daily-quiz.md).
**Progress:**
- [x] Note, tests, docs
- [ ] Review and merge

### Weekly Test: own result at once, ranks on Wednesday
**Type:** Feature change
**Portals:** Student, Parent
**Branch:** `feature/weekly-test-instant-results`
**Started:** 2026-12-26
**Summary:** Own score and right answers on finishing, class ranking on Wednesday 7 AM. See [weekly-test.md](../features/weekly-test.md).
**Progress:**
- [x] Server, screens, notices, tests, docs
- [ ] Review and merge

### Class Circle leaderboard
**Type:** Feature
**Portals:** Student
**Branch:** `feature/class-circle-leaderboard`
**Started:** 2026-12-26
**Summary:** In Class Circle, a student sees their own class ranked by all reward points earned in any feature. Reads the existing points ledger; no award changes. See [student-portal.md](../features/student-portal.md).
**Progress:**
- [x] Totals, API, screen, tests, docs
- [ ] Review and merge

### Rewards Marketplace (pilot) (#486)
**Type:** Feature
**Portals:** Student, Parent, School Admin, Platform Admin
**Branch:** `feature/486-school-store` (the November branch moved onto dev)
**Summary:** Students and parents spend points (one balance with the quiz and newspaper) on cheap stationery; WLYL ships one parcel per school per month; the school admin hands items out. OFF at every tier.
**Progress:**
- [x] Catalog, ordering, monthly run, Sent, Parcel arrived, Collected, Can't deliver, order alert email, four screens
- [x] Tests: service, ledger and end to end (`e2e/newspaper-rewards.spec.ts`)
- [ ] Review and merge
- [ ] Real supplier prices; `REWARDS_ALERT_EMAIL` in production

### Student portal: Infi and celebrations (#642)
**Type:** Feature
**Portals:** Student (website)
**Branch:** `claude/funny-hopper-hyp1oe`
**Started:** 2026-12-25
**Summary:** Step 1 of making the student side more fun; it only adds. Infi, the app's owl, joins the home, sign-in, loading and empty screens, and real wins are celebrated. See [student-portal.md](../features/student-portal.md).
**Progress:**
- [x] Infi, celebrations, tests, docs
- [x] Step 2: home sky and daily hello, quiz reactions, streak flame, sticker album, podium
- [x] Step 3: plainer pages, syllabus map, attendance stars, games, newspaper, library
- [x] Step 5: festival days on the home page, outfits for Infi
- [ ] Review, PR, merge
- [ ] Next steps: the same ideas in the app; festival themes and outfits

### Weekly Test & Class Ranking
**Type:** Feature
**Portals:** Student, Parent
**Branch:** `feature/weekly-test`
**Started:** 2026-12-23
**Summary:** One 30-question test per class per week with a Wednesday class ranking and history. See [weekly-test.md](../features/weekly-test.md).
**Progress:**
- [x] Questions, timetable, student screens, ranking, history, tests, docs
- [x] Parent page, home card and notices
- [ ] Review, PR, merge
- [ ] Switch on for a pilot school

### Sales portal (#597)
**Type:** Feature
**Portals:** Platform Admin
**Branch:** `feature/597-sales-portal` (on top of `feature/594-wlyl-teams`)
**Started:** 2026-12-23
**Summary:** Quotes, discount approval, onboarding from a won quote, sales kit and quote settings in Platform Admin; new sales manager role. Replaces wlyl-quotes. Doc: `wiki/features/sales-portal.md`.
**Progress:**
- [x] Roles, price rules, APIs, screens, tests, docs
- [ ] Review, PR, merge after #595
- [ ] Add the deck, leaflet, posters, playbook and videos to the kit
- [ ] Move saved quotes from wlyl-quotes, then retire it

### WLYL teams: roles and workspaces (#594)
**Type:** Feature
**Portals:** Platform Admin
**Branch:** `feature/594-wlyl-teams`
**Started:** 2026-12-22
**Summary:** A role for every WLYL staff member, checked by every platform API; a workspace per team; Team screen; ticket teams, owners and pass-up. Plan and later phases: `DOCS/WLYL-TEAMS-PLAN.md`.
**Progress:**
- [x] Roles, permission checks, Team screen, ticket ownership, tests, docs
- [ ] Review, PR, merge
- [ ] Founders give each existing admin the right role

### Help Centre (#590)
**Type:** Feature
**Portals:** Public (`/help`), School Admin, Teacher, Student, Parent, Platform Admin, three mobile apps
**Branch:** `feature/590-help-centre`
**Started:** 2026-12-19
**Summary:** Public as-you-type search over step-by-step guides for every role and app, an AI Ask box answered only from the guides, "Was this helpful?", a top / no-result search report, and a Platform Admin editor. Per-screen ❓ button, tours and Telugu/Hindi come later.
**Progress:**
- [x] Tables, seed guides, search, public pages, admin editor, API docs, tests
- [x] WLYL Help tab, help chat, support tickets, ticket desk, 109 guides
- [ ] Help screens in the Parent, Teacher and Student apps (their own repos, `feature/wlyl-help`)
- [ ] Review, PR, merge
- [ ] Team adds screenshots and videos to the seed guides

### Student memory games (#582)
**Type:** Feature
**Portals:** Student
**Branch:** `feature/582-student-games`
**Started:** 2026-12-10
**Summary:** Five memory games with personal bests and a daily play. OFF at every tier.
**Progress:**
- [x] Backend: feature key, table, catalog, API, unit tests
- [x] Game screens: list, game page (web + app skin, embed), five games, nav + dashboard tile, e2e
- [ ] Review, PR, merge

### Student Search (#538)
**Type:** Feature
**Portals:** Student, Parent
**Branch:** `feature/538-wikipedia-languages` (first build: `feature/538-student-search`)
**Started:** 2026-11-25
**Summary:** One search box (Google results plus maths, word meaning and Wikipedia cards) with parent consent and a 30-day search history. OFF at every tier; not cleared for real students.
**Progress:**
- [x] Feature key (OFF), tables, safety checks, student screen, parent consent and history
- [x] Unit and database tests; checked in both portals on a local database
- [ ] Compliance blockers in `wiki/features/student-search.md`
- [ ] Review and merge

### Daily Newspaper (pilot) (#484)
**Type:** Feature
**Portals:** Student, Platform Admin
**Branch:** `feature/484-newspaper-rewards-marketplace` (PR #485); the Rewards Marketplace is a separate PR
**Summary:** A short, real, fact-checked newspaper every morning (all seven days) for grades 6-10, with one question; points go into the same balance as the Daily Quiz. OFF at every tier.
**Progress:**
- [x] Feature key (OFF), tables, points helper, grade bands
- [x] Feed fetch, filter, writer, blind checker, fallback, 04:00 build and 07:00 reminder, student screen, Today dial task, Platform Admin Pull page
- [x] Tests: unit, database and end to end (`e2e/newspaper.spec.ts`)
- [x] One band for grades 6-10 instead of three; confirmed both jobs run every day
- [ ] Review and merge
- [ ] Live dry run with a working GROQ_API_KEY (the local key returned 401 on 2026-11-04) and the real feeds; set CRON_SECRET in production

### Teacher–Student Chat (#556)
**Type:** Feature
**Portals:** School Admin, Teacher, Student, Parent
**Branch:** `feature/558-teacher-chat`
**Started:** 2026-11-28
**Summary:** A student asks a teacher any doubt in a chat with delivery ticks; parents read along. Key `teacher-chat` (OFF).
**Progress:**
- [x] Phase 1 (#558): chat, parent view, school review, safety controls
- [x] Browser tests (`e2e/teacher-chat.spec.ts`)
- [ ] Review and merge
- [x] Phase 2 (#559): hours, online status, parent alerts, saved replies, escalation, reply report
- [x] Teacher list, separate sessions, mute, quiz hand-off (#575)
- [ ] Reviews before real students (#557) · staging load test

### Daily Quiz + Student Doubts (#430)
**Type:** Feature (epic)
**Portals:** School Admin, Teacher, Student, Parent
**Branch:** `feature/431-learning-feature-keys` (P0)
**Started:** 2026-10-27
**Summary:** Daily MCQ quiz per class from covered topics (bank prepared once), class leaderboard, parent summaries; wrong answers become tracked doubts that only the student can mark clarified, escalated after 2 working days. Plan: issues #431–#438.
**Progress:**
- [x] Issues created (#430 epic, #431–#438)
- [x] P0 #431: feature keys `daily-quiz` / `student-doubts` (OFF), Learning category, docs (PR #439)
- [x] P1 #432 question bank: Platform Admin → Question Bank (Claude batch + Groq check, review, publish), teacher Quiz Questions view, student report endpoint (`feature/432-quiz-question-bank`)
- [x] P2 #433 daily quiz: posting per class, student + parent quiz screens, answers after the close, late for 7 days, ready/reminder/results notices, Platform Admin → Daily Quiz settings (`feature/433-daily-quiz`)
- [x] P3 #434 points ledger, working-day streak, badges, weekly leaderboard, parent view + weekly report, School Admin report (`feature/434-quiz-points-leaderboard`)
- [x] P4 #435 doubts: Ask WLYL AI → Ask Teacher, teacher Doubts (misconceptions, covered in class, replies), proof question, points + WLYL Stars, parent timeline, School Admin report (`feature/435-student-doubts`)
- [x] #444 questions made at syllabus import (8 per topic, auto-published), subject language, schools' own topics, daily topic = completed since the last quiz else revision (`feature/444-quiz-questions-at-import`)
- [ ] Next: P5 #436 SLA · P6 #437 insights · P7 #438 AI hook

### Student AI tutor — RAG over board textbooks (#407)
**Type:** Feature
**Branch:** `feature/407-student-rag-tutor`
**Portals:** Student (AI Hub, AI Pro tier)
**Summary:** Students ask questions in AI Hub and get answers (via OmniRoute: `ddgw/claude-haiku-4-5` → `ddgw/gpt-5.4-mini` fallback) grounded in their board + grade textbooks/handbooks (`master_subject_materials`, PDFs in R2), cited by book and page. Chats saved to `ai_chat_sessions` (parent-visible). 60 questions/student/IST day.
**Progress:**
- [x] pgvector + `material_chunks`; `scripts/index-materials.ts` (R2 → pages → chunks → embeddings); dry run on 2 PDFs OK
- [x] Hybrid retrieval (vector + keyword, RRF) in `lib/rag/retrieve.ts`
- [x] `/api/student/tutor` (NDJSON stream) and `StudentTutorChat` in the AI Pro branch of AI Hub
- [x] Tutor LLM via OmniRoute with ordered key × model fallback (`lib/tutor.ts`); Anthropic SDK removed
- [x] Embeddings optional — keyword-only retrieval and NULL-embedding indexing when `EMBEDDINGS_*` is unset (schema v58)
- [x] Embeddings via Cloudflare Workers AI `@cf/baai/bge-m3` (1024 dims), superseding Gemini; fail-fast on the daily quota (`EmbeddingQuotaError`), resumable index script
- [x] Garbled legacy-font text filtered in the chunker (`dropLegacyFontWords`, `wordShare`)
- [x] Full index run and embeddings backfilled; `material_chunks` recreated and re-indexed after the 2026-10-24 drop
- [x] OmniRoute gateway verified locally (`ddgw/claude-haiku-4-5` → `ddgw/gpt-5.4-mini`)
- [ ] `OMNIROUTE_BASE_URL` / `OMNIROUTE_API_KEYS` (and `EMBEDDINGS_*`) in the deploy env
- [ ] Run `e2e/student-tutor.spec.ts` against a non-production DB
- [ ] Open the PR
- [ ] Set `schools.board` for schools (231 of 234 are NULL → those schools get no retrieval unless they have subscribed subjects)

### Push notifications via Firebase (FCM)
**Type:** Feature
**Branch:** `feature/fcm-push-backend` (no GitHub issue yet — branch to be renamed with the issue number)
**Summary:** Push for the web app and the parent app. Backend done: `device_tokens`, `/api/devices`, `lib/push.ts` sender and dispatcher, `/api/cron/push-dispatch`.
**Progress:**
- [x] device_tokens table, push_sent_at outbox column, register/unregister endpoints
- [x] FCM sender and dispatcher; wired into `POST /api/notifications`
- [x] Call `dispatchPendingPushes()` / `drainPendingPushes()` from every notification-creating route and cron
- [x] Web: `firebase-messaging-sw.js`, "Turn on" prompt in NotificationBell, token registered on enable/visit and removed on logout (all four portals). Needs a real Firebase project to test end to end.
- [x] Parent mobile app (Expo, #133): `/api/parent/push/expo` on `device_tokens`, Expo sender in the same dispatcher
- [x] Teacher mobile app (Expo): `/api/teacher/push/expo`, teacher deep links (`teacherAppLink`); devices removed when the school deactivates / removes / re-emails a teacher
- [x] Student mobile app (Expo, #552): `/api/student/push/expo`, student deep links (`studentAppLink`); devices removed on deactivation, credential/password reset and Student Portal Access off; long-lived student mobile session
- [ ] `FIREBASE_SERVICE_ACCOUNT` in Vercel; real-phone test of the mobile app on a development or Play build
### Usage credits & real WhatsApp sending (#358, #359)
**Type:** Feature
**Portals:** Platform Admin, School Admin
**Branch:** `feature/358-usage-credits-whatsapp`
**Summary:** 1 credit = 1 WhatsApp message Meta accepts. Usage is metered per school per calendar month; extra messages beyond the plan are billed on a monthly bill the platform admin closes; sending pauses at a per-school monthly limit. `lib/whatsapp.ts` sends for real through the Meta Cloud API when the platform credentials are set, with a delivery-status webhook.
**Progress:**
- [x] Usage tracking for every school (`lib/usage.ts`): WhatsApp, AI tokens/requests, emails, exports; daily totals; no double counting
- [x] Service prices per plan (apply from next month), per-school own prices, monthly limits, 80%/100% emails
- [x] Real send + `/api/whatsapp/webhook`; login/password messages never blocked by the limit
- [x] Platform Admin → Billing (Usage tab, school drawer) and Plans & Pricing → Service prices on real data; School Admin usage on real data
- [x] Bills: automatic run on the 1st (06:00 IST cron, safe to repeat), part payments, adjustments on the next bill, overdue reminders every 7 days, GST 18%
- [x] Plan prices (monthly/yearly), agreed price + reason per school, plan bills on term start/renewal, mid-term upgrade charged for remaining days, downgrades start at renewal
- [x] File uploads (feedback voice, study materials, expense bills) and API requests counted; emails counted per school
- [x] Traffic: busiest hours, Cloudflare Web Analytics on public pages, school admin's own traffic page
- [ ] Not counted yet: school logo and platform curriculum uploads (their screens don't send the file size)
- [ ] Hosting off Vercel Hobby before the first school is charged (needs an account decision, see the platform handoff)
- [ ] Meta business verification + template approval (team, outside code)

### Product documentation dossiers (this branch)
**Type:** Docs
**Summary:** One deep, code-verified dossier per feature (product brief, end-to-end flow, business rules, developer reference, pitch kit) plus platform architecture, roles/plans and a deck storyline, in `docs/product/features/`. Old, stale docs were removed; the factbook and wiki summaries were corrected against the code.
**Progress:**
- [x] 19 feature dossiers + Teacher and Platform Admin portal dossiers
- [x] Architecture, roles/access/plans, deck storyline
- [x] Stale docs removed; factbook, wiki, tasks refreshed
- [ ] Founder fills the `[TBD – founder]` items (traction, pricing, funding, team)

### UI overhaul — shared portal design layer
**Type:** Feature (UI)
**Portals:** all five
**Status:** Uncommitted on `dev` (`app/portal.css`, `components/portal/`, restyled Overview/dashboards, `components/ui/*`).
**Tracker:** [`UI_PROGRESS.md`](../../UI_PROGRESS.md)
