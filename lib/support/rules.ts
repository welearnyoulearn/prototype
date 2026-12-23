// Support tickets (#590): the shapes and status rules. Pure — no DB — so the browser, the API and the tests share it.
import { z } from 'zod'

export const SUPPORT_ROLES = ['school-admin', 'teacher', 'parent', 'student'] as const
export type SupportRole = (typeof SUPPORT_ROLES)[number]

export const TICKET_CATEGORIES = ['sign-in', 'attendance', 'fees', 'exams', 'app', 'data', 'billing', 'other'] as const
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]
export const TICKET_CATEGORY_LABEL: Record<TicketCategory, string> = {
  'sign-in': 'Sign in or password', attendance: 'Attendance', fees: 'Fees and payments', exams: 'Exams and marks',
  app: 'Mobile app', data: 'Wrong or missing details', billing: 'WLYL plan and billing', other: 'Something else',
}
/** Only the school deals with WLYL about its plan. */
export const categoriesFor = (role: SupportRole): TicketCategory[] => TICKET_CATEGORIES.filter(c => c !== 'billing' || role === 'school-admin')

export const TICKET_STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]
/** What the person who raised it reads. */
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Received', in_progress: 'Being worked on', waiting: 'Waiting for your reply', resolved: 'Solved – please confirm', closed: 'Closed',
}
/** What the WLYL team reads. */
export const DESK_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'New', in_progress: 'In progress', waiting: 'Waiting for customer', resolved: 'Resolved', closed: 'Closed',
}

export const TICKET_PRIORITIES = ['normal', 'urgent'] as const
export type TicketPriority = (typeof TICKET_PRIORITIES)[number]

// Which WLYL team a ticket belongs to. Same keys as the staff roles that do the work (lib/staff/roles.ts).
export const TICKET_TEAMS = ['support', 'finance', 'onboarding', 'sales', 'content', 'technical'] as const
export type TicketTeam = (typeof TICKET_TEAMS)[number]
export const TICKET_TEAM_LABEL: Record<TicketTeam, string> = { support: 'Support', finance: 'Finance', onboarding: 'Onboarding', sales: 'Sales', content: 'Content', technical: 'Technical' }
/** Support looks at everything first, except plan and billing questions. */
export const teamForCategory = (c: TicketCategory): TicketTeam => (c === 'billing' ? 'finance' : 'support')

/** Who a ticket can be passed up to, lowest first. */
export const ESCALATION_LEVELS = ['manager', 'senior_manager', 'founder'] as const
export type EscalationLevel = (typeof ESCALATION_LEVELS)[number]
export const ESCALATION_LABEL: Record<EscalationLevel, string> = { manager: 'Manager', senior_manager: 'Senior manager', founder: 'Founder' }
export const nextLevel = (now: EscalationLevel | null): EscalationLevel | null => (now ? ESCALATION_LEVELS[ESCALATION_LEVELS.indexOf(now) + 1] ?? null : 'manager')

/** A resolved ticket nobody answers closes itself after this many days. */
export const AUTO_CLOSE_DAYS = 7
/** Hours without progress before a ticket we still have to work on counts as late. */
export const LATE_HOURS: Record<TicketPriority, number> = { urgent: 24, normal: 48 }
/** New tickets one person may raise in a day. */
export const TICKETS_PER_DAY = 10

const NUMBER_BASE = 1000
export const ticketNo = (id: number) => `WLYL-${NUMBER_BASE + id}`
/** "WLYL-1042", "wlyl 1042" or "1042" → the ticket's id, or null. */
export function ticketIdFrom(text: string): number | null {
  const m = /^\s*(?:wlyl)?[\s-]*(\d{4,9})\s*$/i.exec(text)
  const id = m ? Number(m[1]) - NUMBER_BASE : 0
  return id > 0 ? id : null
}

const phone = z.string().trim().max(20).regex(/^\+?[\d\s-]{10,20}$/, 'Enter a phone number we can call')
export const newTicketSchema = z.object({
  role: z.enum(SUPPORT_ROLES),
  category: z.enum(TICKET_CATEGORIES),
  subject: z.string().trim().min(5, 'Write a short title of at least 5 letters').max(120),
  description: z.string().trim().min(10, 'Tell us a little more about the problem').max(3000),
  phone: phone.or(z.literal('')).optional(),
  urgent: z.boolean().optional(),
  source: z.enum(['web', 'app']).default('web'),
  /** What they already asked the assistant, so nobody has to repeat it. */
  asked: z.array(z.object({ q: z.string().trim().max(200), a: z.string().trim().max(2000) })).max(10).optional(),
})
export type NewTicket = z.infer<typeof newTicketSchema>

export const ticketActionSchema = z.discriminatedUnion('action', [
  z.object({ role: z.enum(SUPPORT_ROLES), action: z.literal('reply'), message: z.string().trim().min(1, 'Write a message').max(3000) }),
  z.object({ role: z.enum(SUPPORT_ROLES), action: z.literal('close') }),
])

export const deskUpdateSchema = z.object({
  message: z.string().trim().min(1).max(3000).optional(),
  /** A private note for the team; never shown to the person. */
  internal: z.boolean().default(false),
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  team: z.enum(TICKET_TEAMS).optional(),
  /** A staff member's id, or null for "nobody yet". */
  assigned_to: z.number().int().positive().max(2147483647).nullable().optional(),
  /** Pass it up to this level, or null to give it back to the team. */
  escalated_to: z.enum(ESCALATION_LEVELS).nullable().optional(),
}).refine(u => u.message || u.status || u.priority || u.team || u.assigned_to !== undefined || u.escalated_to !== undefined, 'Nothing to change')
export type DeskUpdate = z.infer<typeof deskUpdateSchema>

/** Why the team may not make this change, or null. "Resolved" always tells the person what was done. */
export function deskUpdateProblem(current: TicketStatus, u: Pick<DeskUpdate, 'message' | 'internal' | 'status' | 'escalated_to'>): string | null {
  if (u.escalated_to && (!u.message || !u.internal)) return 'Write a private note saying what you need from them.'
  if (u.escalated_to && current === 'closed') return 'This ticket is closed. Reopen it first.'
  if (u.status === 'resolved' && current !== 'resolved' && (!u.message || u.internal)) return 'Write what you did to solve it. The person will see this message.'
  if (u.status === 'waiting' && current !== 'waiting' && (!u.message || u.internal)) return 'Write the question you need answered.'
  if (current === 'closed' && u.message && !u.internal && (!u.status || u.status === 'closed')) return 'This ticket is closed. Reopen it to send a message.'
  return null
}

/** A public answer to a new ticket means someone is on it. */
export function statusAfterDeskReply(current: TicketStatus, u: Pick<DeskUpdate, 'message' | 'internal' | 'status'>): TicketStatus {
  if (u.status) return u.status
  return u.message && !u.internal && current === 'open' ? 'in_progress' : current
}

/** The person writing again puts it back in the team's queue, unless someone is already working on it. */
export const statusAfterCustomerReply = (current: TicketStatus): TicketStatus => (current === 'waiting' || current === 'resolved' ? 'open' : current)

export type TicketSummary = { id: number; no: string; subject: string; category: TicketCategory; status: TicketStatus; priority: TicketPriority; raised_by: string; created_at: string; updated_at: string }
export type TicketMessage = { id: number; from: 'user' | 'support'; name: string; body: string; internal?: boolean; created_at: string }
export type TicketView = TicketSummary & { description: string; messages: TicketMessage[] }
