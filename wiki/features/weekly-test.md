# Feature: Weekly Test & Class Ranking

**Platform Admin feature key:** `weekly-test`
**Portal:** Student, Parent
**Status:** Built. OFF at every tier until a platform admin switches it on for a school.
**Last updated:** 2026-12-26

---

## What it does

Every week each class gets one 30-question test on what it learned that week. Students take it between Sunday morning and Tuesday night. A student sees their own score and the right answers as soon as they finish. On Wednesday every student sees the ranks, their classmates' scores, and how many took part. Past tests stay in the student's history. Parents see whether their child took it, their child's score and, from Wednesday, the class rank.

## How it works

- **Timetable (IST):** opens Sunday 7:00 AM, closes Tuesday 9:00 PM, class ranks Wednesday 7:00 AM. It covers the Sunday to Saturday before the opening.
- **30 questions, the same for the whole class** (each student sees them in their own order):
  - **15 from the daily quizzes** the class was asked that week.
  - **15 new to the class**, taken from the question bank: only topics teachers marked completed that week, only questions the class has never had in a daily quiz or an earlier weekly test, spread evenly over subjects. Nothing is written by AI for this test.
- **A test every week.** When the week has fewer than 30 questions, the gap is filled in this order, never repeating a question in the same test:
  1. what is left of this week's daily quiz and bank questions
  2. the **previous week's daily quizzes** (questions not yet used in a weekly test first)
  3. daily quizzes of earlier weeks, then bank questions on topics completed earlier this school year
  4. questions the class has already had

  Topics that were not taught are never used. If the class has fewer than 30 questions in the whole year, the test is shorter and marked out of its own total. Only a class with nothing taught and no daily quiz yet has no test; it is made as soon as there is something.
- **Deadline:** checked on the server for every request. From Tuesday 9 PM starting, answering and finishing are refused. An unfinished test is marked with the answers saved before the deadline; one with no answers does not count as taking part.
- **Taking it:** every answer is saved at once, and can be changed until "Finish". Once started, the test has to be finished: it covers the menus, there is no way to close it, Back stays in it and closing the tab asks first. After a refresh or a lost connection it opens again by itself where the student was. Unanswered questions count as wrong.
- **On finishing** a student goes straight to their own score, marks per subject, and the right answers with explanations. Nothing is shown before they finish. The whole class gets the same questions, so a finished student could pass answers on while the test is open; this was weighed and accepted (2026-12-26).
- **Before Wednesday 7 AM** nobody receives a rank, a classmate's score, the highest score or the class average.
- **Ranking:** by score. Equal scores share a rank and the next rank is skipped (1, 2, 2, 4).
- **Who sees the class ranking:** students of that class (also those who missed the test) and anyone who took it with them. Never another class or school.
- **History:** every finished or closed test with score, rank and participants, plus the ones missed. Questions are copied into the test, so later changes to the bank don't alter it; it survives a change of class.
- **Parents**, the same way as the Daily Quiz: a **Weekly Test** page and a small card on the home screen. This week's test (not started, started, completed or missed) their child's own score, right answers per subject, strongest subject and the one needing practice as soon as the child finishes, and the class rank ("2 of 24") from Wednesday 7 AM, plus all past tests. Never a classmate's name or score, and no questions or answers.
- **Grades:** the grades set for the Daily Quiz (Platform Admin → Daily Quiz).
- **Notices to students** (bell, and a phone or browser alert where the student allowed them):
  - Sunday 7 AM: "Weekly test is open".
  - Reminders on Sunday 4 PM and 8 PM, and on Monday and Tuesday at 7 AM, 4 PM and 8 PM. Only students who haven't finished get them, so they stop once the test is handed in. Tuesday's say "last day" and, at 8 PM, "closes at 9 PM tonight".
  - Wednesday 7 AM: "Weekly test ranks are out", to the whole class.
  - Each goes out once. If the job runs more than 2 hours late, that reminder is skipped.
- **How exact the times are:** on Vercel's Pro plan notices go out within a minute. The Hobby plan starts a job at any moment of its UTC hour, so they can arrive up to 30 minutes before or after (the "open" and "results" ones never early, but up to 90 minutes late). The test's own opening, deadline and results time are always exact.
- **Notices to parents**, each once:
  - Sunday 7 AM: the test is open.
  - Tuesday 8 PM: one reminder, only when their child hasn't finished.
  - Tuesday about 9:30 PM: "Weekly test completed" or "Weekly test missed".
  - Wednesday 7 AM: "Weekly test ranks are out" with their child's score, rank, strongest subject and the one needing practice. Not sent for a missed test.

## Key files

| Piece | Where |
|---|---|
| Timetable, 15/15 split, ranking (pure rules) | `lib/weeklyTest/rules.ts` |
| Tables, feature seeded OFF | `lib/weeklyTest/schema.ts` |
| Making a class's 30 questions | `lib/weeklyTest/prepare.ts` |
| Taking it, results, history, the scheduled job | `lib/weeklyTest/service.ts` |
| Parent view and notices | `lib/weeklyTest/parents.ts`, `lib/weeklyTest/subjects.ts` |
| Student screen | `app/student/components/StudentWeeklyTest.tsx` |
| Parent screen and home card | `app/parent/components/ParentWeeklyTest.tsx` |
| Tests | `lib/weeklyTest/*.test.ts`, `e2e/weekly-test.spec.ts` |

## API endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/student/weekly-test` | This week's test (state, times, participants) and history |
| POST | `/api/student/weekly-test/{id}/start` | Start or carry on; the questions without the key |
| PUT | `/api/student/weekly-test/{id}/answers` | Save or change one answer |
| POST | `/api/student/weekly-test/{id}/submit` | Finish |
| GET | `/api/student/weekly-test/{id}/results` | Own score and right answers on finishing, class ranking from Wednesday 7 AM |
| GET | `/api/parent/weekly-test?student_id=` | One of the parent's own children: this week's status, own results and past tests |
| GET/POST | `/api/cron/weekly-test` | Make the tests (Sunday 6:05 AM), open notice and reminders (Sunday to Tuesday 7 AM, 4 PM, 8 PM), mark at the deadline, tell parents completed or missed, ranks notice (Wednesday 7 AM); needs `CRON_SECRET` |

The deadline and results time don't depend on the job. If the run was missed, the first student to open the page gets the test made.

## Database tables

| Table | Role |
|-------|------|
| `class_weekly_tests` | One per class per week, with its times |
| `class_weekly_test_questions` | The test's own copy of its 30 questions |
| `class_weekly_test_attempts` | One per student per test: status, score |
| `class_weekly_test_answers` | The chosen option per question |

## Needs

Question-bank questions on the topics being taught (made at syllabus import, see [daily-quiz.md](daily-quiz.md)), teachers marking topics completed, and `CRON_SECRET`.

## Not built

- Teacher and school admin views; reward points; a weekly test screen in the phone apps (a tapped alert opens Notifications there).

## Code evidence

<!-- AUTO:evidence:weekly-test:start (generated by scripts/product-docs.mjs — do not edit by hand) -->
**Code evidence** — checked against the repository on every run of `node scripts/product-docs.mjs`.

Screens: `app/student/components/StudentWeeklyTest.tsx`, `app/parent/components/ParentWeeklyTest.tsx`

API routes these screens call (all exist):
- `GET` /api/parent/weekly-test
- `GET` /api/student/weekly-test

✅ Every API route the screens call exists.
<!-- AUTO:evidence:weekly-test:end -->
