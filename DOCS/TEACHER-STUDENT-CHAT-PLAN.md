# Teacher–Student Chat: combined plan

**Status:** D1–D9 decided (section 13); legal and counsellor points still open. Tracked in issue #556 (phases 0–4: #557–#561). No code written.
**Date:** 2026-11-28
**Based on:** `origin/dev` and `origin/feature/137-remove-ask-a-doubt` (draft PR 148). Code was read, not run.

---

## 1. Goal

| # | Requirement |
|---|---|
| 1 | The Daily Quiz **Ask your teacher** flow stays exactly as it is. |
| 2 | A student can also ask a teacher **any doubt** in a chat box (the flow removed in PR 143). |
| 3 | The chat shows **online** status, **single tick** and **double tick**. |
| 4 | A **parent can see everything** their child sends and receives. |
| 5 | The result is useful and safe for students, teachers, parents and the school. |

## 2. One "Doubts" area, two flows

| | Quiz doubts (exists) | Teacher chat (new) |
|---|---|---|
| Starts from | A reviewed quiz question | Any subject, any time |
| Shape | Question → one reply → proof question → "I understand now" | Back-and-forth messages |
| Tables | `student_doubts`, `student_doubt_events` | New `chat_*` tables |
| Rewards | Points and WLYL Stars, unchanged | None in phase 1 |
| Feature key | `student-doubts` | `teacher-chat` (new, off by default) |

Students, teachers and parents see two tabs: **Quiz doubts** and **Chat**. The quiz tables, routes, limits and rewards are not touched. Chat works even if the Daily Quiz is off.

## 3. Do not restore the old code as it was

Reuse its screens and ideas. Rebuild its server side, because the old routes have these access holes:

| Old route | Problem |
|---|---|
| `POST /api/doubts/[id]/messages` | Takes `sender_type`, `sender_id`, `sender_name` from the request, so any signed-in user of the school can post as a teacher |
| `GET /api/doubts` and `GET .../messages` | Check only the school, so a student or parent can read other students' chats |
| `DELETE /api/doubts/[id]` | Skips the owner check when `student_id` is left out |
| `PATCH .../messages`, `PATCH /api/doubts/[id]` | Trust ids from the request for close, resolve and FAQ |

**Rule for the new code:** identity always comes from the session, and every read and write checks that the caller is a participant, a linked parent, or an authorised school reviewer.

| Old feature | Plan |
|---|---|
| Threaded chat, resolve, reopen, teacher close | Keep (phase 1) |
| Pattern alert (3 students, same subject) | Keep (phase 2) |
| Class FAQ | Rebuild with names removed, teacher publishes (phase 3) |
| Automatic AI answer inside the doubt | Drop. Offer the existing AI Tutor as a separate button |
| Classmates' doubts and upvotes | Drop. It exposes one child's questions to others |
| Delete a doubt and its messages | Drop. Nothing is deleted by users |

## 4. Chat flow

1. Student taps **Ask a doubt**, picks a subject, types the question.
2. It goes to the subject teacher, else the class teacher (same routing as quiz doubts). No teacher found: the student is told, and the school sees it as unassigned.
3. Teacher and student exchange messages in that thread.
4. Teacher taps **Mark answered**. Student taps **Understood** or **Still not clear**.
5. A thread with no activity for 7 days after "answered" closes. History stays readable.

**Limits (proposed):** 3 open threads per student, 30 student messages a day, 1,000 characters a message. Only the student starts a thread. Only teachers who teach that student can reply.

**Teacher changes:** if the subject teacher changes or leaves, the thread moves to the new one with its history. At year rollover threads close.

## 5. Ticks and online status

| Shown | Meaning |
|---|---|
| 🕓 Clock | On this device, not yet saved. Retries automatically on a weak network |
| ✓ Single tick | Saved on the server |
| ✓✓ Grey double tick | The other person's app has fetched it |
| ✓✓ Blue double tick | The other person opened the thread with it on screen |

- A push notification arriving does **not** count as delivered, because the server cannot confirm it.
- A parent viewing the chat never changes any tick.
- **Online** means the person's chat screen contacted the server in the last 45 seconds. Otherwise show "Usually replies within …" or the teacher's next chat hours.
- **Decided (D2):** teacher online status shows only during school-set chat hours, and a teacher can hide it. Students can write at any time; teachers get no push outside those hours.

### How updates travel

The app runs on Vercel with no live-connection service today.

| Option | For | Against |
|---|---|---|
| **Smart polling (recommended)** | No new vendor, children's data stays in our stack | A few seconds' delay, more requests |
| Supabase Realtime | Near instant | Needs Supabase keys in the browser and new access rules; the project uses Supabase as database only |
| Ably, Pusher | Near instant, presence built in | Cost, children's data goes to another company |

Polling design: one `sync` call returns new messages, tick positions and presence. Every 5 s with a thread open, 30 s on the list, stopped when the tab is hidden.

**Load estimate:** 200 open chats × 12 calls a minute = about 40 requests a second. Before rollout: switch to the Supabase transaction pooler (`DOCS/peak-load.md`), keep `sync` out of the per-request usage and log writes in `proxy.ts`, and load-test.

## 6. Parent monitoring

| Area | Plan |
|---|---|
| What they see | Every thread, message, time, tick, teacher name, and anything hidden or reported |
| What they cannot do | Type, edit, delete, or affect ticks |
| Transparency | Student and teacher always see: "Parents and the school can see this chat" |
| Control | None. **Decided (D1): parents only view.** The school turns chat on or off |
| Notifications | Default: one line in the Daily Report. Optional: alert for each teacher reply |
| Concern | **Report to school** button on any message |
| Two parents | Both see it |
| No parent account | Proposed: chat stays off for that child until a parent is linked, so no chat goes unseen. Quiz doubts still work |

## 7. Child safety (ships in phase 1, not later)

| Risk | Control |
|---|---|
| Private contact between adult and child | Parent view, school review, no hidden or disappearing messages |
| Phone numbers, emails, ID numbers, links | Blocked with an explanation (extend `lib/studentSearch/safety.ts`) |
| Self-harm wording | Message is delivered, helpline text shown to the student, named school person alerted (decision D4) |
| Abuse or bullying | Report button for student, parent and teacher; school review queue |
| Removing evidence | No user edit or delete. A school reviewer can hide a message; it stays in the record |
| Staff browsing chats | Every school-reviewer view is logged |
| Lock-screen exposure | Push says "New reply from your teacher", never the message text |
| Telugu and Hindi wording | Word lists checked by native speakers before real students use it |
| Law (DPDP, children's data, consent) | Lawyer review before pilot, including whether view-only access is enough or verifiable parental consent is required. Start from the Student Search questions (`DOCS/student-search/REVIEW-PACK.md`) |

## 8. Technical design

**Tables** (add in `lib/db.ts`, raise `SCHEMA_VERSION`, currently 80 on `dev`; draft PR 487 also touches this file):

| Table | Holds |
|---|---|
| `chat_threads` | School, student, class, subject, teacher, title, status, last activity |
| `chat_messages` | Thread, sender, text, `client_message_id` (stops duplicates on retry), safety flag, hidden by/at |
| `chat_cursors` | Per participant: last delivered and last read message, with times |
| `chat_presence` | Last chat contact per person |
| `chat_reports` | Reports and their outcome |
| `chat_access_log` | Which school reviewer opened which thread |

Save a message while locking its thread row, so a "give me messages after X" call cannot skip one.

**Routes**

| Who | Routes |
|---|---|
| Student | `/api/student/chat` (list, start), `/[id]/messages`, `/[id]/status`, `/sync` |
| Teacher | `/api/teacher/chat` (inbox), `/[id]/messages`, `/[id]/status`, `/sync` |
| Parent | `/api/parent/chat` read-only, `/report` (report to school) |
| School | `/api/school/chat` report numbers, review queue |

**Also update:** `NotificationBell.tsx`, `lib/pushLinks.ts` (all three roles), `lib/features.ts`, teacher delete in `app/api/teachers/[id]/route.ts`, `lib/dataExport/registry.ts`, notification retention (issue 554), wiki, feature map and factbook. All controls get `data-testid`; all inputs are checked with Zod.

**Mobile apps** are separate repositories. Build web first; the apps follow using the same routes.

## 9. Real problems this should solve

| Problem | Answer | Phase |
|---|---|---|
| Shy student will not ask in class | Private chat | 1 |
| Weak network, message lost or sent twice | Saved draft, auto retry, duplicate protection | 1 |
| Teacher flooded with messages | One inbox sorted by longest waiting, limits, chat hours | 1–2 |
| Student does not know if anyone saw it | Ticks and expected reply time | 1–2 |
| Doubt ignored for days | After 2 school days, show on school dashboard and tell class teacher (issue 436) | 2 |
| Same question asked 20 times | Publish one answer to the class FAQ, names removed | 3 |
| Hard to type a maths problem | Photo of the notebook (private storage, location data removed) | 3 |
| Student thinks in Telugu or Hindi | Unicode text from day one; voice notes later, after a moderation plan | 1 / later |
| Parent cannot follow school English | Parent screen labels in Telugu and Hindi | 3 |

## 10. Wider check: improvements by role

This check used the wiki, roadmap and open issue titles. It was not a code audit of the whole product.

| For | Improvement | Value | Effort | Existing issue |
|---|---|---|---|---|
| Student | AI Tutor first, then "send this to my teacher" with the question attached | High | Medium | 438 |
| Student | Tutor remembers weak topics | High | Large | 492 |
| Student | One "My doubts" list for quiz and chat | Medium | Small | – |
| Teacher | Saved replies, chat hours | High | Small | – |
| Teacher | Reteach list from doubts and quiz misses | High | Medium | 437 |
| Teacher | Class messages readable in full | Medium | Small | 512 |
| Parent | Weekly summary: doubts asked, answered, still open | High | Small | – |
| Parent | Reliable push in the parent app | High | Medium | 133, 129 |
| School | Reply-time and unanswered report | High | Small | 436 |
| School | Topics with most doubts per class | Medium | Medium | 437 |

### Fix before a pilot

Parent monitoring needs every student to have a working parent account. These open issues block that or affect trust:

| Issue | Why it matters |
|---|---|
| 518 | Parents cannot be created after the parent portal is switched on |
| 516, 517 | Parent email clashes reject student imports |
| 519 | Students without email get no Login ID shown |
| 510 | Missing `INGEST_SECRET` blocks feature APIs in production |
| 488 | Privacy and terms pages must be live |

## 11. Phases

| Phase | Contents | Size | Done when |
|---|---|---|---|
| 0 | Decisions below, GitHub issues, legal and counsellor review started, parent-account bugs | Small | Decisions recorded |
| 1 | Chat, ticks, parent view, safety controls, school review queue, limits | Large | Access tests pass; parent sees all |
| 2 | Online status, push, chat hours, saved replies, escalation, reports, load test | Medium | One school pilot is stable |
| 3 | Class FAQ, photos, Telugu and Hindi, mobile apps | Large | Pilot feedback handled |
| 4 | Insights, tutor hand-off to teacher | Medium | – |

Parent view and safety controls are in phase 1 on purpose: chat must not reach children without them.

Each phase is split into small PRs into `dev`: schema, student, teacher, parent, school.

## 12. Tests

| Area | Must prove |
|---|---|
| Access | Another student, another school, an unlinked parent and a teacher who does not teach the student are all refused |
| Identity | Sender in the request body is ignored |
| Parent | Cannot post; viewing does not change ticks |
| Ticks | Move only forward: saved, delivered, read |
| Retry | The same message sent twice appears once |
| Switch and parent link | School switch off, or no linked parent, means no new messages; history stays visible |
| Safety | Blocked details, flagged wording, report and hide |
| Quiz flow | Existing quiz doubt tests still pass unchanged |
| Load | One class and then several schools polling at once |

## 13. Decisions (agreed 2026-11-28)

| # | Question | Decision | Still open |
|---|---|---|---|
| D1 | Must a parent switch chat on, or only be able to see it? | Parent only views | Lawyer: is view-only enough? |
| D2 | Teacher online status | Only in chat hours, teacher can hide it | – |
| D3 | Which classes get chat? | School chooses classes; pilot with higher classes | – |
| D4 | Self-harm wording | A named school person is alerted | Counsellor: what the parent sees |
| D5 | Parent alerts | Daily summary, instant optional | – |
| D6 | Who in the school may read chats? | Principal or a named safeguarding person, logged | – |
| D7 | How long to keep chats? | Current plus one academic year | Lawyer to confirm |
| D8 | Photos | Phase 3 | – |
| D9 | WLYL Stars for chat help? | Not in phase 1, to avoid rewarding message count | – |
