// The demo school (#594): where support reproduces a problem without touching a real school. Pure — browser, API and tests.
// These sign-ins are shown to staff as plain text, so they must belong to a school with invented data on the test site.
import { z } from 'zod'
import { SUPPORT_ROLES, type SupportRole } from '../support/rules'

export const DEMO_ROLE_LABEL: Record<SupportRole, string> = { 'school-admin': 'School office', teacher: 'Teacher', parent: 'Parent', student: 'Student' }
export const DEMO_SIGN_IN_PATH: Record<SupportRole, string> = { 'school-admin': '/login', teacher: '/teacher/login', parent: '/parent/login', student: '/student/login' }

/** Real schools sign in here, so a shared password may never point at it. */
export const isLiveSite = (host: string) => ['welearnyoulearn.com', 'www.welearnyoulearn.com', 'admin.welearnyoulearn.com'].includes(host.toLowerCase().replace(/\.$/, ''))

const siteUrl = z.string().trim().max(200).url('Enter the full web address, starting with https://').refine(u => {
  try { const { protocol, hostname } = new URL(u); return protocol === 'https:' || (protocol === 'http:' && hostname === 'localhost') } catch { return false }
}, 'The address must start with https://').refine(u => {
  try { return !isLiveSite(new URL(u).hostname) } catch { return false }
}, 'This is the live website. Use the test website, so no real school is opened.').transform(u => new URL(u).origin)

export const demoSchema = z.object({
  site_url: siteUrl,
  school_name: z.string().trim().min(2, 'Enter the demo school’s name').max(120),
  note: z.string().trim().max(500).default(''),
  logins: z.array(z.object({
    role: z.enum(SUPPORT_ROLES),
    login: z.string().trim().min(1, 'Enter the login').max(200),
    password: z.string().min(1, 'Enter the password').max(100),
  })).min(1, 'Add at least one sign-in').max(SUPPORT_ROLES.length)
    .refine(l => new Set(l.map(x => x.role)).size === l.length, 'Add each role once'),
})
export type Demo = z.infer<typeof demoSchema>
