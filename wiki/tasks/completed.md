# Completed Tasks

All finished features and bug fixes. Most recent first.

---

<!-- Add new entries at the top -->

### 2027-01-01 — Day-one onboarding checklist for new schools (#694)
**Type:** Documentation
**Portal:** Platform Admin, School Admin
**Summary:** A plain-language checklist for onboarding a school, covering every feature in setup order, including the school's own Cashfree account for parents' online fees. See section 7 of [SCHOOL-ONBOARDING.md](../../DOCS/SCHOOL-ONBOARDING.md).

### 2026-12-27 — Class Timetable brought up to date with dev (#175, #177)
**Type:** Feature
**Portal:** School Admin, Teacher, Student, Parent
**Summary:** The September timetable runs on today's `dev`, off on every plan under the `class-timetable` switch. No new behaviour. See [timetable-workflow.md](../features/timetable-workflow.md).

### 2026-12-25 — UI/UX redesign: school admin, teacher, parent, platform admin, public site
**Type:** Enhancement
**Portal:** All except Student, which keeps its look
**Summary:** One design system (`DOCS/design/DESIGN_SYSTEM.md`) with working phone layouts. No API, database or permission changes. Results and open items: `DOCS/design/REDESIGN_REPORT.md`.

### 2026-12-24 — Errors and bad internet handled everywhere (#628)
**Type:** Bug fix
**Portal:** All
**Summary:** Loads retry, saves are never sent twice, failures are always shown in plain words, a connection notice replaces the full-screen cover, and every portal has error pages with a retry. Parent payment, fee-load and no-child screens fixed. Review follow-up: raw error text no longer leaves the server (routes show only `UserError` text), identical offline loads share one request instead of cancelling each other, abort listeners are cleaned up, and JSON 502/503/504 replies to loads are retried (respecting `Retry-After`).

### 2026-10-31 — Parent mobile app stays signed in for life (#424)
**Type:** Bug fix
**Portal:** Parent (mobile app)
**Summary:** Mobile parent sessions now last 50 years instead of 365 days, so only logout or a password change ends them. The web portal keeps its 20-minute idle timeout and 12-hour cap.

### 2026-10-18 — Paginate Platform Admin Billing and Traffic tables (#400)
**Type:** Enhancement
**Portal:** Platform Admin
**Summary:** Billing → Usage/Bills and Traffic → By school/School Health/school users show 50 rows per page with the shared pager; filters, search, month and period reset to page 1.

### 2026-10-06 — School Admin sidebar UX (#353)
**Type:** Enhancement
**Portal:** School Admin
**Summary:** Larger, higher-contrast sidebar; focus rings; collapsible sections; menu search; recently-visited chips; per-user arrangeable order (saved in browser); distinct lucide icons.

### 2026-10-06 — Student List pagination (#352)
**Type:** Feature (performance)
**Portal:** School Admin
**Summary:** Student List shows 50 students per page with server-side search and status/grade/section filters; counts and filter options come from `?summary=1`. Unpaginated reads are unchanged for fee screens. Staff directory pagination and deferring staff subject-options are follow-ups.
**PR:** #352

### 2026-10-06 — Faster Staff/Student onboarding tabs (#348)
**Type:** Bug fix (performance)
**Portal:** School Admin
**Summary:** Onboarding panels mount lazily on first open of their sub-tab, and student onboarding fetches only roll numbers (`/api/students?rolls_only=1`) instead of the full roster.
**PR:** #348

### 2026-10-05 — Fee year-end process (#343)
**Type:** Feature
**Portal:** School Admin
**Summary:** Makes year-end a repeatable process. Year-end owner and a write-off approver are chosen from the existing staff logins (a single-login school has no sign-off); write-offs above a limit need the approver's sign-off, enforced when applied; closing with dues still on Leave Open needs a reason and fills an open-dues register (owner, promised date, note, deadline); a live checklist heads the Year-End tab; a daily cron raises in-app reminders; and a year-end pack workbook (summary + reconciliation, carried dues, write-offs with approvals, passout moves, Leave Open list) downloads after closing.
**PR:** #343

### 2026-09-15 — Exam Management, Calendar & Notifications v3 (#TBD)
**Type:** Feature / Bug Fix
**Portal:** School Admin / Teacher / Student / Parent
**Summary:** Extended the existing exam system with schedule detail (time/room/syllabus/instructions/invigilator/academic year), specific-student targeting, server-side conflict detection, a real cancel state with reschedule/cancel/venue-change notifications, a 7-day/1-day/exam-day reminder cron with per-school toggles, and cross-portal calendars (teacher's portal-wide schedule, student's countdown/completed view, parent's per-child calendar). Along the way fixed two real bugs: `GET /api/exams/calendar` (and the parent dashboard's `child-summary` API) excluded `status='scheduled'` exams by default — the status nearly every future exam sits in — so students and parents saw no upcoming exams at all until the day after each one happened; and `GET /api/exams` let any teacher session view another class's exam list by passing its `class_id`. See `wiki/features/exam-management.md`.
**PR:** #TBD

## Format

```
### [Date] — Title (#issue-number)
**Type:** Feature / Bug Fix / Enhancement
**Portal:** School Admin / Teacher / Student / Parent / Platform Admin
**Summary:** What was done in 1-2 sentences.
**PR:** #pr-number
```

---

### 2026-09-28 — Backend authorization and tenant boundaries (#253)
**Type:** Bug Fix (Security, Critical)
**Portal:** All
**Summary:** Closed the remaining unauthenticated and cross-role API operations (notifications, master tasks, platform catalog/stats, textbooks, change-password, heartbeat, academic year), blocked students and parents from the student/staff directories, restricted upload signing to server-chosen folders, removed the legacy parent lookup, and enforced plan features on the API centrally in `proxy.ts`. Also closes the feedback-management gap: a public feedback code now 404s (not just "closed") when the school's plan doesn't include the feature. Covered by `e2e/security-authz.spec.ts`.
**PR:** fix/253-backend-authz

### 2026-09-27 — Feedback: event & place QRs, poster sharing, folders, archive, dashboard redesign (#TBD)
**Type:** Feature + Enhancement
**Portal:** School Admin (+ public feedback form)
**Summary:** QR poster with school name/quote + share; per-event/place QR codes with their own poster, fixed form/audience and close date; PTM and Teachers' Meeting forms; emoji-first Advanced Forms with live preview; Submissions as folders (delete, Clear folder → Excel + Archive/restore/purge); redesigned submission list/detail and Dashboard with corrected metrics.
**PR:** feature/feedback-qr-poster-share (no issue number — gh unavailable when started)

### 2026-09-24 — Student portal: sticker-book redesign of every screen (#229)
**Type:** Enhancement (UI/UX)
**Portal:** Student
**Summary:** Neubrutalist + Y2K + scrapbook design system for the whole student portal (dashboard, syllabus, library, class circle, marks, attendance, calendar, profile, AI Hub, sign-in pages) with 3D stickers, per-screen colours and the school logo top-left. Student-scoped CSS; other portals unchanged.
**PR:** feature/229-student-dashboard-stickers

### 2026-09-22 — Export Data: one tab for every download (#206)
**Type:** Feature (rebuild)
**Portal:** School Admin
**Summary:** Export & Reports rebuilt as Export Data: a catalog-driven screen with 24 exports + a full backup workbook, CSV and Excel, filters, plan gating, formula-safe cells and an export log. No imports in this tab.
**PR:** feature/206-export-data
### 2026-09-22 — Attendance: Absentees view in the Day register (#208)
**Type:** Feature
**Portal:** School Admin
**Summary:** New Absentees tab inside Attendance → Day register: every absent student for Morning or Afternoon on one page, class-wise, with parents and phones, whole-day vs one-session, unmarked classes flagged, print and CSV. New GET /api/attendance/absentees.
**PR:** feature/208-day-register-absentees

### 2026-09-22 — Announcement workflow: cards, targeting, drafts, seen tracking (#205)
**Type:** Feature
**Portal:** School Admin → all portals
**Summary:** Templates and animated greeting cards with live preview, class targeting with reach count, drafts + scheduling, pinning, acknowledgement, Telugu/Hindi text, seen-by tracking, archive / deleted / audit history, and a notice centre in the teacher, student and parent dashboards.
**PR:** feature/205-announcement-workflow

### 2026-09-21 — Announcement Board: secured the write API, edit in the UI, IST expiry (#203)
**Type:** Bug fix (security)
**Portal:** School Admin
**Summary:** POST/PATCH/DELETE /api/announcements were open to anyone. Now school-staff-of-that-school only, author from the session, zod validation, edit + delete-confirm + data-testids on the board, expiry in India time. 10 end-to-end tests.
**PR:** fix/203-announcement-board

### 2026-09-21 — Year Rollover: repeat a year / change section (#201)
**Type:** Feature
**Portal:** School Admin
**Summary:** Per-student exceptions in the Year Rollover screen: repeat the year, or be promoted into another existing section. Outcome recorded in student_class_history (new columns outcome, promoted_to_section). Validation refuses unknown students / missing sections before anything changes. 4 more end-to-end tests (18 in total).
**PR:** feature/201-rollover-exceptions

### 2026-09-21 — Central Year Rollover gated by fee year-end (#199)
**Type:** Feature / rework
**Portal:** School Admin
**Summary:** Year Rollover is now the single place the school moves to the next academic year. Blocked (popup + server 409) until Fee Management → Year-End is closed; fee year-end no longer creates years; a rolled-over fee year cannot be reopened; year creation/switching is admin-only and switching is locked after first setup; class roll numbers survive promotion. 14 end-to-end tests.
**PR:** #199 branch `feature/199-central-year-rollover`

### 2026-09-21 — Removed all timetable from dev; full workflow moved to its own branch (#175, #176)
**Type:** Removal + Feature branch
**Portal:** School Admin / Teacher / Student / Parent
**Summary:** Timetable was half-present on `dev` (screens without their generation/publishing backend). It now lives only on `feature/175-timetable-full-workflow` (draft PR #177): the backend was restored, secured (the old routes had no sign-in checks) and covered by 11 end-to-end tests. Removed from `dev`: admin, teacher, student and parent screens, the class-management tab, overview timetable stats, the teacher dashboard schedule, the substitutes panel, the API routes and the `timetable` feature key. Tables are untouched.
**PR:** the chore PR that closes #176

### 2026-09-21 — Removed unstable, unreachable features from dev (#163–#168)
**Type:** Removal
**Portal:** Student / Parent / School Admin / Teacher / Kiosk
**Summary:** Deleted the Display/TV kiosk permanently (#163). Extracted five features to their own preservation branches and removed them from `dev`: Student Learning Hub & Daily Knowledge (#164), Rewards Marketplace (#165), Teacher Lesson Planner (#166), Teacher Class Performance (#167), Weekly Test incl. its weekly cron (#168). All were unreachable from any menu and called API routes that do not exist on `dev`. Database tables are untouched.
**PR:** the chore PR that closes #163–#168

### 2026-09-21 — Removed three unreachable admin features from dev (#188–#190)
**Type:** Removal
**Portal:** School Admin
**Summary:** Daily Briefing (screen + `/api/admin/briefing`), Student-Teacher Analysis and the Notification Center page were not linked from any menu, so their Platform Admin toggles opened nothing. Removed from `dev`, each preserved on its own branch (draft PRs #191–#193); feature keys `briefing`, `analysis`, `notifications` removed. The notification bell stays.
**PR:** the chore PR that closes #188–#190

### 2026-09-21 — Removed the analytics leftovers from dev (#180–#183)
**Type:** Removal
**Portal:** School Admin
**Summary:** Deleted the unreachable admin Student Leaderboard (#180) and the unauthenticated, now-unused `GET /api/students/{id}/rewards`. Extracted Year-in-Review (#181), Parent Engagement (#182) and Class Analytics + the Student Management performance tab (#183) to their own preserved branches (draft PRs #184–#186). The four feature keys were removed from `lib/features.ts`. Tables untouched.
**PR:** the chore PR that closes #180–#183

### 2026-09-20 — Removed Emergency Cover from dev, pending rework (#140)
**Type:** Removal
**Portal:** School Admin / Teacher
**Summary:** Pulled the admin substitute-assignment workflow out of `dev` — feature flag, `EmergencyCover.tsx`, nav wiring, and the uncovered-periods stat/alert in Overview/DailyBriefing/admin overview & briefing routes. Kept `/api/substitutes` GET (read-only) alive since the protected Attendance dashboard and a few teacher views still read it; removed its POST/DELETE write actions. Full code + `EXTRACTION-140.md` preserved on `feature/140-remove-emergency-cover`. DB schema untouched.

### 2026-09-20 — Removed Leave Requests from dev, pending rework (#139)
**Type:** Removal
**Portal:** School Admin / Teacher
**Summary:** Pulled the Leave Requests feature out of `dev` — feature flag, `/api/leave-requests` routes, `LeaveRequests.tsx`/`TeacherLeave.tsx`, nav wiring, and surgical edits to Overview, admin overview/briefing routes, StudentTeacherAnalysis, SmartSnapshot, TeachersManagement, NotificationCenter/Bell, and CommandBar. Full code + `EXTRACTION-139.md` preserved on `feature/139-remove-leave-requests`. DB schema untouched (`leave_requests` table stays; Emergency Cover's uncovered-periods query still joins against it).

### 2026-09-20 — Removed Ask a Doubt from dev, pending rework (#137)
**Type:** Removal
**Portal:** Student / Teacher
**Summary:** Pulled the Gemini-backed Ask a Doubt feature out of `dev` — feature flag, `/api/doubts` routes, `StudentDoubts.tsx`/`ClassDoubts.tsx`, and orphaned dead code found during cleanup (`DoubtsCenter.tsx`, `FloatingAIChat.tsx` — confirmed zero importers repo-wide before deleting — plus `lib/gemini.ts`'s `generateDoubtAnswer`/`analyzeDoubtPatterns`/`chatWithAI` and `lib/textbook-search.ts`, all left with no callers). Full code + `EXTRACTION-137.md` preserved on `feature/137-remove-ask-a-doubt`. DB schema untouched.

### 2026-09-20 — Removed Homework/Tasks from dev, pending rework (#136)
**Type:** Removal
**Portal:** Teacher / Student
**Summary:** Pulled the Homework/Tasks feature out of `dev` — feature flag, `/api/tasks` routes, `Tasks.tsx`/`TasksPage.tsx`/`TaskReview.tsx`/`StudentTasks.tsx`, and surgical edits to ClassView, StudentDashboard, StudentDetail, TeachersManagement, AcademicAnalytics, DailyBriefing, rewards copy, and marketing text. Also removed `app/api/students/[id]/submissions` (task-submissions only, found during cleanup, no other use) and the orphaned `suggestHomework()` in `lib/gemini.ts`. Full code + `EXTRACTION-136.md` preserved on `feature/136-remove-homework-tasks`. DB schema untouched — `tasks`/`task_submissions`/`task_reminders` stay as inert scaffolding.

### 2026-09-18 — OpenAPI spec covers every API route (#131)
**Type:** Enhancement
**Portal:** Platform Admin / Infrastructure
**Summary:** Regenerated `DOCS/openapi.json` for all 247 routes (362 operations) with auth, parameters and bodies; fixed the `/api/openapi` path bug. `/api-docs` now uses Scalar with 9 sections, 43 subcategories and who-can-call badges, and is public with no sign-in.
**PR:** #132

### 2026-07-01 — Database backup & restore to Cloudflare R2 (#NN)
**Type:** Feature
**Portal:** Platform Admin / Infrastructure
**Summary:** Daily Vercel Cron backs up all public tables to R2 as gzipped JSON Lines (14-backup retention); a non-destructive restore endpoint re-inserts only missing rows (gap-fill, never overwrites/deletes). See `wiki/features/backup-restore.md`.
**PR:** #TBD

---

<!-- 
### 2026-XX-XX — Example feature (#issue-number)
**Type:** Feature
**Portal:** School Admin
**Summary:** Built the fee management module with categories, structures, payments, and waivers.
**PR:** #45
-->

- 2026-10-31: Parent sessions are revoked when a school changes the parent's email or phone (#468)
- 2026-11-28: Notifications are cleaned up daily: read ones after 7 days, any after 30 days, never before their push is sent (#554)
- 2026-12-23: Read and acknowledged announcements leave the dashboard notices card; they stay in the Announcements tab (#629)
