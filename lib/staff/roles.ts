// WLYL staff roles (#594): who in the company may do what in Platform Admin. Pure — no DB — so the server checks,
// the menu and the tests read the same table. Schools' own staff (school_admin, principal…) are not in here.

export const PERMISSIONS = {
  overview: 'Home page with every team’s work',
  'schools.view': 'See schools and their plan',
  'schools.add': 'Add a new school',
  'schools.onboard': 'Edit a school’s details',
  'schools.reset': 'Send a school a new sign-in link',
  'schools.data': 'Open a school’s own records (students, fees, exams)',
  'schools.plan': 'Change a school’s plan, features and limits',
  'schools.delete': 'Deactivate, delete and restore schools',
  renewals: 'Work on renewals',
  billing: 'See and manage bills',
  tickets: 'Answer tickets given to their team or to them',
  'tickets.all': 'See every ticket',
  demo: 'Use the demo school sign-ins',
  'demo.edit': 'Change the demo school sign-ins',
  content: 'Syllabus, library, question bank, newspaper and quiz settings',
  help: 'Write help guides',
  pricing: 'Change plans, prices and plan features',
  usage: 'See traffic and usage',
  logs: 'See system errors and requests',
  audit: 'See the audit log',
  team: 'Add and manage WLYL staff',
  'sales.quotes': 'Make price quotes for schools and follow them up',
  'sales.quotes.all': 'See every salesperson’s quotes',
  'sales.approve': 'Approve discounts above the sales limit',
  'sales.kit': 'Open the sales kit (deck, leaflet, posters, videos)',
  'sales.kit.edit': 'Add and change sales kit items',
  'sales.settings': 'Change quote settings: GST, term discounts, discount limits, add-on prices',
  rewards: 'Run the rewards store: item list, monthly orders, parcels to schools',
  experts: 'Check and approve psychologists and tutors, and handle their payouts and refunds',
} as const
export type Permission = keyof typeof PERMISSIONS
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[]

export const STAFF_ROLES = ['founder', 'senior_manager', 'manager', 'sales_manager', 'sales', 'onboarding', 'support', 'finance', 'content', 'technical'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]
export const isStaffRole = (v: unknown): v is StaffRole => STAFF_ROLES.includes(v as StaffRole)

type RoleInfo = { label: string; about: string; rank: number; home: string; can: readonly Permission[] }
export const ROLES: Record<StaffRole, RoleInfo> = {
  founder: { label: 'Founder', about: 'Everything, including prices, deleting schools and managing managers.', rank: 4, home: '/platform-admin/home', can: ALL_PERMISSIONS },
  senior_manager: {
    label: 'Senior manager', about: 'Runs all teams. Cannot change plan prices or delete schools.', rank: 3, home: '/platform-admin/home',
    can: ALL_PERMISSIONS.filter(p => p !== 'pricing' && p !== 'schools.delete'),
  },
  manager: {
    label: 'Manager', about: 'Runs the onboarding and support teams day to day.', rank: 2, home: '/platform-admin/home',
    can: ['overview', 'schools.view', 'schools.add', 'schools.onboard', 'schools.reset', 'schools.data', 'renewals', 'demo', 'demo.edit', 'tickets', 'tickets.all', 'help', 'usage', 'team', 'rewards', 'experts'],
  },
  // The Sales section (#597) is only for the sales team and its manager; founders and senior managers see it too.
  sales_manager: {
    label: 'Sales manager', about: 'Runs the sales team: approves discounts, sees every quote and keeps the sales kit up to date.', rank: 2, home: '/platform-admin/sales',
    can: ['schools.view', 'schools.add', 'renewals', 'demo', 'tickets', 'team', 'sales.quotes', 'sales.quotes.all', 'sales.approve', 'sales.kit', 'sales.kit.edit'],
  },
  sales: {
    label: 'Sales', about: 'Makes quotes, adds the schools they win and follows up renewals.', rank: 1, home: '/platform-admin/sales',
    can: ['schools.view', 'schools.add', 'renewals', 'demo', 'tickets', 'sales.quotes', 'sales.kit'],
  },
  onboarding: { label: 'Onboarding', about: 'Adds new schools and gets them ready.', rank: 1, home: '/platform-admin', can: ['schools.view', 'schools.add', 'schools.onboard', 'schools.reset', 'schools.data', 'demo', 'tickets'] },
  support: { label: 'Support', about: 'Answers tickets and keeps the help guides right.', rank: 1, home: '/platform-admin/support', can: ['schools.view', 'schools.reset', 'demo', 'tickets', 'tickets.all', 'help'] },
  finance: { label: 'Finance', about: 'Bills, renewals and plan dates.', rank: 1, home: '/platform-admin/billing', can: ['schools.view', 'schools.plan', 'renewals', 'billing', 'tickets'] },
  content: { label: 'Content', about: 'Syllabus, library, question bank, newspaper and guides.', rank: 1, home: '/platform-admin/curriculum', can: ['content', 'help', 'tickets'] },
  technical: { label: 'Technical', about: 'System errors, traffic and technical tickets.', rank: 1, home: '/platform-admin/logs', can: ['schools.view', 'usage', 'logs', 'demo', 'tickets'] },
}

/** Any one of `need` is enough. An unknown or missing role may do nothing. */
export function can(role: StaffRole | null | undefined, need: Permission | readonly Permission[]): boolean {
  const have = role ? ROLES[role]?.can : undefined
  return !!have && (typeof need === 'string' ? [need] : need).some(p => have.includes(p))
}
export const rolesWith = (p: Permission): StaffRole[] => STAFF_ROLES.filter(r => can(r, p))

/** May `actor` create, change or switch off a person with role `target`? Never someone at their own level or above,
 *  and never a role that can do something the actor cannot. Founders may manage everyone. */
export function canManage(actor: StaffRole | null | undefined, target: StaffRole): boolean {
  if (!can(actor, 'team')) return false
  if (actor === 'founder') return true
  return ROLES[target].rank < ROLES[actor!].rank && ROLES[target].can.every(p => can(actor, p))
}
export const manageableRoles = (actor: StaffRole | null | undefined): StaffRole[] => STAFF_ROLES.filter(r => canManage(actor, r))

// Which permission opens each Platform Admin page. The longest matching path wins; a page that is not listed is closed.
type Need = Permission | readonly Permission[]
const PAGES: [path: string, need: Need][] = [
  ['/platform-admin/home', 'overview'], ['/platform-admin/demo', 'demo'],
  ['/platform-admin', 'schools.view'], ['/platform-admin/schools', 'schools.view'], ['/platform-admin/renewals', 'renewals'],
  ['/platform-admin/billing', 'billing'], ['/platform-admin/support', 'tickets'], ['/platform-admin/curriculum', 'content'],
  ['/platform-admin/library', 'content'], ['/platform-admin/question-bank', 'content'], ['/platform-admin/newspaper', 'content'],
  ['/platform-admin/daily-quiz', 'content'], ['/platform-admin/help', 'help'], ['/platform-admin/plans', 'pricing'],
  ['/platform-admin/features', 'pricing'], ['/platform-admin/usage-analytics', 'usage'], ['/platform-admin/logs', 'logs'],
  ['/platform-admin/audit', 'audit'], ['/platform-admin/team', 'team'], ['/platform-admin/rewards', 'rewards'], ['/platform-admin/experts', 'experts'],
  ['/platform-admin/whatsapp', ['billing', 'pricing', 'content']],
  ['/platform-admin/ai-addon', ['billing', 'pricing']],
  ['/platform-admin/sales', ['sales.quotes', 'sales.quotes.all']], ['/platform-admin/sales/quotes/new', 'sales.quotes'],
  ['/platform-admin/sales/kit', ['sales.kit', 'sales.kit.edit']], ['/platform-admin/sales/settings', 'sales.settings'],
]
/** The permission (or any one of several) a page needs; null when the page is not listed, which means closed. */
export function pagePermission(path: string): Need | null {
  const hit = PAGES.filter(([p]) => path === p || (p !== '/platform-admin' && path.startsWith(`${p}/`))).sort((a, b) => b[0].length - a[0].length)[0]
  return hit?.[1] ?? null
}
export function canOpenPage(role: StaffRole | null | undefined, path: string): boolean {
  const need = pagePermission(path)
  return !!need && can(role, need)
}
