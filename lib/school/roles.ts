// School staff roles: who inside a school may do what in the school portal. Pure — no DB — so the server checks,
// the portal menu and the tests read the same table. WLYL's own staff are in lib/staff/roles.ts; teachers, students
// and parents have their own portals and are not in here.

export const SCHOOL_PERMISSIONS = {
  portal: 'Use the school portal: students, teachers, fees, exams, attendance and notices',
  settings: 'Change the school’s details, logo and receipt settings',
  'staff.manage': 'Add, switch off and re-invite school staff logins',
  'fees.year_end': 'Change the year-end fee settings',
  plan: 'See the plan, bills and usage, export the school’s data and ask to renew',
  traffic: 'See who is using the portal',
  setup: 'See the setup checklist',
  'children.chats': 'Read children’s chats with teachers',
  audit: 'See the activity log: who changed students, marks, attendance and staff logins',
} as const
export type SchoolPermission = keyof typeof SCHOOL_PERMISSIONS
export const ALL_SCHOOL_PERMISSIONS = Object.keys(SCHOOL_PERMISSIONS) as SchoolPermission[]

export const SCHOOL_ROLES = ['school_admin', 'principal', 'vice_principal'] as const
export type SchoolRole = (typeof SCHOOL_ROLES)[number]
export const isSchoolRole = (v: unknown): v is SchoolRole => SCHOOL_ROLES.includes(v as SchoolRole)

type RoleInfo = { label: string; about: string; can: readonly SchoolPermission[] }
// Today's three roles, mapped exactly as they behaved before this table existed.
export const SCHOOL_ROLE_INFO: Record<SchoolRole, RoleInfo> = {
  school_admin: { label: 'School Admin', about: 'Everything, including settings and staff logins.', can: ALL_SCHOOL_PERMISSIONS },
  principal: {
    label: 'Principal', about: 'Everything except settings and staff logins.',
    can: ['portal', 'plan', 'traffic', 'setup', 'children.chats', 'audit'],
  },
  vice_principal: { label: 'Vice Principal', about: 'The day-to-day portal.', can: ['portal'] },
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
