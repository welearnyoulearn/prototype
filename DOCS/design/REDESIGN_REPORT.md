# UI/UX redesign report — December 2026

Scope: school admin, teacher, parent and platform admin portals, the public site, and the Parent and Teacher apps. The student portal and Student app keep their original look.

## Status

| Area | Status | Evidence |
|---|---|---|
| School admin, teacher, parent portals (web) | Completed | Every section opened at 1440, 768 and 390 |
| Platform admin (web) | Completed, one weak spot | Every page opened at 1440 and 390; see remaining issues |
| Public site and sign-in pages | Completed | Opened at 1440 and 390 |
| Parent app | Completed in code, not run on a phone | 27 of its 29 screens opened in a browser, 26 also in dark mode; book reader and chat thread had no test data |
| Teacher app | Completed in code, not run on a phone | All 29 screens opened in a browser, 22 also in dark mode |
| Student portal and app | Not changed, by request | Portal compared with the original on 15 screens |
| Dialogs, forms and print layouts | Partially checked | Restyled through shared components and exercised by the browser tests; not each one viewed |

"Teacher Admin" and "Parent Admin" do not exist as roles or portals in the code. The school admin portal manages teachers and parents. Staff roles that do exist: school admin, principal, vice principal, accountant, receptionist, academic coordinator.

## 1. Audit by repository

**prototype (web).** Five portals and a public site on Next.js 16, sharing one API. Problems found:

- Six unrelated sign-in palettes; primary buttons in several colours; near-black borders in places.
- Emoji used as icons in work screens.
- The active menu icon was invisible in the teacher and parent portals.
- Plain "Loading…" text.
- Content held in a narrow left column on wide screens; the platform schools table was cut off.
- Fee tabs, class view, exam schedule and year rollover broke on phones.
- The exam reminder switch had no visible knob.

**wlyl-parent-mobile.** Expo 57. Glossy gradient tiles on More did not match the rest; the tab bar differed from the Teacher app.

**wlyl-teacher-mobile.** Expo 57. "Subject teacher" was shown in pink, which reads as an error; emoji as icons; "Announcements" broke mid-word on More.

**wlyl-student-mobile.** Reviewed, design not changed.

## 2. Screens by role

All were redesigned except the student ones.

- **School admin:** overview, attendance, academic calendar, class management, staff, curriculum, library, syllabus tracking, daily quiz, exam schedule, students, announcements, teacher chat, feedback, export, settings, fee management (all tabs), expenses, year rollover, traffic, activity, help, profile.
- **Teacher:** overview, my classes, class view, my students, attendance, calendar, syllabus, quiz questions, doubts, teacher chat, library, exam schedule, announcements, profile, help.
- **Parent:** child picker, overview, attendance, results, exams, fees, syllabus, library, daily report, weekly test, teacher chats, calendar, search, announcements, profile, help.
- **Platform admin:** overview, schools and school page, curriculum, library, audit, billing, plans, features, logs, usage, support, team, security, renewals, question bank, newspaper, daily quiz, demo, sales (quotes, new quote, kit, settings), help.
- **Public:** home, all sign-in and password pages, pricing, contact, terms, privacy, refunds, help, setup, feedback form.
- **Parent app:** home, attendance, exams, exam result, fees, more, activity, birthday, book, calendar, change and forgot password, chat, search, daily report, homework, leave, library, sign-in, notices, notifications, profile, rewards, settings, syllabus, teacher chat, timetable, transport, help.
- **Teacher app:** home, attendance, attendance sheet, student attendance, classes, class view, class analytics, exam, enter and review marks, syllabus, more, announcements, birthday, calendar, change and forgot password, doubts, exam schedule, library, sign-in, my students, student, notifications, profile, quiz questions, settings, help.
- **Student (unchanged):** dashboard, daily quiz, teacher chat, newspaper, games, search, class circle, attendance, calendar, marks, syllabus, library, profile, AI hub, announcements, help.

## 3–6. Design system, components, motion

See [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

## 7. Responsive results

- Web: no sideways page scroll or page errors at 1440 or 390 in the final build, or at 768 in an earlier one.
- Apps: no sideways scroll at 390. The two home screens were also checked at 820.

## 8. Regression results

Measured after merging `dev` as of 25 December 2026 (sales portal, error handling, offline attendance, plan gating, Weekly Test).

| Check | `dev` | Redesign |
|---|---|---|
| Browser tests, full suite | 622 pass, 35 fail, 229 skipped | 622 pass, 35 fail, 229 skipped |
| Unit test files under `lib` (68, before Weekly Test was merged) | `staff/roles` fails | 67 pass, `staff/roles` fails |
| ESLint errors, web | 92 | 92 |
| TypeScript, all three changed repos | – | Clean |
| Parent app tests / lint | – | 48 pass / clean |
| Teacher app tests / lint | – | 21 pass / clean |

- The same 35 browser tests fail on both. Causes seen include test data that validation now rejects, tests written for an older home page, and undocumented API routes.
- Student portal against the original, 15 screens at 1440 and 390: at most 36 pixels differ on any screen.

## 9. Remaining issues

- The apps were checked as browser builds. Run them on a real Android phone and iPhone before release.
- Platform admin, school page: plan cards and the feature table are cramped at 390.
- Activity, homework, leave, rewards, timetable and transport in the Parent app show "Not available yet", because the server has no routes for them. This was already so.
- 35 failing browser tests and the `staff/roles` unit test, as above.
- The older `UI_PROGRESS.md` asked for fee management to be left alone. This redesign covered it, as every portal screen was in scope; its look changed, not its logic.
- No GitHub issue was opened for this work, which the repository workflow asks for.
- Teacher app, marks entry: the "Template" button label is cut short at 390.

## 10. Contracts preserved

- No change to `app/api`, `lib`, the request proxy, dependencies or the database in `prototype`. No migrations.
- No API call in the apps changed. The web portals make two extra read requests, both to existing endpoints: teacher doubts and today's attendance overview.
- Existing test ids and navigation destinations are kept. The apps gain one dependency, the Bricolage Grotesque font.

## 11. Changed files

<details><summary>prototype (209)</summary>

- `DOCS/design/DESIGN_SYSTEM.md` (new)
- `DOCS/design/REDESIGN_REPORT.md` (new)
- `app/classic.css` (new)
- `app/components/AttendanceCalendar.tsx`
- `app/components/AuthShell.tsx`
- `app/components/ForgotPasswordForm.tsx`
- `app/components/NotificationBell.tsx`
- `app/components/ParentAckTracker.tsx`
- `app/components/PortalLanding.tsx`
- `app/components/SchoolCalendarView.tsx`
- `app/components/TestCalendar.tsx`
- `app/components/TopicContentViewer.tsx`
- `app/components/attendance-dashboard/ClassDashboard.tsx`
- `app/components/attendance-dashboard/StudentModal.tsx`
- `app/components/gamification/RewardsPanel.tsx`
- `app/components/help/HelpChat.tsx`
- `app/components/help/HelpTickets.tsx`
- `app/components/help/PortalHelp.tsx`
- `app/components/library/DigitalLibrary.tsx`
- `app/components/ulearn/BulkImportPanel.tsx`
- `app/components/ulearn/primitives.tsx`
- `app/components/ulearn/theme.ts`
- `app/feedback/[code]/FeedbackWizard.tsx`
- `app/feedback/[code]/advancedFormVisuals.ts`
- `app/feedback/[code]/genz.tsx`
- `app/feedback/[code]/palette.ts` (new)
- `app/feedback/[code]/roleVisuals.ts`
- `app/feedback/[code]/steps/AdvancedFormStep.tsx`
- `app/feedback/[code]/steps/AdvancedFormTypeStep.tsx`
- `app/feedback/[code]/steps/CategoryPickerStep.tsx`
- `app/feedback/[code]/steps/FollowupStep.tsx`
- `app/feedback/[code]/steps/IdentityStep.tsx`
- `app/feedback/[code]/steps/RatingStep.tsx`
- `app/feedback/[code]/steps/ThankYouStep.tsx`
- `app/feedback/[code]/steps/VoiceRecorder.tsx`
- `app/feedback/[code]/steps/WelcomeStep.tsx`
- `app/feedback/[code]/steps/WizardButtons.tsx`
- `app/globals.css`
- `app/help/Breadcrumbs.tsx`
- `app/help/GuideBody.tsx`
- `app/help/GuideCard.tsx`
- `app/help/HeaderSearch.tsx`
- `app/help/HelpSearch.tsx`
- `app/help/HelpSidebar.tsx`
- `app/help/[slug]/HelpFeedback.tsx`
- `app/help/[slug]/page.tsx`
- `app/help/for/[role]/page.tsx`
- `app/help/layout.tsx`
- `app/help/page.tsx`
- `app/layout.tsx`
- `app/login/page.tsx`
- `app/not-found.tsx`
- `app/parent/components/ParentDailyReport.tsx`
- `app/parent/components/ParentProfile.tsx`
- `app/parent/components/ParentSearch.tsx`
- `app/parent/components/ParentSyllabus.tsx`
- `app/parent/components/ParentWeeklyTest.tsx`
- `app/parent/login/page.tsx`
- `app/parent/page.tsx`
- `app/parent/reset-password/page.tsx`
- `app/parent/translations.ts`
- `app/platform-admin/audit/page.tsx`
- `app/platform-admin/billing/page.tsx`
- `app/platform-admin/components/AddSchoolWizard.tsx`
- `app/platform-admin/components/PlatformAdminShell.tsx`
- `app/platform-admin/components/SchoolDetailsPanel.tsx`
- `app/platform-admin/curriculum/page.tsx`
- `app/platform-admin/daily-quiz/page.tsx`
- `app/platform-admin/demo/page.tsx`
- `app/platform-admin/features/page.tsx`
- `app/platform-admin/help/page.tsx`
- `app/platform-admin/home/page.tsx`
- `app/platform-admin/logs/page.tsx`
- `app/platform-admin/newspaper/page.tsx`
- `app/platform-admin/page.tsx`
- `app/platform-admin/plans/page.tsx`
- `app/platform-admin/question-bank/page.tsx`
- `app/platform-admin/renewals/page.tsx`
- `app/platform-admin/sales/components/QuoteForm.tsx`
- `app/platform-admin/sales/components/QuoteSummary.tsx`
- `app/platform-admin/sales/components/status.ts`
- `app/platform-admin/sales/kit/page.tsx`
- `app/platform-admin/sales/page.tsx`
- `app/platform-admin/sales/quotes/[id]/page.tsx`
- `app/platform-admin/sales/settings/page.tsx`
- `app/platform-admin/schools/[id]/page.tsx`
- `app/platform-admin/security/page.tsx`
- `app/platform-admin/support/page.tsx`
- `app/platform-admin/team/page.tsx`
- `app/platform-admin/usage-analytics/page.tsx`
- `app/portal.css`
- `app/pricing/page.tsx`
- `app/reset-password/page.tsx`
- `app/school-admin/components/AcademicCalendar.tsx`
- `app/school-admin/components/AnnouncementBoard.tsx`
- `app/school-admin/components/AttendanceAbsentees.tsx`
- `app/school-admin/components/AttendanceDashboard.tsx`
- `app/school-admin/components/AttendanceOverviewDashboard.tsx`
- `app/school-admin/components/AttendanceTodayPanel.tsx`
- `app/school-admin/components/ClassManagement.tsx`
- `app/school-admin/components/CommandBar.tsx`
- `app/school-admin/components/CurriculumCustomizer.tsx`
- `app/school-admin/components/ExamSchedule.tsx`
- `app/school-admin/components/ExpenseManagement.tsx`
- `app/school-admin/components/ExportCenter.tsx`
- `app/school-admin/components/ExportReportCards.tsx`
- `app/school-admin/components/FeeManagement.tsx`
- `app/school-admin/components/FeedbackManagement.tsx`
- `app/school-admin/components/Overview.tsx`
- `app/school-admin/components/SchoolActivity.tsx`
- `app/school-admin/components/SchoolDailyQuiz.tsx`
- `app/school-admin/components/SchoolDoubts.tsx`
- `app/school-admin/components/SchoolSettings.tsx`
- `app/school-admin/components/SchoolTeacherChat.tsx`
- `app/school-admin/components/SchoolTraffic.tsx`
- `app/school-admin/components/SetupChecklist.tsx`
- `app/school-admin/components/StaffOnboarding.tsx`
- `app/school-admin/components/StaffProfile.tsx`
- `app/school-admin/components/StudentOnboarding.tsx`
- `app/school-admin/components/StudentProfile.tsx`
- `app/school-admin/components/StudentsManagement.tsx`
- `app/school-admin/components/SyllabusTracking.tsx`
- `app/school-admin/components/TeachersManagement.tsx`
- `app/school-admin/components/TextbookLibrary.tsx`
- `app/school-admin/components/YearEndResponsibilities.tsx`
- `app/school-admin/components/YearRollover.tsx`
- `app/school-admin/components/fee-management/AmendFeeDialog.tsx`
- `app/school-admin/components/fee-management/FeeArchiveTab.tsx`
- `app/school-admin/components/fee-management/FeeCollectTab.tsx`
- `app/school-admin/components/fee-management/FeeDayClosePanel.tsx`
- `app/school-admin/components/fee-management/FeeLeaversTab.tsx`
- `app/school-admin/components/fee-management/FeeOverviewTab.tsx`
- `app/school-admin/components/fee-management/FeePassbookTab.tsx`
- `app/school-admin/components/fee-management/FeeReportsTab.tsx`
- `app/school-admin/components/fee-management/FeeSetupTab.tsx`
- `app/school-admin/components/fee-management/FeeYearEndTab.tsx`
- `app/school-admin/components/fee-management/LoadErrorBanner.tsx`
- `app/school-admin/components/fee-management/OpenDuesRegister.tsx`
- `app/school-admin/components/fee-management/YearEndChecklist.tsx`
- `app/school-admin/components/fee-management/feeTypeColor.ts`
- `app/school-admin/components/feedback/DeleteQrPointDialog.tsx`
- `app/school-admin/components/feedback/FeedbackCategoryEditor.tsx`
- `app/school-admin/components/feedback/FeedbackDashboardTab.tsx`
- `app/school-admin/components/feedback/FeedbackIssueTable.tsx`
- `app/school-admin/components/feedback/FeedbackQrPointsTab.tsx`
- `app/school-admin/components/feedback/FeedbackQrPoster.tsx`
- `app/school-admin/components/feedback/FeedbackSubmissionsTab.tsx`
- `app/school-admin/components/feedback/FolderMaintenance.tsx`
- `app/school-admin/components/feedback/PosterShareCard.tsx`
- `app/school-admin/components/feedback/QrFormPreview.tsx`
- `app/school-admin/components/feedback/QrPointEditor.tsx`
- `app/school-admin/components/feedback/SubmissionDetailSheet.tsx`
- `app/school-admin/components/feedback/SubmissionList.tsx`
- `app/school-admin/components/feedback/renderFeedbackPoster.ts`
- `app/school-admin/page.tsx`
- `app/setup/page.tsx`
- `app/student/StudentFontScope.tsx`
- `app/student/page.tsx`
- `app/teacher/components/ClassView.tsx`
- `app/teacher/components/ExamMarks.tsx`
- `app/teacher/components/MyClasses.tsx`
- `app/teacher/components/MyStudents.tsx`
- `app/teacher/components/SmartSnapshot.tsx`
- `app/teacher/components/StudentDetail.tsx`
- `app/teacher/components/TeacherDoubts.tsx`
- `app/teacher/components/TeacherLibrary.tsx`
- `app/teacher/components/TeacherProfile.tsx`
- `app/teacher/components/TeacherQuizBank.tsx`
- `app/teacher/components/TeacherSyllabus.tsx`
- `app/teacher/components/attendance/ClassPicker.tsx`
- `app/teacher/components/attendance/HistoryView.tsx`
- `app/teacher/components/attendance/MarkSheet.tsx`
- `app/teacher/page.tsx`
- `app/teacher/reset-password/page.tsx`
- `app/tokens.css` (new)
- `components/ErrorScreen.tsx`
- `components/announcements/AnnouncementComposer.tsx`
- `components/announcements/NoticeCenter.tsx`
- `components/announcements/NoticeModal.tsx`
- `components/brand/WlylMark.tsx` (new)
- `components/legal/LegalPage.tsx`
- `components/loaders/FullPageLoader.tsx`
- `components/loaders/types.ts`
- `components/portal/FeatureLauncher.tsx`
- `components/portal/FeatureLauncherButton.tsx`
- `components/portal/PageHeader.tsx` (new)
- `components/portal/StatTile.tsx` (new)
- `components/portal/StudentLauncherButton.tsx` (new)
- `components/portal/sectionHues.ts`
- `components/school/SchoolDetailsFields.tsx`
- `components/teacherChat/ChatThread.tsx`
- `components/teacherChat/TeacherChat.tsx`
- `components/ui/InfoTip.tsx`
- `components/ui/alert-dialog.tsx`
- `components/ui/button.tsx`
- `components/ui/card.tsx`
- `components/ui/dialog.tsx`
- `components/ui/dropdown-menu.tsx`
- `components/ui/empty-state.tsx`
- `components/ui/glyph.tsx` (new)
- `components/ui/grades-multiselect.tsx`
- `components/ui/input.tsx`
- `components/ui/loading.tsx` (new)
- `components/ui/popover.tsx`
- `components/ui/select.tsx`
- `components/ui/sheet.tsx`
- `components/ui/tooltip.tsx`
- `wiki/features/feedback-management.md`
- `wiki/tasks/completed.md`

</details>

<details><summary>wlyl-parent-mobile (21)</summary>

- `package.json`
- `pnpm-lock.yaml`
- `src/app/(tabs)/_layout.tsx`
- `src/app/(tabs)/attendance.tsx`
- `src/app/(tabs)/index.tsx`
- `src/app/(tabs)/more.tsx`
- `src/app/_layout.tsx`
- `src/app/activity.tsx`
- `src/app/exam/[id].tsx`
- `src/app/forgot-password.tsx`
- `src/app/homework.tsx`
- `src/app/login.tsx`
- `src/app/profile.tsx`
- `src/app/rewards.tsx`
- `src/app/settings.tsx`
- `src/components/auth-shell.tsx`
- `src/components/child-header.tsx`
- `src/components/quick-links.tsx`
- `src/components/ui.tsx`
- `src/components/wlyl-help.tsx`
- `src/global.css`

</details>

<details><summary>wlyl-teacher-mobile (26)</summary>

- `package.json`
- `pnpm-lock.yaml`
- `src/app/(tabs)/_layout.tsx`
- `src/app/(tabs)/attendance.tsx`
- `src/app/(tabs)/index.tsx`
- `src/app/(tabs)/more.tsx`
- `src/app/_layout.tsx`
- `src/app/attendance/sheet.tsx`
- `src/app/class/[id]/exam/[examId]/index.tsx`
- `src/app/class/[id]/index.tsx`
- `src/app/forgot-password.tsx`
- `src/app/library/index.tsx`
- `src/app/login.tsx`
- `src/app/quiz-bank.tsx`
- `src/app/settings.tsx`
- `src/app/student/[id].tsx`
- `src/components/auth-shell.tsx`
- `src/components/charts.tsx`
- `src/components/class-attendance.tsx`
- `src/components/class-card.tsx`
- `src/components/exam-list.tsx`
- `src/components/tab-header.tsx`
- `src/components/ui.tsx`
- `src/components/wlyl-help.tsx`
- `src/global.css`
- `src/lib/dates.ts`

</details>
