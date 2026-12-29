# Feature: Student Portal Access

**Platform Admin feature key:** `student-portal`
**Portal:** Student
**Status:** Built (working on dev)
**Last verified against the code:** 2026-12-25

---

## What it does

Lets a school give its students their own portal at `/student`.

## Who uses it

Students (own data only).

## How it works

- **Look and feel (#229):** a student-only "sticker-book" design — bold outlined cards, 3D Fluent Emoji stickers, a display + handwritten font pair, and a per-screen colour (the page wash and the active nav chip change colour per section). Each screen uses the pattern that fits its job: dashboard quest tiles and a notice pinboard, syllabus subject folders with notebook chapters, a library bookshelf, birthday greeting cards with chat-bubble wishes, a report-card marks page with a certificate score card, a habit-tracker attendance calendar, a wall-planner school calendar, an ID-card profile and retro-window AI Hub. The school's uploaded logo shows top-left, as in the school admin portal. Styles live in `app/student-ui.css`, scoped to `[data-student-ui]`, so no other portal changes.
- **Infi and celebrations (#642):** Infi, the owl from the Student app, is on the website too (`app/student/components/Infi.tsx`, drawn in SVG and moved with CSS). Infi greets on the dashboard and says something new on each tap, waves on the sign-in pages and covers both eyes while a password is typed, and joins the loading and empty screens. `celebrate()` (`app/student/components/celebrate.tsx`) shows confetti at real wins: a daily quiz finished with half or more right, a weekly test finished, the newspaper answer right, a doubt understood, a birthday wish sent. "Reduce motion" stops the movement and the confetti. The parent's copy of the daily quiz does not show any of it.
- **Livelier home and quiz (#642, step 2):** the home card has a strip of sky that follows the time of day (`HomeSky.tsx`), the first visit each day drops the name in with a sticker burst (`dailyHello.ts`, birthdays get confetti), and stickers move when touched (`PlaySticker.tsx`). In a daily quiz or weekly test Infi reacts to how many questions are answered, never to whether they are right (`QuizBuddy.tsx`). Under the daily quiz: a streak flame that grows at 5, 20 and 60 school days, a sticker album of all six quiz badges with how to win each (`QuizTreasures.tsx`), and a podium above the class leaderboard and weekly ranking; a shared rank shares its step (`Podium.tsx`). All from the replies these screens already load. A device remembers the last hello and the stickers already seen in `localStorage`.
- **Playful pages (#642, step 3):** the syllabus opens with a treasure map (`SyllabusMap.tsx`): one stop per chapter, Infi at the chapter being taught, a tap jumps to it. Attendance puts a star on each full day and a medal for each perfect week of the month shown. My Marks counts down to the next exam (`NextExam.tsx`), keeps a medal shelf of passed exams, says how much a result rose since the one before, and celebrates a newly released pass once per device. Announcements are notes on a pinboard, Games shows today's Daily stamps and a "Surprise me!" button, the newspaper has a masthead, and the library keeps a bookmark at the last book opened on that device. Help and Ask your teacher wear the student look through `.sb-skin` in `student-ui.css`, which is only added for students, so the parent, teacher and school versions of those shared screens do not change. All from the replies these pages already load.
- **Festivals and Infi's wardrobe (#642, step 5):** on a festival day the home sky gets matching decorations and a card where Infi wishes the student (`FestivalCard.tsx`). Which festival it is comes from the school's own calendar (`GET /api/school-calendar`, today only, when the school has the calendar), so a date that moves each year is never guessed; days that never move (Republic Day, Independence Day, Gandhi Jayanti, Teachers' Day, Children's Day, Christmas, New Year) work without it. Inside a longer break the card says "It's Diwali time!" instead of naming the day, exams and meetings never count, and solemn days (Good Friday, Muharram) have no card. The names it knows are the rules in `festivals.ts`. Under the sticker album, Infi's wardrobe (`InfiWardrobe.tsx`) has one outfit for each of the six quiz badges: won badges can be worn, the others show which badge to go for. Infi then wears it on every student page. The choice is kept in `localStorage` per student and device (`outfitStore.ts`); nothing is sent to the server and no badge, point or streak rule changed. `infiOutfits.ts` and `festivals.ts` are the same files as in the Student app (`src/lib/`); change both together.
- Dashboard (attendance note, quests, announcements), Syllabus progress (each subject panel shows a "Taught by …" chip, from `/api/student/subjects` — the class_subjects assignment, not the syllabus data itself), Digital Library, **My Attendance** (own calendar, month/year %, trend, upcoming holidays), School Calendar, My Marks, Class Circle (classmates' birthdays), profile and password.
- **AI Hub** is a page of links to external AI assistants (Gemini, Claude, ChatGPT), shown only for schools with AI access enabled. For AI Pro schools it also hosts the built-in **AI Tutor** (see below).
- Removed from `dev` (each preserved on its own branch): the Learning Hub and Daily Knowledge (#164), the weekly test (#168) and the rewards marketplace (#165).

## Class Circle leaderboard

Under the birthdays, **Leaderboard** ranks every active student of the student's own grade and section by all the reward points they have ever earned (birthdays still cover the whole grade).

- **Total:** the sum of the student's rows in `student_points`, the one ledger every feature pays into: daily quiz, doubts, newspaper, exams and older streaks. The weekly test, games and customized quizzes give no points today; a feature that starts paying into the ledger is counted without a change here.
- **Spending doesn't count:** store orders and refunds are left out, so the total is "points earned" and can be higher than the balance shown in the store.
- **Ties** share a rank and the next one is skipped (1, 2, 2, 4), as on the daily quiz board. Students without points come last.
- **Fresh** on opening or returning to the page and every minute while it is on screen.
- **Private to the class:** the server takes the class from the signed-in student; classmates' names, points and ranks are sent, never ids.

Code: `lib/classLeaderboard.ts`, `app/api/student/class-circle/leaderboard/route.ts`, `app/student/components/ClassLeaderboard.tsx`. The daily quiz keeps its own weekly board.

## Student mobile app (#552)

**Status:** Built (app in welearnyoulearn/wlyl-student-mobile; platform support on this repo)

- **Session:** a login from the app (`x-wlyl-client: mobile`) stays signed in like the parent and teacher apps (until logout, or 90 days without opening the app, #610); the web portal keeps 20 min / 12 h. See [auth.md](auth.md).
- **Push:** `POST/DELETE /api/student/push/expo` stores the app's Expo token in `device_tokens` (role `student`, platform `expo`). The dispatcher (`lib/push.ts`) opens app screens with `studentAppLink`: results → `/marks/<examId>`, doubts → `/doubts`, daily quiz → `/quiz`, newspaper → `/newspaper`, birthday → `/class-circle`, else `/notifications`.
- **Devices removed** (`removeStudentDevices`) when the school deactivates the student or resets their credentials, when they reset their password, and when `/api/student/auth/me` finds Student Portal Access switched off. No pushes go to students of a school with Student Portal Access off.
- **Reporting AI answers:** `POST /api/student/ai-report` stores a student's flag on an AI tutor answer or a WLYL AI quiz hint (reason: harmful, inappropriate, wrong, other) in `ai_content_reports`, as Google Play's AI-generated content policy requires. Rate limited to 20 an hour per student. A Platform Admin review screen is still to build.
- Student Search stays web-only for now.

## AI Tutor (AI Pro)

**Status:** Built (#407, on `feature/407-student-rag-tutor`, not yet merged)

**What it does:** AI Pro students ask questions in AI Hub and get answers drawn only from their school's board and grade textbooks, citing book and page. Limit is 60 questions per student per day, and the school has a monthly question limit (default 10,000, set in Platform admin → Plans & Pricing / Billing); once it's used, students see "Your school has used this month's AI tutor questions. The tutor will be back on the 1st." (#441). Chats are saved in `ai_chat_sessions`.

**How it works:**
- `POST /api/student/tutor` streams the answer (NDJSON). Retrieval is hybrid — vector plus keyword search fused with RRF — scoped by board, grade and subject (falling back to the whole grade; a school with no subscribed subjects searches its board's books, and with no `schools.board` either it gets no retrieval).
- Textbook chunks live in `material_chunks`, built offline by `scripts/index-materials.ts`. Embeddings are Cloudflare `@cf/baai/bge-m3` (1024 dims); the answer comes from OmniRoute (`ddgw/claude-haiku-4-5`, then `ddgw/gpt-5.4-mini`). Key files: `lib/rag/`, `lib/tutor.ts`, `app/student/components/StudentTutorChat.tsx`.
- See `DOCS/DECISIONS.md` (2026-10-20, amended 2026-10-24).

**Limits:**
- About 25 books (Telugu & Sanskrit literature, Value Education, all Maths SEM-II, parts of the bilingual science/social books) use legacy fonts that can't be extracted; they have few or no chunks until OCR is added.
- Telugu keyword matching is weak because of broken conjuncts in the extracted text; vector search carries Telugu questions.
- The Cloudflare free embedding tier (10,000 neurons/day) covers live questions, but a full re-index may need two days or the paid plan.

## Rules and limits

- A student sees only themselves; class-level attendance is never exposed.
- Which tabs appear is controlled by the school's plan (feature switches).

## Code evidence

<!-- AUTO:evidence:student-portal:start (generated by scripts/product-docs.mjs — do not edit by hand) -->
**Code evidence** — checked against the repository on every run of `node scripts/product-docs.mjs`.

Screens: `app/student/page.tsx`, `app/student/components/ClassLeaderboard.tsx`, `app/student/components/CustomQuiz.tsx`, `app/student/components/FestivalCard.tsx`, `app/student/components/HomeSky.tsx`, `app/student/components/Infi.tsx`, `app/student/components/InfiBuddy.tsx`, `app/student/components/InfiSays.tsx`, `app/student/components/InfiWardrobe.tsx`, `app/student/components/MoodCheckIn.tsx`, `app/student/components/MySessions.tsx`, `app/student/components/NextExam.tsx` (+40 more)

API routes these screens call (all exist):
- `GET` /api/academic-year/current
- `DELETE/GET/PATCH/PUT` /api/class-timetable
- `GET/POST` /api/classes
- `GET/POST` /api/school-calendar
- `GET` /api/school/enabled-features
- `GET` /api/school/library
- `GET` /api/school/subjects/materials
- `GET/PUT` /api/schools/{}/ai-access
- `GET` /api/student/attendance
- `POST` /api/student/auth/change-password
- `PUT` /api/student/auth/date-of-birth
- `POST` /api/student/auth/logout
- `GET` /api/student/auth/me
- `GET/POST` /api/student/careers
- `GET` /api/student/class-circle
- `GET` /api/student/class-circle/leaderboard
- `POST` /api/student/class-circle/wish
- `GET/POST` /api/student/doubts
- `GET` /api/student/experts
- `GET` /api/student/games
- `GET/POST` /api/student/mood
- `GET` /api/student/newspaper
- `POST` /api/student/newspaper/ack
- `POST` /api/student/newspaper/answer
- `GET` /api/student/quiz/custom
- `GET` /api/student/quiz/progress
- `GET` /api/student/quiz/today
- `GET/POST` /api/student/rewards
- `POST` /api/student/rewards/orders/{}/cancel
- `GET` /api/student/screen-time
- `POST` /api/student/screen-time/tick
- `GET/POST` /api/student/search
- `POST` /api/student/search/ai-open
- `POST` /api/student/search/textbooks
- `GET/POST` /api/student/stress
- `POST` /api/student/stress/tool
- `GET` /api/student/subjects
- `GET/POST` /api/student/tutor
- `GET` /api/student/weekly-test
- `GET` /api/students/{}/exams
- `DELETE/GET/POST` /api/syllabus

✅ Every API route the screens call exists.
<!-- AUTO:evidence:student-portal:end -->

## Related

- Deep dossier: [Student Portal](../../docs/product/features/05-student-portal.md)
- [attendance.md](attendance.md)
- [exam-marks.md](exam-marks.md)
- [curriculum.md](curriculum.md)

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-09-21 | Doc created from the code; status checked with `scripts/product-docs.mjs` | #162 |
| 2026-09-24 | Sticker-book redesign of every student screen; school logo in the sidebar | #229 |
| 2026-10-24 | AI Tutor (RAG over board textbooks) in AI Hub for AI Pro | #407 |
| 2026-12-25 | Infi the owl and celebrations on the website | #642 |
| 2026-12-25 | Home sky, daily hello, quiz reactions, streak flame, sticker album and podium | #642 |
| 2026-12-25 | Syllabus treasure map, attendance stars and medals, notice pinboard, marks shelf, game stamps, library bookmark; Help and teacher chat in the student look | #642 |
| 2026-12-25 | Festival days on the home page, and outfits for Infi won with quiz badges | #642 |
| 2026-12-26 | Class Circle leaderboard: the class ranked by all reward points earned | - |
