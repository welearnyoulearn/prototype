# Feature: Teacher Chat

**Platform Admin feature key:** `teacher-chat`
**Portal:** School Admin / Teacher / Student / Parent
**Status:** Phases 1 (#558) and 2 (#559) built, not yet piloted. The feature key is seeded OFF at every tier. Real students must not use it until the lawyer and counsellor reviews (#557) are done.
**Last updated:** 2026-11-28

---

## What it does

A student asks a teacher any doubt in a chat. Their parents can read every message. It sits beside the quiz doubts ([student-doubts.md](student-doubts.md)), which are unchanged, and does not need the Daily Quiz.

## How it works

- **Teacher list (#575):** a student first sees their class's teachers, one row per subject, plus their class teacher for general doubts. Each row shows the subject, online status, unread count and how many doubts it holds. A teacher sees one row per student and subject, longest waiting first. A parent sees the child's teachers.
- **Separate sessions:** opening a row shows its doubts one by one. Each doubt is its own session with its own answered / understood state; **New doubt** starts another.
- **From the Daily Quiz:** under each reviewed question, **Chat with your teacher** opens a new doubt with that subject's teacher (else the class teacher), with the question already typed. Nothing is sent until the student presses send. The quiz's own Ask your teacher is unchanged.
- **Mute:** a student or teacher can turn off phone alerts for one row. The bell, unread counts and school safety alerts still come.

- **Who can use it:** the school opens chat class by class. A student also needs a linked parent account. Without either, earlier chats stay readable but nothing new can be sent.
- **Routing:** the subject teacher (`class_subjects`), else the class teacher. The teacher is looked up each time, so a new subject teacher takes over the chats.
- **Student → Ask your teacher:** pick a subject and write. 3 chats waiting at a time, 30 messages a day, 1,000 characters a message.
- **Teacher → Teacher Chat:** longest-waiting first. Reply (2,000 characters), then **Mark answered**.
- **Closing:** the student taps **I understand now** (closed) or **Still not clear**. An answered chat closes after 7 days. A moved student's earlier chats are read only.
- **Ticks:** clock (not saved yet, retried), ✓ saved, ✓✓ the other side's app fetched it, blue ✓✓ they had it on screen. Parent and school reading changes no tick. Open chats refresh every 5 seconds.
- **Parent → Teacher Chats:** read only, per child, with **Report to school**.
- **School Admin → Teacher Chat** (school admin and principal): class switches, open reports, flagged chats, hide a message, close a report. Every chat opened is logged.

## Hours, alerts and follow-up (#559)

- **Chat hours:** set by the school (default 8:00 am to 6:00 pm), Monday to Saturday. Students can write at any time.
- **Online:** shown to the two chatting, only during chat hours, when the other person's chat screen was in touch in the last 45 seconds. A teacher can hide it. Parents never see it. School holidays are not taken into account.
- **Phone alerts:** students are alerted to replies; teachers only during chat hours (the bell entry is always there).
- **Parents:** one note in the evening on days with new messages; optionally an alert for each teacher reply.
- **Saved replies:** up to 20 per teacher.
- **Waiting too long:** after 2 school days without a reply the school and the class teacher are told once.
- **Several students, one subject:** at 3 students in a week the subject teacher is told once.
- **School report:** per teacher, chats waiting, over 2 school days, and the average reply time over 30 days.
- **Daily jobs:** `/api/cron/teacher-chat?run=escalate` (8:00 am India time) and `?run=summary` (6:30 pm), both need `CRON_SECRET`.
- **Cost of an open chat:** `scripts/load-teacher-chat.ts` measured about 131 refreshes a second on one local database connection; 200 open chats need 40. Production network time, the web server and the connection pooler have not been load tested.

## Safety

- Phone numbers, email addresses, 12-digit ID numbers and links are refused, for students and teachers.
- Self-harm wording is delivered, shows the student helpline numbers, and alerts the school. Other worrying wording is marked for school review. The word lists are the ones used by Student Search and are not a full content filter.
- Users cannot edit or delete messages. A hidden message disappears for the student and teacher; the parent and school still see it.
- Notifications never contain message text.

## Not built yet

| Item | Issue |
|---|---|
| Load test on staging with the transaction pooler; keeping chat refreshes out of per-request usage logging (that count feeds billing, so it needs a decision) | #559 |
| Opening the right screen from a parent or teacher app push (the student app opens the chat on a reply since #560's first part) | #560 |
| A named safeguarding teacher as reviewer (only school admin and principal today) | #556 |
| Retention clean-up (agreed: current plus one academic year) | #556 |
| Class FAQ, photos, Telugu and Hindi screen text, parent and teacher mobile apps (the student app has Teacher Chat) | #560 |

A message still waiting to be sent is lost if the page is closed; an unfinished draft is kept for the browser tab.

## Code evidence

<!-- AUTO:evidence:teacher-chat:start (generated by scripts/product-docs.mjs — do not edit by hand) -->
**Code evidence** — checked against the repository on every run of `node scripts/product-docs.mjs`.

Screens: `components/teacherChat/TeacherChat.tsx`, `components/teacherChat/ChatThread.tsx`, `components/teacherChat/ChatSettings.tsx`, `components/teacherChat/QuizChatButton.tsx`, `app/school-admin/components/SchoolTeacherChat.tsx`

API routes these screens call (all exist):
- `GET` /api/school/chat
- `PUT` /api/school/chat/classes
- `POST` /api/school/chat/messages/{}/hide
- `POST` /api/school/chat/reports/{}/resolve
- `PUT` /api/school/chat/settings
- `POST` /api/school/chat/{}/reviewed
- `POST` /api/teacher/chat/saved-replies
- `DELETE` /api/teacher/chat/saved-replies/{}
- `GET/PUT` /api/teacher/chat/settings

✅ Every API route the screens call exists.
<!-- AUTO:evidence:teacher-chat:end -->

## Tests

- Service: `TEST_DATABASE_URL=<throwaway local database> npx tsx --test lib/teacherChat/service.test.ts`, then the same for `phase2.test.ts` with its own database
- Browser: `e2e/teacher-chat.spec.ts` (local app and local database only)

## Related

- [student-doubts.md](student-doubts.md)
- Plan and decisions: issue #556

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-11-28 | Phase 1: chat, ticks, parent view, school review and safety controls, switch OFF | #558 |
| 2026-11-28 | Teacher list with separate sessions per teacher and subject, mute, quiz hand-off | #575 |
| 2026-11-28 | Phase 2: chat hours, online status, parent alerts and daily note, saved replies, escalation, reply report | #559 |
