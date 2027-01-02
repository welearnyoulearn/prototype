// Which school-portal API calls each school staff role may make (#626). Pure and Edge-safe: proxy.ts checks it to
// answer 403 straight away, and the staff session check in lib/auth.ts checks it again with the role from the
// database, so a hidden button is never the only thing standing in the way.
//
// Rules, first match wins:
//  - `self`: things every signed-in person does for themselves (sign-in, notifications, help, uploads).
//  - a permission: the caller's role must have it (lib/school/roles.ts).
// With no rule, looking (GET) is open to every school role and any change needs `portal`, which only the school
// admin, principal and vice principal have. So a route nobody listed here stays closed to the newer roles.
import { schoolCan, type SchoolPermission } from './roles'

type Need = SchoolPermission | 'self'
type Rule = { path: RegExp; need: Need; writesOnly?: boolean }

const ID = String.raw`[^/]+`
const r = (path: string, need: Need, writesOnly = true): Rule => ({ path: new RegExp(`^/api/${path}(?:/|$)`), need, writesOnly })

export const SCHOOL_API_RULES: readonly Rule[] = [
  // Everyone, for themselves.
  r('auth', 'self', false),
  r('devices', 'self'),
  r('notifications$', 'self'),
  r('usage/(?:heartbeat|track)', 'self'),
  r('help', 'self'),
  r('support/tickets', 'self'),
  r('feedback/(?:submit|voice-upload-url)', 'self'),
  r(`announcements/${ID}/(?:ack|read)`, 'self'),
  r('upload/sign', 'self'),

  // Fees: the most specific first.
  r('fees/(?:export|audit-report|audit-log|year-end/pack)', 'fees.reports', false),
  r('fees/waivers', 'fees.waive'),
  r('fees/year-end/writeoff-requests', 'fees.waive'),
  r('fees/(?:payments|day-close|upi-id/verify)', 'fees.collect'),
  // The school's own Cashfree keys decide where parents' money goes (#652).
  r('fees/cashfree', 'settings'),
  r('fees', 'fees.manage'),
  r('expenses', 'expenses', false),

  // Students and teachers. Promotion moves a whole year, so it stays with the first three roles.
  r('students/promote', 'portal'),
  r('students', 'students.edit'),
  r('school-admin/students', 'students.edit'),
  r('teachers', 'teachers.edit'),

  // Timetable (#669): looking and editing is `academics`; sending it to everyone (publishing) needs `portal`.
  r('class-timetable/circulate', 'portal'),
  r(`timetable-versions/${ID}/circulate`, 'portal'),
  r('(?:class-timetable|timetable|timetable-modes|timetable-versions|substitutes|teacher-availability|school-schedule|schedule-templates)', 'academics', false),

  // Academics.
  r('export/(?:attendance|marks)', 'academics', false),
  r('(?:classes|attendance|exams|exam-notification-settings|syllabus|school/syllabus|school/subjects|school/custom|textbooks|school-calendar)', 'academics'),
  r('notifications/nudge-teacher', 'academics'),
  // How many psychologist sessions the school's students had: counts only, no names (#671).
  r('school/expert-sessions', 'portal', false),

  // Bus routes, stops and riders, and delay messages to a route's parents (#663).
  r('school/bus', 'portal', false),

  r('announcements', 'notices'),
  // WhatsApp messages paid in credits (#696): sending is a notice; buying credits is the plan.
  r('school/whatsapp', 'notices', false),

  // Paying the school's WLYL bills online (#650).
  r('plan/bills', 'plan'),
  r('plan/whatsapp', 'plan'),

  // Downloads outside fees and academics.
  r(`(?:data-export|feedback/export|academic-years/${ID}/snapshot-export)`, 'export', false),
]

/** proxy.ts sets these on every request it lets through, overwriting anything the browser sent. */
export const SCHOOL_PATH_HEADER = 'x-wlyl-path'
export const SCHOOL_METHOD_HEADER = 'x-wlyl-method'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** The rule that decides this call, or null when the defaults apply. */
export function schoolApiNeed(pathname: string, method: string): Need | null {
  const write = !READ_METHODS.has(method.toUpperCase())
  for (const rule of SCHOOL_API_RULES) {
    if (rule.path.test(pathname) && (write || !rule.writesOnly)) return rule.need
  }
  return null
}

/** May a school staff member with this role make this call? Pages (not /api) are always allowed here. */
export function schoolMayCallApi(role: string | null | undefined, pathname: string, method: string): boolean {
  if (!pathname.startsWith('/api/')) return true
  const need = schoolApiNeed(pathname, method)
  if (need === 'self') return true
  if (need) return schoolCan(role, need)
  return READ_METHODS.has(method.toUpperCase()) || schoolCan(role, 'portal')
}
