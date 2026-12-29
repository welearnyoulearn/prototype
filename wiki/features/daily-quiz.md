# Feature: Daily Quiz & Leaderboard

**Platform Admin feature key:** `daily-quiz`
**Portal:** School Admin / Teacher / Student / Parent
**Status:** Built for the pilot: the question bank (#432, made automatically at syllabus import since #444), the daily quiz (#433), points, streaks, the leaderboard and the weekly parent report (#434), Ask Teacher (#435, see [student-doubts.md](student-doubts.md)), and since #450 answers on finishing, the parent Daily Report and readiness for many students at once. The feature key is seeded OFF at every tier.
**Last updated:** 2026-12-26

---

## What it does

A 5-minute daily habit. Every working day in the season (1 July – 15 March by default), each student gets one MCQ per class subject on the topics their class just covered. They finish the whole quiz, see “Your quiz is completed!” with their score, and straight away the right answers with explanations (#450). Not convinced by an explanation? They ask their teacher from there.

## Question bank (built, #432; made at import since #444)

**Questions are made once, when the syllabus is imported.** Importing or adding topics in Master Syllabus starts preparation for those topics automatically. Nobody has to press anything.

1. **Questions typed into Master Syllabus** are imported first.
2. **Claude (Haiku 4.5, #463) writes the rest:** one Message Batches request per chapter, in the background (usually under an hour), **8 per topic**, grounded in the subject's newest textbook when one is uploaded (up to 150,000 tokens; a longer book is skipped for automatic runs and refused with a message for a manual one). Batch prices are $0.50 / $2.50 per million input / output tokens: about **5 cents per chapter** and under **$1 for a 15-chapter subject**. The tokens each chapter really used are recorded and shown on the subject (Platform Admin → Question Bank).
3. **A second model answers every question without seeing the key** (Groq when `GROQ_API_KEY` is set, otherwise `ddgw/gpt-5.4-mini` through OmniRoute); only questions where both agree are saved. Malformed and duplicate questions are dropped and answer positions are spread evenly.
4. **Published automatically** once checked. If Platform Admin takes a subject offline, it stays offline until they publish it again.

- **Retries:** topics added while a preparation runs are prepared right after it. Topics still under **5** questions are retried automatically (up to 3 times, 6 hours apart).
- **Progress** moves on its own: from the open Question Bank screen, teachers marking topics complete and the daily-quiz cron, so nothing waits for the once-a-day job. Student traffic never runs it, so a rush of students is never held up (#450).
- **Question Bank screen (#480):** clicking a subject scrolls straight to its panel (language, prepare or top up, publish, topics) with a "Back to the subject list" link; each tab (Subjects, Needs questions, Schools' own topics, Reported questions) has an **info tip** that explains it in one sentence; the subject table shows a progress bar for topics ready and a clear selected row.
- **Platform Admin → Question Bank** is now a status board: topics ready per subject, edit or retire any question, **set each subject's language** (English / Telugu / Hindi; when unset it is guessed from the name), and prepare older subjects by hand (with the cost shown first). The **Needs questions** tab lists every subject, on any board or class, whose topics don't have enough questions yet (older syllabus or a failed run); click one to check the cost and start it.
- **A school's own topics** (custom subjects, chapters or topics, or a teacher's own syllabus import) get questions automatically, only when the school has the daily-quiz feature. **Same topic, no second bill (#463):** before calling Claude, the topic is matched (same subject name, same topic wording ignoring case and punctuation, same language, any class, any school or the master syllabus) with a topic that already has at least 5 questions, and those questions are copied. Only genuinely new topics are written by Claude and checked by Groq. Platform Admin → Question Bank → **Schools' own topics** shows their progress.
- **Offline bank (#470), for databases without an Anthropic key (dev):** `scripts/quiz-bank-offline.ts` writes the bank with a model running in a Claude Code session. `export` picks the first topics of each subject (syllabus order) and finds the best textbook chunks for each topic in `material_chunks` (keyword search on the stored textbook text, the same chunks the tutor uses), `blind` makes answer-free files for a second, independent pass, and `import` keeps only the questions both passes agree on and saves them as ready (and live with `--publish`). Every command needs `--db-ref <project ref>` that must match `DATABASE_URL`.
- Teachers see the published questions for the subjects they teach (**Quiz Questions**, read-only in the pilot).
- Students can report a question; three reports pull it until Platform Admin restores (after fixing) or retires it.
- **Through OmniRoute (#478), the default whenever it is configured:** the same gateway the AI tutor uses (`OMNIROUTE_BASE_URL`, `OMNIROUTE_API_KEYS`) writes with `ddgw/claude-haiku-4-5`, so **no Anthropic key is needed**. There is no batch to wait for: the chapter is split into **one call per topic** (a chapter in one call would outrun a serverless request), the queue is kept on the chapter row (`quiz_bank_chapters.omni`) so a cut-off call loses at most one topic, and `advance()` writes as many topics as its time allows (at least one per call). A rate-limited gateway leaves the chapter queued and the next call carries on. Each topic's prompt carries the best textbook excerpts for it (the tutor's search over `material_chunks`; none found means the syllabus alone). A reply that is not JSON fails only that topic, which the automatic retries write later. Tokens used are recorded as before. Master subjects and schools' own topics use the same path.
- **Settings:** `QUIZ_BANK_PROVIDER` (`omniroute` or `anthropic`) overrides the choice; `QUIZ_BANK_MODELS` and `QUIZ_CHECK_MODELS` (comma separated) override the models; `QUIZ_CHECKER` (`groq` or `omniroute`) overrides the checker. Without OmniRoute, `ANTHROPIC_API_KEY` (Batches API) and `GROQ_API_KEY` are needed as before.

## The daily quiz (built, #433)

**When (Platform Admin → Daily Quiz):** one global setting with an optional override per school: season dates, open and close time (IST, default 15:30–21:00) and grades (default 3–10). Schools can't see or change it. Quizzes run only on working days (holidays and the weekly off from the school calendar have none). A posted quiz keeps its own times if the settings change later.

**What is asked (per class, per day, #444):** one question for every subject in the class's Class Management list (master-backed or the school's own) that has a completed topic with questions:
1. **a topic the teacher marked completed since the last quiz** (completed in the last 14 days and not yet asked as a new topic in this class). Newest first, then syllabus order; if several were marked, the others follow on the next days.
2. **nothing new → revision** of every completed topic. Each student gets the topics they got wrong first, then the ones they were asked least recently.
3. **nothing ever completed** in that subject → it is skipped that day.

Only completed topics are used; a topic that is merely planned is never asked. Topics the teacher hid in Syllabus Setup are never asked. Each student draws their own question, unseen ones first.

**Question level per subject (#633):** each student has a level in every subject: Easy, Standard or Challenge (the bank's easy, medium and hard). Everyone starts at Standard. After each finished quiz, the newest 6 answers in that subject since the level last moved decide it: 5 or 6 right moves it up a step, 2 or fewer moves it down a step, and it moves at most once a week. When drawing, unseen questions still come first, then the student's level, then the nearest level. Points don't depend on the level, and nobody sees levels yet (server only, `student_subject_levels`; `daily_quiz_answers.level` keeps the level each question was drawn for).

**Posting:** the quiz exists from the open time: created by the first student or parent who opens it, or by `/api/cron/daily-quiz`, which runs after the open, after the reminder time and after the close.

**Taking it (student portal → Daily quiz):**
- a big card on the home screen from the open time; one question at a time; answers can change until **Finish quiz**, which needs every question answered; then **“Your quiz is completed!”** with the score
- **right after finishing** (#450): the right answers and an explanation for every question, with **Ask your teacher** under each. The server never sends the answer key before the student finishes, and each student draws their own questions, so a finished classmate can't simply pass answers on
- an unfinished attempt at the close is finished with the answers given (one with nothing answered is dropped, so the student can still take it late)
- **missed quizzes** can be taken late for 7 days
- students can report a question from the review screen

**Notices (bell + push):** “Today's quiz is ready” after the open (student and parents); “Quiz closes soon” 2 hours before the close, only to students who haven't finished (and their parents); after the close, **parents only**: “Daily quiz completed” or “Daily quiz missed”. Each goes once per quiz.

**Parents (#450):** the parent portal shows a **Daily Report** instead of the quiz itself: how the child's day went, in one place, for today or any of the last 30 days. Attendance, today's quiz (completed / started / not started / missed), the last few quiz days, doubts not clarified yet, and the topics taught in class that day. No points, streaks, ranks or leaderboards. Each part shows only when the school has that feature. The parent home has a small card with today's quiz status and open doubts.

**Many students at once (#450):** quiz settings, holidays and feature switches are kept for a minute per server instance; quiz screens share one request per page and refresh at the next opening or closing time (spread over a minute per device) or every 5 minutes; saving an answer checks only that attempt. Stress test on the local test app: 200 students of one class opening, starting (some in two tabs), answering and finishing (some double-tapping) at the same moment gave 1 quiz, 200 attempts, 600 answers, points paid once each and no errors. See [DOCS/peak-load.md](../../DOCS/peak-load.md) for the server-side plan.

## Customized quiz (built)

Under the daily quiz, **Create a customized quiz** lets a student practise at any time:

1. Pick one or more **subjects** of their class, then one or more **chapters**. Each chapter shows how many questions it has; a chapter with none can't be picked, and chapters the teacher hid aren't listed.
2. **Create Quiz** takes **every** usable question-bank question of those chapters (the same questions the daily quiz may use), in random order, each once. More than 200 is refused with a message, never cut short.
3. Answers are saved one by one and the quiz can be closed and continued. It can be finished with questions unanswered, after a confirmation. One unfinished quiz at a time: a new one replaces it.
4. **Straight after finishing:** the score, filters for correct, wrong and not answered, and every question with the right answer, the student's answer and the explanation. The last 20 quizzes can be reviewed again.

- **Private:** only the student who made it can open it. There is no parent, teacher or admin route or screen, and no notice. Another student's quiz id is answered with "not found".
- **Separate from the daily quiz:** own tables (`custom_quizzes`, `custom_quiz_answers`), so it gives no points and doesn't touch streaks, the leaderboard, question levels, topic mastery or reports.
- **Doesn't give answers away:** questions of the class's weekly test before its results are out, and of the student's own unfinished daily quiz, are left out. The server sends no right answer before the quiz is finished.
- Reviewed questions can be reported, as in the daily quiz. It comes with the `daily-quiz` feature; there is no separate key.

Code: `lib/customQuiz/`, `app/api/student/quiz/custom/**`, `app/student/components/CustomQuiz.tsx`.

## Points, streaks and the leaderboard (built, #434)

**Reward points** go into `student_points`, which is a ledger: one row per award, the balance is the sum, and a future marketplace can spend points with negative rows. Every quiz award is unique per (student, action, reference), so nothing is ever paid twice.

| When | Points |
|---|---|
| Finishing on time | +5 |
| Finishing late (within 7 days) | +3, and nothing for accuracy |
| Finishing on time, with the answers shown (#450) | +2 per correct answer (max +10), +5 for a perfect quiz (3+ questions) |
| Streak of 5 / 20 / 60 school days in a row | +10 / +30 / +75 |
| Accuracy up 10 points or more on last week (3+ quizzes each week) | +10, on Saturday |

- **How to earn points** is explained to students in a short note under their result and at the end of the answers page (`components/dailyQuiz/EarnPointsNote.tsx`). Its numbers come from the rules above. Parents don't get it.
- **Streak:** counts the class's quizzes in a row the student finished (on time or late). Holidays and weekly offs have no quiz, so they never break it; today's quiz doesn't break it while it is still open.
- **Badges:** Quiz Starter, 5-, 20- and 60-Day Streak, Sharp Shooter (10 perfect quizzes).
- **Leaderboard:** this week's points in the class from on-time quiz work (late catch-ups don't count). Students see the top 10 and their place, plus Most Improved. Parents don't see points or ranks (#450).
- **Class goal:** 80% of students finish each quiz on time.
- **Weekly parent report** (Saturday evening, once): quizzes finished, % correct, points and class rank, strongest subject, the one needing practice, and a dinner-table question the child got wrong.
- **School Admin → Daily Quiz:** this week per class (participation against the goal, accuracy, top students, most improved) and accuracy per subject. Read-only.

## Coming next

- **Parent mobile app** (wlyl-parent-mobile#11): the quiz, pushes and the weekly report in the app.
- **After the pilot:** escalation of overdue doubts (#436) and learning insights (#437).

## Planned build

| Phase | Issue |
|---|---|
| Feature key (this doc) | #431 |
| Question bank (pilot grades) | #432 |
| Daily quiz (one question per subject), late for 7 days, notices | #433 |
| Reward points, streaks, leaderboard, weekly parent report | #434 |
| Answers on finishing, parent Daily Report, AI Tutor hand-off, many students at once | #450 |
| Confusing question opens the AI Tutor chat in that subject (tutor is live; AI Pro students) | #476 |
| Insights (after the pilot) | #437 |

Epic: #430.

## Code evidence

<!-- AUTO:evidence:daily-quiz:start (generated by scripts/product-docs.mjs — do not edit by hand) -->
**Code evidence** — checked against the repository on every run of `node scripts/product-docs.mjs`.

Screens: `app/platform-admin/question-bank/page.tsx`, `app/platform-admin/daily-quiz/page.tsx`, `app/teacher/components/TeacherQuizBank.tsx`, `components/dailyQuiz/DailyQuiz.tsx`, `components/dailyQuiz/Doubts.tsx`, `components/dailyQuiz/EarnPointsNote.tsx`, `components/dailyQuiz/QuizProgress.tsx`, `app/student/components/StudentDailyQuiz.tsx`, `app/student/components/CustomQuiz.tsx`, `app/parent/components/ParentDailyReport.tsx`, `app/school-admin/components/SchoolDailyQuiz.tsx`

API routes these screens call (all exist):
- `GET` /api/parent/daily-report
- `GET` /api/parent/doubts
- `POST` /api/parent/quiz/attempts
- `GET` /api/parent/quiz/progress
- `GET` /api/parent/quiz/today
- `GET` /api/platform/quiz-bank
- `POST` /api/platform/quiz-bank/advance
- `GET` /api/platform/quiz-bank/needs
- `PATCH` /api/platform/quiz-bank/questions/{}
- `GET` /api/platform/quiz-bank/reports
- `GET` /api/platform/quiz-bank/school-topics
- `GET/PATCH` /api/platform/quiz-bank/subjects/{}
- `POST` /api/platform/quiz-bank/subjects/{}/estimate
- `POST` /api/platform/quiz-bank/subjects/{}/publish
- `POST` /api/platform/quiz-bank/subjects/{}/start
- `GET` /api/platform/quiz-bank/topics/{}/questions
- `GET/PUT` /api/platform/quiz-settings
- `GET/PUT` /api/platform/quiz-settings/schools/{}
- `GET` /api/school/quiz-report
- `GET/POST` /api/student/doubts
- `POST` /api/student/doubts/{}/confirm
- `POST` /api/student/doubts/{}/proof
- `POST` /api/student/doubts/{}/proof/answer
- `POST` /api/student/doubts/{}/reopen
- `POST` /api/student/quiz/attempts
- `GET` /api/student/quiz/custom
- `GET` /api/student/quiz/progress
- `POST` /api/student/quiz/questions/{}/report
- `GET` /api/student/quiz/today
- `GET` /api/teacher/quiz-bank

✅ Every API route the screens call exists.
<!-- AUTO:evidence:daily-quiz:end -->

## Related

- [student-doubts.md](student-doubts.md)
- [curriculum.md](curriculum.md): topic coverage is the quiz's source
- [calendar.md](calendar.md): working days

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-10-27 | Feature key registered (OFF at every tier); doc created as Planned | #431 |
| 2026-10-27 | Question bank: preparation (Claude + Groq check), review, publish, teacher view, student reports | #432 |
| 2026-10-27 | Daily quiz: posting, taking it (student and parent), answers after the close, late for 7 days, notices, Platform Admin settings | #433 |
| 2026-10-27 | Reward points ledger, working-day streak, badges, weekly leaderboard, parent view and weekly report, School Admin report | #434 |
| 2026-10-29 | Questions made automatically at syllabus import (8 per topic, auto-published), subject language setting, schools' own topics, daily topic = completed since the last quiz else revision | #444 |
| 2026-10-29 | Answers and explanations right after finishing (accuracy points then too), parents get a Daily Report and a finished/missed note instead of points and ranks, Ask WLYL AI replaced by a hand-off to the AI Tutor (off until the tutor reads it), lighter requests for many students at once | #450 |
| 2026-12-24 | Question level per subject (Easy, Standard, Challenge) that follows the student's last 6 answers; the draw prefers it. Server only, points unchanged | #633 |
| 2026-12-26 | Customized quiz: a student practises the chapters they choose, private to them, answers on finishing | - |
| 2026-12-26 | "How to earn reward points" note on the results | - |
