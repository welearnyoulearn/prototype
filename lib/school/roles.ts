// School staff roles: who inside a school may do what in the school portal. Pure — no DB — so the server checks,
// the portal menu and the tests read the same table. WLYL's own staff are in lib/staff/roles.ts; teachers, students
// and parents have their own portals and are not in here.

export const SCHOOL_PERMISSIONS = {
  portal: 'Everything else in the day-to-day portal: feedback, chat moderation, academic years and year rollover',
  'students.edit': 'Add, edit, remove and import students, and reset their logins',
  'teachers.edit': 'Add, edit, remove and import teachers, and reset their logins',
  academics: 'Classes, subjects, syllabus, exams, marks and results, attendance, calendar and textbooks',
  'fees.collect': 'Record and cancel fee payments, verify UPI payments and close the day',
  'fees.manage': 'Set up fee structures and categories, raise bills and edit dues',
  'fees.waive': 'Waive fees and ask for year-end write-offs',
  'fees.reports': 'Download fee and expense reports and the fee audit trail',
  expenses: 'See and record expenses',
  notices: 'Send and edit notices',
  export: 'Download attendance, marks, feedback and year snapshots',
  settings: 'Change the school’s details, logo and receipt settings',
  'staff.manage': 'Add, switch off and re-invite school staff logins',
  'fees.year_end': 'Change the year-end fee settings',
  plan: 'See the plan, bills and usage, export all the school’s data and ask to renew',
  traffic: 'See who is using the portal',
  setup: 'See the setup checklist',
  'children.chats': 'Read children’s chats with teachers',
  audit: 'See the activity log: who changed students, marks, attendance and staff logins',
  wellbeing: 'See children’s wellbeing alerts, mark them handled and name who responds',
} as const
export type SchoolPermission = keyof typeof SCHOOL_PERMISSIONS
export const ALL_SCHOOL_PERMISSIONS = Object.keys(SCHOOL_PERMISSIONS) as SchoolPermission[]

export const SCHOOL_ROLES = ['school_admin', 'principal', 'vice_principal', 'accountant', 'receptionist', 'academic_coordinator'] as const
export type SchoolRole = (typeof SCHOOL_ROLES)[number]
export const isSchoolRole = (v: unknown): v is SchoolRole => SCHOOL_ROLES.includes(v as SchoolRole)

type RoleInfo = { label: string; about: string; can: readonly SchoolPermission[] }
// The day-to-day areas every one of the first three roles has always had (#622 kept them unchanged).
const DAY_TO_DAY: readonly SchoolPermission[] = [
  'portal', 'students.edit', 'teachers.edit', 'academics', 'fees.collect', 'fees.manage', 'fees.waive',
  'fees.reports', 'expenses', 'notices', 'export',
]
export const SCHOOL_ROLE_INFO: Record<SchoolRole, RoleInfo> = {
  school_admin: { label: 'School Admin', about: 'Everything, including settings and staff logins.', can: ALL_SCHOOL_PERMISSIONS },
  principal: {
    label: 'Principal', about: 'Everything except settings and staff logins.',
    can: [...DAY_TO_DAY, 'plan', 'traffic', 'setup', 'children.chats', 'audit', 'wellbeing'],
  },
  vice_principal: { label: 'Vice Principal', about: 'The day-to-day portal.', can: DAY_TO_DAY },
  // The three roles approved on 23 Dec 2026 (#626). They can look at most of the portal, but change only their own area.
  accountant: {
    label: 'Accountant', about: 'Fee collection, expenses and fee reports. No waivers or full exports.',
    can: ['fees.collect', 'fees.reports', 'expenses'],
  },
  receptionist: {
    label: 'Receptionist', about: 'Student records, fee collection and notices. No waivers or exports.',
    can: ['students.edit', 'fees.collect', 'notices'],
  },
  academic_coordinator: {
    label: 'Academic Coordinator', about: 'Classes, syllabus, exams, marks and attendance. Fees view only.',
    can: ['academics'],
  },
}

/** Any one of `need` is enough. An unknown or missing role may do nothing. */
export function schoolCan(role: string | null | undefined, need: SchoolPermission | readonly SchoolPermission[]): boolean {
  const have = isSchoolRole(role) ? SCHOOL_ROLE_INFO[role].can : undefined
  return !!have && (typeof need === 'string' ? [need] : need).some(p => have.includes(p))
}
export const schoolPermissionsFor = (role: string | null | undefined): SchoolPermission[] =>
  ALL_SCHOOL_PERMISSIONS.filter(p => schoolCan(role, p))
export const schoolRoleLabel = (role: string | null | undefined): string =>
  isSchoolRole(role) ? SCHOOL_ROLE_INFO[role].label : 'School Admin'

// Which permission each school-portal menu item needs (any one is enough). Items not listed are open to every school
// role: the overview, calendar, fees (to look at), help and profile. The server enforces the same areas
// (lib/school/apiAccess.ts); hiding a menu item is only a convenience.
export const SCHOOL_NAV_NEEDS: Record<string, readonly SchoolPermission[]> = {
  attendance: ['academics'],
  timetable: ['portal'],
  'bus-tracking': ['portal'],
  'class-management': ['academics'],
  staff: ['teachers.edit', 'academics'],
  curriculum: ['academics'],
  library: ['academics'],
  'syllabus-tracking': ['academics'],
  'daily-quiz': ['academics'],
  careers: ['academics'],
  'exam-schedule': ['academics'],
  students: ['students.edit', 'academics'],
  announcements: ['notices'],
  'teacher-chat': ['children.chats'],
  'feedback-management': ['portal'],
  export: ['export'],
  settings: ['settings'],
  expenses: ['expenses'],
  'year-rollover': ['portal'],
  traffic: ['traffic'],
  activity: ['audit'],
  'mood-checkin': ['wellbeing'],
}
export function schoolNavAllowed(permissions: readonly string[], navKey: string): boolean {
  const need = SCHOOL_NAV_NEEDS[navKey]
  return !need || need.some(p => permissions.includes(p))
}
