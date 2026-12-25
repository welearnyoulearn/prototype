// Turns a school write request into audit-trail fields (#624). Pure, so it can be unit-tested.
// Only the routes listed here are audited; anything else returns null.

const INT_MAX = 2_147_483_647

export const SCHOOL_AUDIT_ACTIONS = {
  'student.add': 'Added a student',
  'student.edit': 'Edited a student',
  'student.remove': 'Removed a student',
  'student.bulk_add': 'Added students from a file',
  'student.promote': 'Promoted students',
  'student.merge_duplicates': 'Merged duplicate students',
  'student.reset_login': 'Reset a student’s login',
  'student.set_password': 'Set a student’s password',
  'teacher.edit': 'Edited a teacher',
  'teacher.remove': 'Removed a teacher',
  'teacher.bulk_add': 'Added teachers from a file',
  'marks.save': 'Saved marks',
  'marks.release': 'Released results',
  'attendance.mark': 'Marked attendance',
  'attendance.edit': 'Corrected attendance',
  'staff.add': 'Added a staff login',
  'staff.reactivate': 'Switched a staff login back on',
  'staff.switch_off': 'Switched off a staff login',
  'staff.reinvite': 'Re-sent a staff invite',
  'fees.online_keys': 'Changed the Cashfree keys for online fee payments',
} as const
export type SchoolAuditAction = keyof typeof SCHOOL_AUDIT_ACTIONS

// [method, path shape, action]. `:id` is a number in the path.
const ROUTES: [string, string, SchoolAuditAction][] = [
  ['POST', 'students', 'student.add'],
  ['PUT', 'students/:id', 'student.edit'],
  ['DELETE', 'students/:id', 'student.remove'],
  ['POST', 'students/bulk', 'student.bulk_add'],
  ['POST', 'students/promote', 'student.promote'],
  ['POST', 'students/duplicates/cleanup', 'student.merge_duplicates'],
  ['POST', 'students/:id/reset-credentials', 'student.reset_login'],
  ['POST', 'students/:id/change-password', 'student.set_password'],
  ['PUT', 'teachers/:id', 'teacher.edit'],
  ['DELETE', 'teachers/:id', 'teacher.remove'],
  ['POST', 'teachers/bulk', 'teacher.bulk_add'],
  ['POST', 'exams/:id/marks', 'marks.save'],
  ['POST', 'exams/:id/release', 'marks.release'],
  ['POST', 'attendance', 'attendance.mark'],
  ['PUT', 'attendance', 'attendance.edit'],
  ['POST', 'school-admin/staff-accounts', 'staff.add'],
  ['PATCH', 'school-admin/staff-accounts', 'staff.reactivate'],
  ['DELETE', 'school-admin/staff-accounts', 'staff.switch_off'],
  ['POST', 'school-admin/staff-accounts/resend', 'staff.reinvite'],
]

export function schoolAuditFieldsFor(method: string, pathname: string):
  { action: SchoolAuditAction; entityType: string; entityId: number | null } | null {
  const parts = pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '').split('/').filter(Boolean)
  let entityId: number | null = null
  const shape = parts.map(p => {
    if (!/^\d+$/.test(p)) return p
    const n = Number(p)
    if (entityId === null && n <= INT_MAX) entityId = n
    return ':id'
  }).join('/')
  const hit = ROUTES.find(([m, s]) => m === method.toUpperCase() && s === shape)
  if (!hit) return null
  return { action: hit[2], entityType: hit[2].split('.')[0], entityId }
}
