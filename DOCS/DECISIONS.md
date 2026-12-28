# Architecture Decision Records

Non-obvious technical decisions and their reasoning for the WLYL School prototype.

<!-- 
## YYYY-MM-DD — Decision title

**Context:** What situation prompted this decision?
**Decision:** What was decided and why?
**Alternatives considered:** What else was evaluated?
**Consequences:** What trade-offs come with this decision?
-->

## 2026-12-27 — Timetable: `academics` edits, `portal` publishes (#669)

**Context:** The Academic Coordinator should be able to edit the timetable and teachers should not. Who else may publish was still open.

**Decision:** Looking and editing need the existing `academics` permission; publishing needs `portal`. Teachers, students and parents only read.

**Alternatives considered:** A new timetable permission (one more thing to keep in step, with the same people in it today); letting the coordinator publish now (easy to add later, awkward to take away).

**Consequences:** Letting the coordinator publish later is a change to two rules in `lib/school/apiAccess.ts`, one option in `lib/timetableAuth.ts` and the button. A school's own choice about what teachers may change comes with the school settings.

## 2026-12-27 — The timetable returns under a new switch, `class-timetable` (#175)

**Context:** The timetable was removed from `dev` in #176, but databases kept the old `timetable` plan rows, which are ON for Standard and Premium.

**Decision:** Bring it back under a new key, `class-timetable`, seeded OFF at every tier and enforced by the server. Restore only what the workflow needs, not the shortcuts on other screens.

**Alternatives considered:** Reusing `timetable` and forcing its rows to OFF (a school's own override could still switch it on); keeping the work on its branch until it is finished (it fell 197 commits behind in three months).

**Consequences:** The work can merge in small steps without any school seeing it. The old `timetable` rows stay unused. This replaces the 2026-09-21 decision to keep the timetable on its own branch.

## 2026-12-24 — Network failures are handled once, around fetch (#628)

**Context:** About 240 saves and many more loads each handled failures their own way, or not at all: endless spinners, empty screens, database text, people sent to the login page.

**Decision:** Wrap `window.fetch` for our own `/api/` calls before the app starts. Loads (GET) are retried twice and wait while offline. Saves are never repeated automatically, because a payment or message could go twice; a lost save comes back as a normal failed reply (503, `code: 'NETWORK'`) so each screen's existing failure path runs, plus one toast. Only 401 or 404 on "who am I" leads to sign-in.

**Alternatives considered:** A new client function used by every screen (hundreds of edits, and new code would forget it); a data library such as TanStack Query (rewrites every screen); queueing all saves offline (conflicts and double payments; only attendance is queued).

**Consequences:** New screens get this without doing anything, but must still check `res.ok` on a save (`saveFailed()` shows the reason) and use `readJson` for loads. The portals still need internet to open. Bars pinned to the bottom use `bottom: var(--connection-bar, 0px)`.

## 2026-12-23 — Accountant, receptionist and academic coordinator, enforced by area (#626)

**Context:** Schools wanted logins for the fee desk, the front office and the academic coordinator without handing them the whole portal. Kowsik approved the three roles as drafted.

**Decision:** The permission table gains day-to-day areas (`students.edit`, `teachers.edit`, `academics`, `fees.collect`, `fees.manage`, `fees.waive`, `fees.reports`, `expenses`, `notices`, `export`). The school admin, principal and vice principal have all of them, so nothing changes for them. Accountant: fee collection, fee reports, expenses. Receptionist: students, fee collection, notices. Academic coordinator: academics. `lib/school/apiAccess.ts` maps each API path and method to an area. Looking is open to every school role unless a rule says otherwise (expenses and reports are closed); a change with no rule needs `portal`, which the new roles don't have, so an unlisted route stays closed to them. `proxy.ts` answers 403 from the cookie's role, and the staff session check repeats it with the database role using a path that the proxy stamps on every request (overwriting any browser value; the matcher now covers every `/api` path). A role change signs the person out, so the two always agree.

**Consequences:** A new school route is closed to the newer roles until it is added to the list. Buttons inside a screen are not yet hidden per role; the server refuses them with a clear message. Vice principals keep waivers, as they had them before.

## 2026-12-23 — School audit trail as a wrapper on named routes (#624)

**Context:** Schools could not see who edited a student, changed marks after results went out, corrected attendance or reset a login.

**Decision:** `school_audit_log` holds one line per successful change. Routes opt in with `auditedSchool(handler)`; `lib/school/auditPath.ts` lists which method and path is which action, so a route that is not listed is never recorded by accident. The actor is the school staff member, teacher or WLYL staff member whose session made the change (the page decides when a browser holds several logins). Marks saved on a released exam are flagged. The school admin and the principal read it under Tools → Activity log (`audit` permission).

**Consequences:** Adding a route to the trail is one line in the list and one wrapper. Fee waivers and payments keep their own records. Retention is not set yet; it belongs with the retention jobs in phase 5.

## 2026-12-23 — One permission table for school staff, role read on every request (#622)

**Context:** The school portal checked roles with copied lists in about 20 places, and took the role from the sign-in cookie, so a change of role waited for the next sign-in. Settings and re-sending staff invites were hidden in the menu but allowed by the server.

**Decision:** `lib/school/roles.ts` holds the school roles and their permissions, like `lib/staff/roles.ts` does for WLYL staff. Server checks (`schoolCan`, `requireSchoolPermission`) and the portal menu (`permissions` from `/api/auth/me`) read the same table. Today's three roles are mapped as they behaved; the session takes the role and school from `users` on every request.

**Consequences:** New school roles (accountant, front office, coordinator) become rows in one table. Someone whose account is no longer a school role is signed out at their next request.

## 2026-12-23 — Two-step sign-in for WLYL staff with authenticator apps (#620)

**Context.** Platform Admin can change every school's plan, data and staff and was protected by a password alone.

**Decision.** Standard time-based codes (RFC 6238, 6 digits, 30 seconds), so any authenticator app works and nothing is sent by SMS or email. The code is written in `lib/staff/totp.ts` with `node:crypto` instead of adding a package. Secrets are stored AES-256-GCM encrypted with a key derived from `JWT_SECRET`; recovery codes as SHA-256 hashes. A code's time step is saved when it is used, and a recovery code is removed, in the same UPDATE, so neither works twice. The password step returns a 5-minute ticket for the code step instead of a session. It is opt-in per person, and `PLATFORM_REQUIRE_TWO_STEP=true` makes it compulsory by refusing the session in `getPlatformSession()` except for the setup screen.

**Consequences.** Rotating `JWT_SECRET` means everyone sets it up again. Someone who loses both phone and recovery codes needs a manager to send a new sign-in link from Team, which clears it. School portals and the apps are not covered yet.

## 2026-12-23 — Every Platform Admin change is audited by one wrapper (#618)

**Context.** Only about a third of the Platform write routes wrote to `platform_audit_log`, each by hand. With nine staff roles, changes to the syllabus, quiz bank, help guides, tickets, renewals and feature overrides could not be traced to a person, and sign-ins were not recorded.

**Decision.** `audited(handler)` wraps POST/PUT/PATCH/DELETE on every Platform route that does not already write its own line. After a response under 400 it records the staff member, `<method> <path with :id>`, the first numeric id and the status. Hand-written lines stay where they exist, so nothing is logged twice. Platform sign-ins write `sign_in` with the IP and browser.

**Consequences.** New Platform write routes must use `audited()` or call `auditStaff()` themselves. The generic lines say what was touched, not the before and after values; routes that need that keep a detailed line. The audit write never changes the response.

## 2026-12-23 — Backups encrypted in the app with AES-256-GCM, key opt-in (#616)

**Context:** Daily backups hold every table, personal data and password hashes, as plain gzip in R2. R2's own at-rest encryption does not help if the R2 keys or a file leak.

**Decision:** `lib/backupCrypto.ts` wraps the gzip stream as `WLYLENC1 | IV | AES-256-GCM ciphertext | tag` when `BACKUP_ENCRYPTION_KEY` (32 bytes) is set. Restore checks the marker, so plain and encrypted files both work. A malformed key fails the backup instead of writing it plain. The object name stays `.jsonl.gz` so the key check, `latest.json` and pruning are unchanged.

**Alternatives considered:** Age or GPG public-key encryption (stronger split: the server could not read old backups; rejected for now, it needs a tool to restore outside the app); R2 server-side encryption with a customer key (rejected: the key travels with every request from the same server, so a leak of the server leaks both); key required from day one (rejected: would stop backups on deploy until the key is set).

**Consequences:** Losing the key makes the encrypted backups unreadable, so it must be kept outside Vercel. Rotating the key means old backups need the old key until they age out of the 14 kept.

## 2026-12-23 — Expense bills as authenticated Cloudinary files behind a checked route (#614)

**Context:** Bills were public Cloudinary uploads. Anyone with a link could open a school's bills, which can show vendor bank details and GST numbers.

**Decision:** `/api/upload/sign` signs `type: authenticated` for the `expense-bills` purpose. The expense screen opens a bill through `GET /api/expenses/attachments/{id}`, which runs `requireFeeAccess` for the expense's school and redirects to `cloudinary.utils.private_download_url` with a 10-minute `expires_at`. The stored `file_url` keeps the secure URL Cloudinary returned; `lib/expenseBills.ts` turns it back into public id and format.

**Alternatives considered:** Signed delivery URLs (`sign_url`) with no expiry (rejected: a leaked link works forever); Cloudinary token-based access (rejected: a paid add-on); converting old bills now (deferred: needs the Admin API per file and a check that nothing else links to them).

**Consequences:** Bills uploaded before this change stay public until converted. A new place that shows bills must link to the route, not to `file_url`.

## 2026-12-23 — Verify the database certificate when configured; reset tokens digest-only (#612)

**Context:** The pool connected with `rejectUnauthorized: false` (encrypted, but anyone in the network path could pose as the database), and reset-token lookups still matched a plaintext token from before tokens were hashed.

**Decision:** Opt-in `PG_CA_CERT`: when set, TLS uses that CA with `rejectUnauthorized: true`; unset keeps today's behaviour so a deploy can't break the database connection. Reset-token lookups match only the SHA-256 digest; every insert already stores the digest, and plaintext rows expired long ago.

**Alternatives considered:** Verifying always with a bundled Supabase CA (rejected: a wrong or rotated CA would take every portal down on deploy; set it per environment and check first).

**Consequences:** Set `PG_CA_CERT` on wlyl-dev first, confirm the app connects, then on production.

## 2026-12-23 — Phones sign out after 90 unused days; login limits per device, network and account (#610)

**Context:** Mobile sessions had no idle limit (50 years), so a lost or handed-down phone kept a child's or teacher's data open indefinitely. The login limiter counted 8 attempts per address and per account: a school on one connection was locked out by 8 typos, anyone could lock an account with 8 wrong tries, and a success cleared the address counter (a reset an attacker with one valid account could use).

**Decision:** Mobile idle limit 90 days, sliding (each request moves it), cap still 50 years; a family that opens the app once a quarter never sees it. Limiter: a device+account counter at the old limit, plus looser per-address (100) and per-account (30) counters; success clears device+account only. `STRICT_LIMIT` keeps the old rule for the one-off setup secret.

**Alternatives considered:** A hard 90-day cap (rejected: logs out daily users, which the "stay signed in like a chat app" decision for #424/#552 rules out); CAPTCHA after N failures (needs a third-party widget in three apps; later).

**Consequences:** Supersedes the "stays signed in for life" trade-off in the #424 and teacher-app entries. A "sign out of all my devices" button for parents, teachers and students is still to come.

## 2026-12-23 — Browser security headers on every response (#608)

**Context:** No response set framing, sniffing, referrer or permissions headers, so any site could frame the portals and ids in URLs leaked through the Referer.

**Decision:** `next.config.mjs` `headers()` adds `X-Frame-Options: SAMEORIGIN`, a CSP of only `frame-ancestors 'self'; object-src 'none'; base-uri 'self'`, `nosniff`, `strict-origin-when-cross-origin`, a Permissions-Policy that keeps camera, microphone (feedback voice notes), location and payment for our own pages and turns off USB, serial, Bluetooth and ad topics, and HSTS; `X-Powered-By` is off. Framing is `self`, not `none`, because the textbook viewer frames our own PDFs.

**Alternatives considered:** A full script/style/connect CSP now (rejected: it needs an inventory of every third-party script, Cloudinary, YouTube and fonts, and a wrong list blanks pages; do it later in report-only mode first).

**Consequences:** Another site can no longer show WLYL in a frame. A future feature that needs a new browser permission must be added to the Permissions-Policy.

## 2026-12-23 — Platform Admin only on its own host (#605)

**Context:** Platform Admin can act on every school, but it signed in and worked on www, admin and every Vercel preview URL alike; the admin subdomain was only a redirect.

**Decision:** An opt-in `PLATFORM_ADMIN_HOST`. When set, the login route refuses a platform account on any other host (after the password check, so it doesn't reveal which emails are platform accounts), `proxy.ts` returns 404 for `/api/platform/*` and redirects Platform Admin pages to that host, and `getPlatformSession()` returns null elsewhere. The platform cookie is host-only, so it is never sent to www in the first place; the session check covers cookies issued before the change.

**Alternatives considered:** Hard-coding `admin.` in the host check (breaks dev and preview, and `admin.` is a prefix anyone can put on a look-alike domain); a separate deployment for Platform Admin (more to run for the same result).

**Consequences:** Dev keeps working with the variable unset. Production needs `PLATFORM_ADMIN_HOST=admin.welearnyoulearn.com` in the `prototype` Vercel project; until then nothing changes.

## 2026-12-23 — Every scheduled job fails closed; restore has its own secret (#603)

**Context:** Some cron routes skipped their check when `CRON_SECRET` was unset ("open in local dev"), so a deploy that lost the variable left billing, notification purges and digests callable by anyone. Restore writes to the live database but shared the daily jobs' secret and read any key in the backup bucket.

**Decision:** All jobs use `lib/cronAuth.ts`: no secret means 503, a wrong header means 401, and the header is compared with `timingSafeEqual`. Restore uses `RESTORE_SECRET`, falling back to `CRON_SECRET` with a logged warning until it is set, and accepts only keys matching `db/supabase-<time>.jsonl.gz` (also checked on the `latest.json` pointer).

**Alternatives considered:** Requiring `RESTORE_SECRET` at once (rejected: restore would stop working on deploy until someone sets it, and it's the tool you need in an emergency); leaving local dev open (rejected: the same code runs in preview and production).

**Consequences:** Running a job locally now needs `CRON_SECRET` in `.env.local`. Once `RESTORE_SECRET` is set in Vercel the fallback can be removed.

## 2026-12-23 — Supabase's public API roles get no table access (#599)

**Context:** Supabase grants `anon` and `authenticated` full rights on every `public` table by default, and RLS was off everywhere, so the publishable key could read and write every row through `/rest/v1`. WLYL never uses the Data API: the web app talks to Postgres through `lib/db.ts`, and the apps call the website.

**Decision:** `ensureSecurityLockdown()` in `lib/db.ts` revokes every `anon`/`authenticated` privilege on the tables and sequences the app's role owns, and removes them from the schema's default privileges, once per database (marker `security_lockdown_v1` in `app_bootstrap_state`). It is separate from `SCHEMA_VERSION`, so open PRs that bump the version can't skip it, and it logs instead of throwing.

**Alternatives considered:** Enabling RLS with no policies on every table (also blocks the API, but depends on the app's role owning every table to keep bypassing RLS; can be added later); changing grants by hand in the Supabase dashboard (not repeatable across dev, qa and prod).

**Consequences:** Any future feature that wants the Supabase Data API or Realtime must add explicit grants and RLS policies for that table. Supabase's advisor will still list "RLS disabled" until RLS is turned on.

## 2026-12-22 — One Platform Admin with staff roles, not a website per team (#594)

**Context:** Every WLYL login could do everything. The company is adding sales, onboarding, support, finance and content teams with managers above them.

**Decision:** Keep one system. `users.role` stays `platform_admin` for all WLYL staff and `users.platform_role` says which team; `lib/staff/roles.ts` maps each role to permissions. `requirePlatformAdmin(permission)` makes the permission a required argument, so a new route cannot forget it, and the role is read from the database on every request rather than from the sign-in token. Existing admins became founders, so nobody lost access.

**Alternatives considered:** a separate app or address per team now (rejected: the teams share the same schools, and every copy needs its own sign-in and switch-off); permissions editable on a screen (deferred: nine fixed roles are easier to check and test); new values in `users.role` (rejected: 'platform_admin' is checked in the Edge proxy and in many queries).

**Consequences:** Changing what a role may do is a code change. Staff are not yet limited to their own schools. An admin row written without `platform_role` can do nothing until a founder gives it a role.

## 2026-12-19 — Help Centre: guides in the database, searched in the browser (#590)

**Context:** Schools, teachers and parents keep asking how to do routine things; a new hire must be able to own the answers.

**Decision:** Guides live in `help_guides` and are edited in Platform Admin (screenshots through the existing Cloudinary signed upload), so no developer or deploy is needed to change one. `/help` is public. All published guides are sent with the page and searched in the browser with a small word matcher plus a per-guide *keywords* field (the plain words people type), so results appear on every keystroke with no server round-trip; a search is logged only after a 1.5 s pause. An Ask button (not every keystroke) sends the question and only the three best-matching guides to the existing `completeOnce` helper, which must answer from them or say `NO_ANSWER`; anything else falls back to the search results, so the page works with AI off.

**Alternatives considered:** Markdown files in the repo (every edit needs a developer); Postgres full-text search per keystroke (more moving parts for a few dozen guides); an AI call on every keystroke (cost, and a public endpoint), or sending all guides to the AI (cost grows with guides; search already picks the relevant ones).

**Consequences:** Searching in the browser is fine to a few hundred guides; past that, move search to Postgres FTS. Seed guides are inserted once per slug and never overwrite an edit.

## 2026-10-27 — AI tutor metered as questions (limit) and tokens (cost) (#441)

**Context:** The student AI tutor only logged its tokens. We need a per-school monthly limit and to know what each school costs us.

**Decision:** Two meters in the existing usage system. `tutor.question` is billable and carries the limit (10,000 a month per school by default, blocked at the cap, no extra charge), because schools think in questions. `tutor.tokens` is track-only and carries our cost (₹0.013 per 1,000 tokens: Claude Haiku at $0.10 in / $0.50 out per million, ~3,000 in + 400 out per question, ₹88/$), since what we pay varies with each question's length. Both are recorded once an answer is produced, including when the student stops it midway.

**Alternatives considered:** Reusing `ai.tokens` (rejected: it meters the Groq helpers with a token-based plan limit, a number schools can't reason about); one question meter with a flat cost (rejected: hides long syllabus answers and the rewrite call).

**Consequences:** The per-student daily limit (60) stays alongside the school limit. Query-rewrite tokens spent on a question that then fails are not recorded. Billing → Usage shows a per-school "Our cost" over every meter with a cost.


## 2026-10-20 — Student tutor RAG: pgvector in Supabase, OpenAI-compatible embeddings, Claude Haiku 5.5

**Context:** #407 needs answers grounded in 93 board textbook/handbook PDFs (~4.2 GB in R2). Existing `textbook_chunks` was keyword-only and empty.
**Decision:** Chunks + 1024-dim embeddings live in a new `material_chunks` table (pgvector HNSW + `simple` tsvector) next to the rest of the data, indexed offline by `scripts/index-materials.ts`. Retrieval fuses vector and keyword results (RRF), scoped by board + grade (+ subject, falling back to the whole grade). Embeddings go through any OpenAI-compatible `/embeddings` endpoint (default model `@cf/baai/bge-m3`, multilingual) so the provider (OmniRoute, Cloudflare Workers AI) is config, not code. Answers come from Claude Haiku 5.5, streamed, excerpts in the user turn, stable cached system prompt.
**Consequences:** No separate vector DB to run. Changing the embedding model to a non-1024-dim one needs a migration and full re-index. Scanned PDFs (no text layer) get `index_error` and are skipped — OCR is out of scope.
**Amended 2026-10-21:** There is no direct Anthropic key, so the tutor LLM goes through OmniRoute's OpenAI-compatible `/chat/completions` with an ordered key × model fallback (`OMNIROUTE_API_KEYS` × `TUTOR_MODELS`, default ddgw Claude Haiku 4.5 → GPT-5.4 mini); a route fails over on network error, non-2xx or an empty stream, but never once text has streamed. These models reject a system message, so the system prompt is folded into the first user turn (no prompt caching). Embeddings are optional: OmniRoute has no embedding model yet, so `material_chunks.embedding` is nullable and retrieval is keyword-only until an embedding provider is configured and the materials are re-indexed with `--force`.
**Amended 2026-10-21 (embeddings):** Embeddings come from Gemini `gemini-embedding-001` at 1024 dims (Matryoshka truncation via the `dimensions` param) through its OpenAI-compatible endpoint; 429s are retried (honouring `Retry-After`, else 60 s). Keyword-only chunks are backfilled by re-running the index script (no `--force` needed).
**Amended 2026-10-24:** Embeddings are now Cloudflare Workers AI `@cf/baai/bge-m3` (1024 dims, multilingual) through its OpenAI-compatible endpoint (`EMBEDDINGS_BASE_URL` / `EMBEDDINGS_API_KEY` / `EMBEDDINGS_MODEL`), superseding the Gemini `gemini-embedding-001` amendment; the code default in `lib/rag/embeddings.ts` is `@cf/baai/bge-m3`. The tutor LLM goes through the remote OmniRoute gateway (`OMNIROUTE_BASE_URL` ending in `/v1`, `OMNIROUTE_API_KEYS`); default models `ddgw/claude-haiku-4-5` then `ddgw/gpt-5.4-mini`, both verified working. The chunker (`lib/rag/chunk.ts`) filters garbled text from legacy non-Unicode-font PDFs: it drops tokens containing legacy-font characters (`dropLegacyFontWords`) and skips any chunk whose real-word share is below 0.5 (`wordShare`). On a Cloudflare 429 code 4006 ("daily free allocation") embeddings throw `EmbeddingQuotaError` at once and `scripts/index-materials.ts` stops the run; re-running resumes. The free tier is 10,000 neurons/day — enough for live student questions (one short embedding each), but a full re-index of all books may need two days or the $5/month Workers Paid plan.

## 2026-11-01 — Rewards Marketplace: WLYL-run, monthly, points only (#486)

**Context:** The founder wants children to spend points from the newspaper and the quiz on simple stationery, to keep them motivated, without WLYL investing much or running heavy operations. An earlier marketplace (preserved branch #170) was removed from `dev`: separate coins, client-supplied ids and an unauthenticated delivery endpoint.

**Decision:** WLYL owns one catalog and supplies the items; orders close monthly; one parcel per school; the school admin taps "Parcel arrived" and ticks children "Collected". Families only ever see points. Spending is a negative row in the same `student_points` ledger (own unique index `uq_student_points_market`, per-student advisory lock), so there is one balance. Cost control: 500 points per child per month, cheap items only, buy exactly what was ordered. Tracking is counts of orders. Feature key `rewards-marketplace`, seeded OFF.

**Alternatives considered:** a separate marketplace currency; per-school catalogs bought by the school; full inventory, receipt reconciliation and an exceptions queue (parked until more than about 5 schools).

**Consequences:** The quiz leaderboard counts only quiz actions, so spending never moves a rank. Item costs are placeholders until real supplier quotes.


## 2026-11-01 — Daily Newspaper: real stories only, one points ledger, a Platform-Admin feature

**Context:** The founder wants a short daily newspaper that gets students reading every day and asks one question, with points, at little running cost. The Daily Quiz also awards points. An earlier Daily Knowledge screen (preserved branch #169) was removed from `dev` as unreachable and AI-only.

**Decision:**
- **Real stories, never AI-only.** Notes are written only from allow-listed feed text and accepted only if a blind second model call finds no unsupported claim and reaches the same answer; otherwise a one-note fallback from the reviewed topic bank. Nothing unchecked is published.
- **One points ledger.** Newspaper points are rows in `student_points`, the same balance as the quiz, with their own partial unique index (`uq_student_points_news`) so each award is paid once; the quiz's index is untouched. Spending points (the Rewards Marketplace) is a separate PR.
- **A Platform-Admin feature key** (`daily-newspaper`), seeded OFF and switched on per pilot school. This reverses the 2026-09 note that Learning Hub / Daily Knowledge "is not a Platform-Admin feature", which was written for a feature with no pilot.

**Alternatives considered:** AI-written news (rejected: invents "latest" facts); a separate newspaper currency (rejected: two balances confuse children).

**Consequences:** One Groq model writes and checks (a different-vendor checker would be stronger). Editions are global per grade band, not per school.

**Amended 2026-11-04:** One band for grades 6-10 (`6-10`) instead of three (3-5, 6-8, 9-10); grades below 6 and 11-12 get no newspaper. One edition a day means a third of the model calls. The writer aims at the youngest reader (age 11) and the checker judges suitability for them. The `grade_band` column and the list in `lib/newspaperBands.ts` are kept so a band can be added later; a database made with the three bands keeps its old editions (the check constraint is re-added `NOT VALID`).

## 2026-10-18 — Push notifications go through an outbox and FCM HTTP v1, not firebase-admin

**Context:** Notifications are rows in `notifications`, written by raw `INSERT`s in about 19 route files, and the web bell polls every 30 seconds. We want pushes to the web app and the separate parent app through Firebase Cloud Messaging.
**Decision:** Keep `notifications` as the source of truth and treat push as a delivery step. `notifications.push_sent_at` is NULL until a notification has been pushed; `dispatchPendingPushes()` (lib/push.ts) claims unsent rows with `FOR UPDATE SKIP LOCKED`, stamps them, looks up `device_tokens` for the recipient and sends. Any route can call it from `after()`, and `/api/cron/push-dispatch` covers the rest, so existing insert sites keep their `INSERT`s and only gain one `after()` line (routes use `dispatchPendingPushes()`, bulk crons use `drainPendingPushes()`). FCM is called over its HTTP v1 REST API with a service-account JWT signed by `jose`, which is already a dependency. Rows older than 24 hours are stamped without sending, and existing rows are stamped when the column is added, so rollout never replays old notifications.
**Web client:** the page uses the Firebase JS SDK (`firebase/messaging`, loaded lazily) only to obtain the FCM token; the service worker does not load it and just shows the Web Push message FCM delivers. It is registered under its own scope, `/firebase-cloud-messaging-push-scope`, because `/sw-attendance.js` already owns `/` and a scope holds one worker. A visible tab gets the message by `postMessage` (the bell refreshes) instead of a system notification.
**Parent app:** `wlyl-parent-app` is a Next.js PWA installed on Android that proxies `/api/*` to this platform (not React Native), so it registers FCM tokens through the same `/api/devices`, with the parent cookie it already has. Push data for parents includes `url`, an app route chosen by `lib/pushLinks.ts` from the notification type and `data.exam_id`; the app owns its routes, so the mapping is in one place and falls back to `/notifications`.
**Parent mobile app (Expo):** `wlyl-parent-mobile` is a React Native / Expo app that already registers Expo push tokens and expects `/api/parent/push/expo` (#133). Rather than run #133's separate table and per-route calls next to the Firebase outbox, its Expo client (`lib/expoPush.ts`) is a second sender inside the same dispatcher: Expo tokens live in `device_tokens` with platform `expo`, and the sound channel comes from the notification type (`pushKindFor`). The app keeps its credentials in EAS (its own Firebase project), so the server needs no key for these and the app needed no change.
**Alternatives considered:** `firebase-admin` (large for a serverless cold start, and one more dependency to patch); sending push inside every `INSERT` site (easy to miss one, and a push failure could break the request); a Postgres trigger (cannot call FCM).
**Consequences:** Delivery is at-most-once: a notification is stamped before it is sent, so a crash mid-send loses it rather than duplicating it. Vercel Hobby cron is daily, so `/api/cron/push-dispatch` is not in `vercel.json`; a new route that inserts into `notifications` must add the `after()` call or its notifications wait for the next dispatch.

## 2026-10-18 — The cross-site guard trusts the parent app by an explicit origin list

**Context:** Sign-in, sign-out and password routes refuse a browser request whose `Origin` host differs from ours (#262), which stops login CSRF. The installed parent app, `wlyl-parent-app`, is a PWA that rewrites `/api/*` to this platform so the parent cookie stays first-party. Its browser sends the PWA's origin, the proxied request arrives with our host, and so every parent sign-in was refused with 403 once #262 reached an environment the app talks to.
**Decision:** The check moved to `lib/crossSite.ts` (dependency-free, so `proxy.ts` can still run on the Edge) and now allows an `Origin` that exactly matches an entry of `TRUSTED_APP_ORIGINS`. Anything else behaves as before. With the variable unset nothing is trusted.
**Alternatives considered:** dropping the guard for parent routes (reopens login CSRF for parents); having the app strip `Origin` and `Sec-Fetch-*` before proxying (hides the problem and defeats the guard for every route); wildcard or suffix matching (a look-alike subdomain would pass).
**Consequences:** Each deployment must set `TRUSTED_APP_ORIGINS` to the parent app's address (and `http://localhost:3002` for local work). Moving the app to a new domain needs a config change here first.
## 2026-10-09 — Usage is recorded per service in one place, priced per plan by month (#358)

**Context:** Paid services (WhatsApp, AI, email, exports) had no usage record, so nothing could be limited or billed, and the old `plan_pricing` columns only knew about WhatsApp.

**Decision:** `lib/usage.ts` is the only writer: `recordUsage()` after the provider accepts (idempotency key per provider id, daily totals in `usage_daily`), `checkAllowance()` before costly actions. Services live in `usage_meters`; prices in `usage_prices` keyed by plan and `effective_month`, so a price edit always lands on next month and a month's price never changes once it starts. A school's own price (`school_usage_overrides`) wins field by field and applies at once. Open questions in the platform handoff were answered with their recommended options: WhatsApp and AI charged, AI per 1,000 tokens, exact paisa rounding, login/password WhatsApp messages exempt from the limit, usage visible to school admin and principal only, our provider cost never shown to schools.

**Alternatives considered:** one shared credit for all services (rejected: unclear on bills); snapshotting prices into each billing cycle (not needed while prices are already versioned by month).

**Consequences:** a new paid service is a `usage_meters` row plus one `recordUsage()` call at its shared helper. `recordUsage()` takes its own pool connection, so call it after the caller's transaction commits. Metering failures are logged and never block the action (checkAllowance fails open).

## 2026-09-28 — Plan features are enforced centrally in proxy.ts (#253)

**Context:** Plan features only hid navigation tabs. Of roughly 95 feature API routes, only the fee and portal-access ones called `schoolHasFeature`, so a school on a lower plan could use any feature by calling its API directly. Adding a check to every handler would be easy to forget on the next new route.

**Decision:** `proxy.ts` maps protected API areas to canonical feature keys and refuses a school-side session's request when its school lacks that feature (`403 FEATURE_DISABLED`). It resolves one school/feature pair through `/api/internal/feature-entitlement`, backed by `schoolHasFeature`, and caches the answer for 15 seconds. The gate fails closed when entitlement cannot be verified. Requests without a valid school session are left to route authentication; Platform Admin bypasses school plan gating.

**Consequences:** a new API area for a plan feature must be added to `FEATURE_API_PREFIXES`. Screens that embed another feature's data (class management's attendance strip, the teacher class view's exams/syllabus) show empty when that feature is off, which matches the hidden tab.

## 2026-09-21 — One central Year Rollover, gated by fee year-end (#199)

**Context:** Fee Year-End could create the next academic year and switch the current year on its own ("Start Year Rollover"), while the Year Rollover tab promoted students. The two did not know about each other, so a school could end up on the new year with students not promoted, and the year could be created or switched from three places.

**Decision:** Year Rollover is the only place the next year is created and made current. It requires the fee year-end to be closed (server 409 + popup). Fee Year-End keeps money decisions only (carry / write off / passout / leave open, then close). The target year is always the label after the current one, so carried dues and promoted students land in the same year. A rolled-over fee year cannot be reopened.

**Consequences:** the one-shot fee rollover route is removed. Schools that already ran the old fee rollover have the new year current with students not yet promoted — they must finish that year's fee year-end and then run Year Rollover. Roll numbers are freed and re-applied during promotion (old value kept in `student_class_history`).

## 2026-09-21 — Timetable lives only on its own feature branch (#175, #176)

**Context:** The timetable's generation, conflict, publish and availability backend had been stripped from `dev` while the screens stayed, so the feature could not work; and the routes in git history had no sign-in checks.

**Decision:** Build the full end-to-end workflow on `feature/175-timetable-full-workflow` (restored backend, new `lib/timetableAuth.ts` guard, 11 end-to-end tests) and remove every timetable screen, route and the `timetable` feature key from `dev`. Tables stay. Letting a teacher schedule their own periods in the class view is a known follow-up on the branch.

**Consequences:** `dev` no longer offers timetables; substitute-duty panels went with them (Emergency Cover was already removed). Merge the branch back when the workflow is signed off.

## 2026-09-21 — Clean dev down to features that work end to end (#163–#168)

**Context:** After an earlier "stripped for production" commit removed many API routes, `dev` still carried screens for features whose backend no longer existed (Display kiosk, Learning Hub, Daily Knowledge, Marketplace, Lesson Planner, Class Performance, Weekly Test). None was reachable from a menu, and calling them returned 404. They confused the docs, the API spec and the product story.

**Decision:** Delete the Display kiosk for good. Move each of the other five to its own preserved feature branch (same pattern as #136–#140: `EXTRACTION-N.md` plan + draft PR) and remove it from `dev`. Learning Hub/Daily Knowledge and the Marketplace are student-independent, so they are **not** Platform-Admin features; Lesson Planner, Class Performance and Weekly Test each become their **own** Platform-Admin feature key when they return. Database tables are never dropped.

**Consequences:** `dev` has fewer half-features; the rewards points/badges/streak data and `GET /api/students/{id}/rewards` stay for the admin's student panel. Screens for other features that still call missing routes (timetable generation, leaderboard, year review, parent engagement, class-analytics panels) are tracked in KNOWN_ISSUES.

## 2026-09-21 — Analytics leftovers leave dev (#180–#183)

**Context:** Four school-admin analytics screens (Student Leaderboard, Year-in-Review, Parent Engagement, Class Analytics) and the Student Management performance tab had no working backend on `dev`; three of the screens were not linked from any menu. The Leaderboard's points mostly came from features already removed.

**Decision:** Delete the Leaderboard. Preserve Year-in-Review, Parent Engagement and Class Analytics + the performance tab on their own branches (#184–#186) and remove them from `dev`; rebuild each later as its own PR. Parent Engagement is the smallest to restore; Class Analytics should be redesigned around exam data and the shared attendance rules, reusing the Student 360 profile.

**Consequences:** the four feature keys leave the Platform Admin config. The unauthenticated rewards route was deleted with the only screen that used it.

## 2026-09-21 — Platform Admin config lists only reachable features (#188–#190)

**Context:** three features (Daily Briefing, Student-Teacher Analysis, Notification Center) were switchable in Platform Admin but had no menu entry, so enabling them showed nothing.

**Decision:** remove them from `dev` (each preserved on its own branch) and keep the feature config in step with what a school admin can actually open. A feature is added to `lib/features.ts` when it is implemented and reachable.

**Consequences:** 20 features remain in the config. The attendance end-to-end checks that read the briefing route now use the overview route, which carries the same holiday and attendance facts.

## 2026-11-18 — Teacher mobile app keeps teachers signed in, like the parent app

**Context:** The teacher mobile app (wlyl-teacher-mobile) is used many times a day. With the 20-minute idle timeout teachers had to type their password almost every time they opened it.
**Decision:** Apply the parent app's mobile session policy (#424) to teacher logins that send `x-wlyl-client: mobile`: a persistent cookie and a long-lived `portal_sessions` row. The web teacher portal keeps 20 min idle / 12 h. To keep a long-lived phone from outliving access, a teacher's sessions and push devices are removed on deactivation, removal, credential reset and login-email change, and on password change/reset as before.
**Trade-off:** A lost, unlocked phone stays signed in until the teacher changes their password or the school deactivates/resets the account — the same trade-off already accepted for parents.

## 2026-09-20 — Attendance: any teacher marks, first submit locks; holidays live in the Academic Calendar (#153)

**Context:** Attendance let any logged-in user (students and parents too) read and write any class, silently overwrote earlier records, and each portal computed its own percentage. The school calendar existed but nothing used it, so a holiday looked like a day nobody marked, and its routes had no authentication.

**Decision:** Every teacher can mark every class (schools rotate cover). The **first submit locks** a class + date + session through a unique key on `attendance_sessions`, so a second teacher — even one submitting at the same instant — is told who marked it and changes nothing. The marker may correct it the same day; the admin any time; others use "Report a mistake". **Holidays are the Academic Calendar's `holiday` entries** (plus a per-school weekly-off list): one source of truth that the calendar screens, the mark sheet, the server, the analytics and the parent/student calendars all read. All percentages come from one module: (present + late) ÷ marked sessions, holidays out, unmarked days are gaps. Identity comes only from the signed session; parents and students get their own narrow endpoints.

**Alternatives considered:** class-teacher-only marking (rejected: real schools rotate/cover); letting the last write win (rejected: silent data loss); a `holiday` flag on the attendance table (rejected: a holiday is a school fact, not a per-record one); per-class holidays and half-days (deferred); per-session vs per-day percentage (per-session chosen: simple to explain, works for one or two sessions a day).

**Consequences:** One extra table and a backfill (existing days count as already marked). A teacher's mistake on a locked session needs the admin — deliberate. A holiday added over marked days ignores those records while it exists and counts them again if it is deleted (the admin is warned both times). `attendance` plan feature still gates the parent/student tabs. Whole-school, whole-day holidays only. No LEAP integration (no public API).


## 2026-09-20 — Per-person school staff login with revocable server-side sessions (#145)

**Context:** School staff logged in with a shared School ID, so actions could not be tied to a person. Logout only cleared a cookie (a stateless 7-day JWT), a deactivated user kept access until the JWT expired, and the login page offered "Continue to Dashboard" for whoever last left a session open, letting the next person on a shared computer walk into that account without a password.

**Decision:** Email + password only, one account per person (all school staff roles keep identical access). A `user_sessions` row per login; the JWT carries its id (`sid`) and `getSession()` rejects revoked, idle (20 min) or expired (12 h) sessions and inactive users. The cookie is a browser-session cookie. Only real user activity extends the idle timer: API calls and a browser heartbeat do, background pollers (`getSession({ passive: true })`, e.g. the notification bell) do not. Invites use the existing `password_reset_tokens` table with a 48 h expiry rather than emailing a password. The login page remembers only name + email of the last account (localStorage) and always asks for the password.

**Alternatives considered:** Keep School ID login for the owner (rejected: shared credential, no attribution); per-role permissions (deferred: all roles have the same access today); NextAuth/DB sessions library (rejected: project rule is custom JWT, and one small table covers the need); opt-in "Remember me" (rejected by the product owner in favour of always showing the last-used account).

**Consequences:** One extra indexed query per authenticated school-admin API call. `proxy.ts` (Edge) can only check the JWT signature and presence of `sid`, so an idle-expired session is caught on the first API call and by the client-side `IdleSessionGuard`, not at page load. Existing school-admin cookies (no `sid`) are invalidated once. Two people on one computer take turns (logging in ends the previous session); simultaneous use needs separate browsers or devices. The last-used card shows the previous person's name and email to anyone opening the login page on that browser, which is a deliberate product choice. Follow-ups: school audit log, login lockout/rate limiting.


## 2026-09-12 — Syllabus "Translate" uses transliteration via a server-side proxy (#116)

**Context:** Telugu and Hindi teachers could not enter chapter names in their language without installing Google Input Tools or changing keyboards. We want an in-app option.

**Decision:** Sound-based transliteration, not meaning translation: the teacher types "amma prema" and gets అమ్మ ప్రేమ, with alternative spellings to pick. Textbook titles must match exactly, which meaning translation would reword. The browser calls our own staff-only `GET /api/transliterate`, which proxies Google's public Input Tools endpoint (no API key).

**Alternatives considered:** Google Cloud Translation (meaning-based, $20/1M chars, no Latin→Telugu transliteration); Google's free `translate.googleapis.com` (blocked our requests); Groq AI via `lib/gemini.ts` (needs `GROQ_API_KEY`, not configured for this release, weaker on Telugu); client-side libraries like Sanscript (need strict ITRANS spelling teachers won't know); Chrome's built-in Translator API (desktop Chrome only, meaning-based).

**Consequences:** Zero cost and good quality today, but the upstream is undocumented with no SLA (tracked in KNOWN_ISSUES). The proxy route is the seam: swapping to Azure Translator Transliterate later changes only the route, not the UI.


## 2026-07-01 — Data-only backup to R2 + gap-fill-only restore

**Context:** We need protection against accidental data loss (deleted rows) without introducing a way to clobber good data. Vercel serverless cannot run `pg_dump`/`pg_restore` binaries.

**Decision:** Back up in pure Node via the existing `pg` pool (`@/lib/db`) to Cloudflare R2 (S3-compatible, 10 GB free tier, free egress) as gzipped JSON Lines — one header line per table (name, pk, column types) followed by one line per row. Restore is **gap-fill only**: it compares live primary-key sets against the backup and re-inserts only the missing rows with `INSERT ... ON CONFLICT DO NOTHING`. It never runs `UPDATE`/`DELETE`/`TRUNCATE`.

**Alternatives considered:** `pg_dump` on GitHub Actions (full schema+data, but heavier and off-platform — deferred to a separate ticket); a straight overwrite/restore (rejected — would clobber legitimately edited rows and defeats the "lost rows only" product rule).

**Consequences:** Data-only — schema/DDL, RLS, functions, triggers and Supabase Storage files are NOT covered (separate tickets if needed). Restore cannot repair wrongly-edited rows (same PK) by design. Tables without a primary key can't be gap-checked and are skipped + reported. `bytea` columns and jsonb-holding-arrays are edge cases not specially handled. Retention keeps the newest 14 backups to stay within R2's free tier.
