# Feature: Help Centre

**Portal:** Public (`/help`, no login) · WLYL Help tab in School Admin, Teacher, Student and Parent · Platform Admin (`/platform-admin/help`)
**Status:** Built (v1)
**Last updated:** 2026-12-19

---

## What it does

Anyone — school admins, teachers, parents, students, or a school that has not signed up yet — can type "how do I …" or what is going wrong ("fees not showing") at `/help` and get a step-by-step guide. Guides cover the web portals and the WLYL Parent, Teacher and Student mobile apps. The WLYL team adds and edits guides in Platform Admin without a developer.

## How it works

- **Wiki layout.** Every Help Centre page has a header with the brand and a compact search, and a left sidebar listing every guide under its topic (Getting started, Students, staff & classes, Attendance, Fees & payments, Exams & results, Calendar & announcements, Learning tools). On a phone the sidebar opens from a "Browse topics" button. Guide pages have breadcrumbs, an "On this page" list of steps (wide screens), next/previous guide in the same topic and related guides.
- **WLYL Help tab.** Every portal menu has "WLYL Help" (`?tab=help`), always on for every plan. It shows only that role's guides, with search, Ask AI (answered from that role's guides only) and the support contact. A guide opens inside the portal (`&guide=<slug>`), so Back returns to the list. A school with no plan does not see its menu, so not this tab either.
- **Role pages** `/help/for/<role>` (school-admin, teacher, parent, student) list that role's guides by topic.
- **Search as you type.** All published guides are sent with the `/help` page and searched in the browser (`searchGuides` in `lib/help/guides.ts`): words are matched against the title and the guide's *keywords* (plain words people type when stuck) first, then the summary and steps. A half-typed last word matches as a prefix. Guides must match every word; if none do, the best partial matches are shown.
- **Ask.** Pressing Ask (or Enter) sends the question to `POST /api/help/ask`: the three best-matching published guides go to the AI (`completeOnce` in `lib/tutor.ts`, OmniRoute) with an instruction to answer only from them or reply `NO_ANSWER`. The answer shows above the results with links to the guides it came from. With no AI configured, no matching guide, a `NO_ANSWER`, a question flagged by the Student Search safety check (`lib/studentSearch/safety.ts`, e.g. a phone number), or 20 asks per address per hour used, the page says so and shows the search results instead.
- **Home.** A search hero with Ask and example searches, four role cards, popular guides (most viewed) and topic cards. Platform Admin guides are searchable but are not listed in the sidebar or on role pages.
- **Guide page** `/help/<slug>`: one-line answer, optional YouTube video (embedded from youtube-nocookie.com), numbered steps with an optional screenshot each, "Was this helpful?" 👍/👎. Each open counts a view.
- **Report.** When someone pauses typing for 1.5 s, the search and its result count are logged. Platform Admin → Help Centre shows the top searches and the searches with no result (last 30 days) — write those guides next — plus views and 👍/👎 per guide.
- **Editing.** Platform Admin → Help Centre: new / edit / delete guides, set the topic, reorder steps, upload a screenshot per step (Cloudinary, folder `help-screenshots`), paste a YouTube link, tick *Published*. Drafts are never shown on `/help`.
- **Seed.** The first guides ship in `lib/help/seedGuides.ts` and are inserted once per slug; edits made in Platform Admin are never overwritten by a deploy.

### Limits (v1)

- AI answers can be wrong; the page says so and links the guide. Search is word matching with a simple stemmer. Fine for hundreds of guides; switch to Postgres full-text search if it grows well past that.
- Seed guides have no screenshots or videos — the team adds them in the editor.
- English only.
- Feedback and search logging are anonymous and capped per address (one vote per guide per day; 60 logged searches per hour).

## Key files

| File | Purpose |
|------|---------|
| `app/help/layout.tsx`, `HelpSidebar.tsx`, `HeaderSearch.tsx` | Wiki shell: header, topic sidebar |
| `app/help/page.tsx`, `app/help/HelpSearch.tsx` | Home: search hero, Ask, roles, popular, topics |
| `app/help/for/[role]/page.tsx` | Guides for one role |
| `app/help/[slug]/page.tsx`, `HelpFeedback.tsx` | One guide, feedback |
| `app/components/help/PortalHelp.tsx` | The WLYL Help tab in the four portals |
| `app/help/GuideBody.tsx` | Guide summary, video and steps, shared by the page and the tab |
| `app/platform-admin/help/page.tsx` | Editor and report |
| `lib/help/guides.ts` | Types, topics, Zod schema, search, YouTube embed, Ask prompt |
| `lib/help/load.ts` | Published guides for the pages (one read per request) |
| `lib/help/schema.ts`, `lib/help/seedGuides.ts` | Tables and first guides |

## API endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/help/guides?role=` | One role's published guides and the support contact (public) |
| GET | `/api/help/guides/:slug` | One published guide; counts a view (public) |
| POST | `/api/help/ask` | AI answer from the guides, or null to show search (public) |
| POST | `/api/help/feedback` | 👍/👎 on a guide (public) |
| POST | `/api/help/search-log` | Log a search (public) |
| GET / POST | `/api/platform/help` | List guides + report / create guide (platform admin) |
| PUT / DELETE | `/api/platform/help/:id` | Update / delete guide (platform admin) |

## Database tables

| Table | Role |
|-------|------|
| `help_guides` | Guides: topic (category), content, steps (JSONB), published flag, views, 👍/👎 counts |
| `help_searches` | One row per logged search (query, result count) |

## Later phases

A ❓ button on each screen opening that screen's guide, guided in-app tours, Telugu and Hindi.

## Status history

| Date | Change | Issue |
|------|--------|-------|
| 2026-12-22 | WLYL Help tab in the School Admin, Teacher, Student and Parent portals | #590 |
| 2026-12-19 | v1: wiki layout (topic sidebar, role pages, breadcrumbs, contents), public search, AI Ask box with search fallback, guides, feedback, search report, Platform Admin editor, first guides | #590 |
