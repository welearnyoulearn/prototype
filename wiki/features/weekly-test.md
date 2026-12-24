# Feature: Weekly Test & Class Ranking

**Platform Admin feature key:** `weekly-test`
**Portal:** Student
**Status:** Built. OFF at every tier until a platform admin switches it on for a school.
**Last updated:** 2026-12-24

---

## What it does

Every week each class gets one 30-question test on what it learned that week. Students take it between Sunday morning and Tuesday night. On Thursday every student sees their score and rank, their classmates' scores and ranks, and how many took part. Past tests stay in the student's history.

## How it works

- **Timetable (IST):** opens Sunday 7:00 AM, closes Tuesday 9:00 PM, results Thursday 7:00 AM. It covers the Sunday to Saturday before the opening.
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
- **Before Thursday** nobody receives a score, rank, or correct answer, not even their own.
- **Ranking:** by score. Equal scores share a rank and the next rank is skipped (1, 2, 2, 4).
- **Who sees results:** students of that class (also those who missed the test) and anyone who took it with them. Never another class or school.
- **History:** every closed test with score, rank and participants, plus the ones missed. Questions are copied into the test, so later changes to the bank don't alter it; it survives a change of class.
- **Grades:** the grades set for the Daily Quiz (Platform Admin → Daily Quiz).
- **Notices to students** (bell, and a phone or browser alert where the student allowed them):
  - Sunday 7 AM: "Weekly test is open".
  - Reminders on Sunday 4 PM and 8 PM, and on Monday and Tuesday at 7 AM, 4 PM and 8 PM. Only students who haven't finished get them, so they stop once the test is handed in. Tuesday's say "last day" and, at 8 PM, "1 hour left".
  - Thursday 7 AM: "Weekly test results are out", to the whole class.
  - Each goes out once. If the job runs more than 2 hours late, that reminder is skipped.

## Key files

| Piece | Where |
|---|---|
| Timetable, 15/15 split, ranking (pure rules) | `lib/weeklyTest/rules.ts` |
| Tables, feature seeded OFF | `lib/weeklyTest/schema.ts` |
| Making a class's 30 questions | `lib/weeklyTest/prepare.ts` |
| Taking it, results, history, the scheduled job | `lib/weeklyTest/service.ts` |
| Student screen | `app/student/components/StudentWeeklyTest.tsx` |
| Tests | `lib/weeklyTest/*.test.ts`, `e2e/weekly-test.spec.ts` |

## API endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/student/weekly-test` | This week's test (state, times, participants) and history |
| POST | `/api/student/weekly-test/{id}/start` | Start or carry on; the questions without the key |
| PUT | `/api/student/weekly-test/{id}/answers` | Save or change one answer |
| POST | `/api/student/weekly-test/{id}/submit` | Finish |
| GET | `/api/student/weekly-test/{id}/results` | Class ranking and own answers, from Thursday 7 AM |
| GET/POST | `/api/cron/weekly-test` | Make the tests (Sunday 6:05 AM), open notice and reminders (Sunday to Tuesday 7:01 AM, 4:01 PM, 8:01 PM), mark at the deadline, results notice; needs `CRON_SECRET` |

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

- Teacher, parent and school admin views; reward points.

## Code evidence

<!-- AUTO:evidence:weekly-test:start (generated by scripts/product-docs.mjs — do not edit by hand) -->
**Code evidence** — checked against the repository on every run of `node scripts/product-docs.mjs`.

Screens: `app/student/components/StudentWeeklyTest.tsx`

API routes these screens call (all exist):
- `GET` /api/student/weekly-test

✅ Every API route the screens call exists.
<!-- AUTO:evidence:weekly-test:end -->
