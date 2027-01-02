// Single source of truth for all plan-gated features across every portal.
// `portals` lists every portal this feature key controls — most features are
// school-admin-only (the historical default before this field existed), but
// some (Digital Library, Syllabus) are genuinely shared capabilities that
// should also gate the Student/Parent app sidebars, not just the school-admin
// one. Add a portal to a feature's list to make it gate that portal too — no
// other plumbing needed, the enabled-features endpoint and each portal's nav
// filter both read this array directly.
export type Portal = 'school-admin' | 'student' | 'parent' | 'teacher'

export const ALL_FEATURES: { key: string; label: string; category: string; portals: Portal[] }[] = [
  // ── Core ─────────────────────────────────────────────────────────────────────
  { key: 'overview',           label: 'Overview Dashboard',              category: 'Core', portals: ['school-admin'] },
  { key: 'staff',              label: 'Staff Directory & Onboarding',    category: 'Core', portals: ['school-admin'] },
  { key: 'students',           label: 'Students List & Onboarding',      category: 'Core', portals: ['school-admin'] },
  { key: 'class-management',   label: 'Class Management',                category: 'Core', portals: ['school-admin'] },
  { key: 'student-portal',     label: 'Student Portal Access',           category: 'Core', portals: ['school-admin'] },
  { key: 'parent-portal',      label: 'Parent Portal Access',            category: 'Core', portals: ['school-admin'] },
  { key: 'library',            label: 'WLYL Digital Library',            category: 'Core', portals: ['school-admin', 'student', 'parent', 'teacher'] },

  // ── Scheduling ───────────────────────────────────────────────────────────────
  { key: 'attendance',         label: 'Attendance Tracking',             category: 'Scheduling', portals: ['school-admin', 'student', 'parent', 'teacher'] },
  { key: 'curriculum',         label: 'Syllabus Customizer',             category: 'Scheduling', portals: ['school-admin', 'student', 'parent', 'teacher'] },
  // Combined switch for the entire exam/marks feature — school admin's
  // create-and-release screen, teacher's marks entry/review, and the
  // student/parent results + acknowledgement views. One flag rather than
  // the old exam-schedule/results split so a school is never left in the
  // inconsistent state of admin being able to schedule exams while
  // students/parents can't see results (or vice versa) — see
  // lib/db.ts's migration for how existing schools were carried over.
  { key: 'exam-marks',         label: 'Exam Schedule & Marks',           category: 'Scheduling', portals: ['school-admin', 'student', 'parent', 'teacher'] },

  // Weekly class timetable. A new key on purpose: older databases still hold plan_features / override rows that are ON
  // for the removed 'timetable' feature (#176). Seeded OFF at every tier in lib/db.ts.
  { key: 'class-timetable',    label: 'Class Timetable',                 category: 'Scheduling', portals: ['school-admin', 'teacher', 'student', 'parent'] },

  // ── Learning ─────────────────────────────────────────────────────────────────
  // Daily Quiz + Student Doubts (epic #430). Seeded OFF at every tier in lib/db.ts until
  // launch. The doubts key is deliberately not 'doubts': older databases can still hold
  // plan_features / override rows for the removed Ask a Doubt (#137) under that name.
  { key: 'daily-quiz',         label: 'Daily Quiz & Leaderboard',        category: 'Learning', portals: ['school-admin', 'teacher', 'student', 'parent'] },
  // Weekly Test: 30 questions, Sunday 7 AM to Tuesday 9 PM, own score on finishing, class ranks on Wednesday 7 AM. Seeded OFF in lib/weeklyTest/schema.ts.
  { key: 'weekly-test',        label: 'Weekly Test & Class Ranking',     category: 'Learning', portals: ['student', 'parent'] },
  { key: 'student-doubts',     label: 'Student Doubts',                  category: 'Learning', portals: ['school-admin', 'teacher', 'student', 'parent'] },
  // Teacher Chat (#556): a student asks a teacher any doubt; parents can read it. Seeded OFF in lib/teacherChat/schema.ts.
  { key: 'teacher-chat',        label: 'Teacher Chat',                    category: 'Learning', portals: ['school-admin', 'teacher', 'student', 'parent'] },
  // Daily Newspaper. Seeded OFF at every tier in lib/newspaperSchema.ts until the pilot.
  { key: 'daily-newspaper',     label: 'Daily Newspaper',                 category: 'Learning', portals: ['student'] },
  // Rewards Marketplace (#486): spend points on stationery. Seeded OFF at every tier in lib/marketplace/schema.ts.
  { key: 'rewards-marketplace', label: 'Rewards Marketplace',             category: 'Learning', portals: ['school-admin', 'student', 'parent'] },
  // Student Search (#538). Seeded OFF at every tier; a student also needs a parent's consent.
  { key: 'student-search',      label: 'Student Search',                  category: 'Learning', portals: ['student', 'parent'] },
  // The "See Google AI answer" button inside Student Search. Seeded OFF; also needs a separate parent consent.
  { key: 'student-search-ai',   label: 'Student Search: Google AI button', category: 'Learning', portals: ['student', 'parent'] },

  // Student memory games (#582). Seeded OFF at every tier in lib/db.ts.
  { key: 'student-games',       label: 'Student Games',                   category: 'Learning', portals: ['school-admin', 'student', 'parent'] },
  // Screen Time and eye protection (#647): a parent's daily limit and a warm evening screen. Seeded OFF in lib/screenTime/schema.ts.
  { key: 'screen-time',         label: 'Screen Time & Eye Protection',    category: 'Learning', portals: ['student', 'parent'] },
  // Daily mood check-in (#656): parents get a weekly picture and same-day alerts; the school sees none of it (#671). Seeded OFF in lib/mood/schema.ts.
  { key: 'mood-checkin',        label: 'Daily Mood Check-in',             category: 'Learning', portals: ['student', 'parent'] },
  { key: 'careers',             label: 'Career Guidance (Class 8 to 10)', category: 'Learning', portals: ['student', 'parent'] },
  { key: 'bus-tracking',        label: 'Bus Tracking',                    category: 'Communication', portals: ['school-admin', 'teacher', 'parent'] },
  // WhatsApp credits (#696): schools buy credits and send approved templates. Seeded ON: nothing goes out without credits.
  { key: 'whatsapp-messaging',  label: 'WhatsApp Messaging & Credits',    category: 'Communication', portals: ['school-admin'] },
  // Stress helper (#665): a private 5-question check and calming tools; parents see a level per day. Seeded OFF in lib/stress/schema.ts.
  { key: 'stress-helper',       label: 'Stress Helper',                   category: 'Learning', portals: ['student', 'parent'] },
  // Experts (#666): parents book checked psychologists, and pay for online tuition batches, through WLYL's Cashfree. Seeded OFF in lib/experts/schema.ts.
  { key: 'expert-sessions',     label: 'Psychologist Sessions',           category: 'Learning', portals: ['school-admin', 'student', 'parent'] },
  { key: 'tuitions',            label: 'Online Tuitions',                 category: 'Learning', portals: ['student', 'parent'] },

  // ── Analytics & Intelligence ─────────────────────────────────────────────────

  // ── Communication ────────────────────────────────────────────────────────────
  { key: 'announcements',      label: 'Announcement Board',              category: 'Communication', portals: ['school-admin', 'teacher', 'student', 'parent'] },
  { key: 'feedback-management', label: 'Feedback Management',            category: 'Communication', portals: ['school-admin'] },

  // ── Finance ──────────────────────────────────────────────────────────────────
  { key: 'fee-management',     label: 'Fee Management',                  category: 'Finance', portals: ['school-admin', 'parent'] },
  { key: 'online-payments',    label: 'Online Fee Payments (UPI)',       category: 'Finance', portals: ['school-admin', 'parent'] },
  { key: 'expenses',           label: 'Expense Tracking',                category: 'Finance', portals: ['school-admin'] },

  // ── Administration ───────────────────────────────────────────────────────────
  // The school admin manages it; teachers, students and parents see it read-only (all governed by this one toggle).
  { key: 'calendar',           label: 'Academic Calendar',               category: 'Administration', portals: ['school-admin', 'teacher', 'student', 'parent'] },
  { key: 'export',             label: 'Export Data',                     category: 'Administration', portals: ['school-admin'] },
  { key: 'settings',           label: 'School Settings',                 category: 'Administration', portals: ['school-admin'] },
  { key: 'year-rollover',      label: 'Year Rollover',                   category: 'Administration', portals: ['school-admin'] },
]

export const CATEGORY_ORDER = ['Core', 'Scheduling', 'Learning', 'Analytics', 'Finance', 'Communication', 'Administration']

// Features that can be overridden per-school via school_feature_overrides,
// taking precedence over the tier-level plan_features setting.
// NOTE: 'api-monitoring' (Watchline) is deliberately NOT in ALL_FEATURES: it is not a plan feature. It is switched on
// per school only (Platform Admin -> school -> Watchline), stored as an override, and read by the logger.
export const OVERRIDABLE_FEATURE_KEYS = ['student-portal', 'parent-portal', 'api-monitoring', 'online-payments']

// A portal's nav key doesn't always match the ALL_FEATURES key that gates it
// (e.g. student/parent portals call it 'syllabus', school-admin calls the
// same underlying capability 'curriculum'). This is the single place that
// mapping lives — every portal's nav filter and the enabled-features
// endpoint both resolve through it, so a rename never needs to happen twice.
export const PORTAL_NAV_KEY_ALIASES: Record<string, string> = {
  'syllabus-tracking': 'curriculum',  // school-admin's own alias, pre-existing
  'exam-schedule': 'exam-marks',      // school-admin's nav key for the combined exam/marks feature
  'syllabus': 'curriculum',           // student/parent portals' nav key for the same capability
  'my-marks': 'exam-marks',           // student portal's results nav key
  'results': 'exam-marks',            // parent portal's results nav key
  'exams': 'exam-marks',              // parent portal's exam-calendar nav key
  'fees': 'fee-management',           // parent portal's fees nav key for the same capability
  'academic-calendar': 'calendar',    // school-admin's nav key for the Academic Calendar feature
  'timetable': 'class-timetable',     // school-admin/student portals' Timetable nav key
  'today': 'class-timetable',         // parent portal's Today's Schedule nav key
  'newspaper': 'daily-newspaper',     // student portal's Daily Newspaper nav key
  'search': 'student-search',         // student and parent portals' Search nav key
  'whatsapp': 'whatsapp-messaging',   // school-admin's WhatsApp nav key (#696)
  'games': 'student-games',            // student portal's Games nav key
  'rewards': 'rewards-marketplace',   // student/parent portals' and school admin's Rewards nav key
  'student-sessions': 'expert-sessions', // school admin's count of psychologist sessions (#671)
}
