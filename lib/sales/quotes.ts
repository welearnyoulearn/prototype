// The rules of a sales quote (#597): what can be saved, who may do what, and how a quote moves from draft to won.
// Pure — no DB — so the quote screens, the APIs and the tests share them.
import { z } from 'zod'
import { BOARDS } from '../schoolDetails'
import { INDIAN_STATES } from '../gst'
import { normalizeIndianMobile } from '../phone'
import { quoteInputSchema, inr, type QuoteTotals } from './calc'
import { TERM_INFO } from './settings'

export const QUOTE_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'sent', 'won', 'lost'] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]
export const STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: 'Draft', pending: 'Waiting for approval', approved: 'Approved', rejected: 'Not approved', sent: 'Sent', won: 'Won', lost: 'Lost',
}
export const OPEN_STATUSES: readonly QuoteStatus[] = ['draft', 'pending', 'approved', 'rejected', 'sent']

const text = (max: number) => z.string().trim().max(max, `Keep it to ${max} characters`)
export const quoteDetailsSchema = z.object({
  schoolName: z.string().trim().min(2, 'Enter the school’s name').max(160, 'Keep it to 160 characters'),
  contactName: text(120).default(''),
  contactPhone: z.string().trim().default('').refine(v => !v || !!normalizeIndianMobile(v), 'Enter a 10-digit Indian mobile number')
    .transform(v => (v ? normalizeIndianMobile(v)! : '')),
  contactEmail: z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email').max(160)]).default(''),
  city: text(80).default(''),
  stateCode: z.union([z.literal(''), z.string().refine(c => INDIAN_STATES.some(s => s.code === c), 'Pick a state')]).default(''),
  board: z.union([z.literal(''), z.enum(BOARDS)]).default(''),
  approxStudents: z.number().int().min(1).max(100_000).nullable().default(null),
  notes: text(2000).default(''),
})
export const quoteBodySchema = quoteDetailsSchema.extend({ input: quoteInputSchema })
export type QuoteBody = z.infer<typeof quoteBodySchema>

export const quoteActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit') }),
  z.object({ action: z.literal('approve'), note: text(500).default('') }),
  z.object({ action: z.literal('reject'), note: z.string().trim().min(3, 'Say why, so the salesperson can fix it').max(500) }),
  z.object({ action: z.literal('sent') }),
  z.object({ action: z.literal('won') }),
  z.object({ action: z.literal('lost'), reason: z.string().trim().min(3, 'Say why the school said no').max(500) }),
  z.object({ action: z.literal('reopen') }),
])
export type QuoteAction = z.infer<typeof quoteActionSchema>['action']

/** Who is acting on the quote: its owner, and whether they may approve discounts (a sales manager or above). */
export type Actor = { isOwner: boolean; canApprove: boolean }
export type QuoteState = { status: QuoteStatus; needsApproval: boolean; hasSchool: boolean; wasSent: boolean }

/** Where `action` takes the quote, or why it can't. Only the owner or someone who can approve may act at all. */
export function nextStatus(q: QuoteState, action: QuoteAction, who: Actor): { to: QuoteStatus } | { error: string } {
  if (!who.isOwner && !who.canApprove) return { error: 'Only the salesperson who made this quote, or their manager, can change it' }
  const fail = (error: string) => ({ error })
  switch (action) {
    case 'submit':
      if (q.status !== 'draft' && q.status !== 'rejected') return fail('Only a draft can be sent for approval')
      if (!q.needsApproval) return fail('This discount needs no approval: share the quote with the school')
      return { to: 'pending' }
    case 'approve':
    case 'reject':
      if (!who.canApprove) return fail('Only a sales manager can approve discounts')
      if (q.status !== 'pending') return fail('This quote is not waiting for approval')
      return { to: action === 'approve' ? 'approved' : 'rejected' }
    case 'sent':
    case 'won':
      if (q.status === 'pending') return fail('Wait for the discount to be approved first')
      if (q.status === 'rejected') return fail('The discount was not approved: change the quote and send it for approval again')
      if (q.status === 'won' || q.status === 'lost') return fail('This quote is closed. Reopen it first')
      if (q.status === 'draft' && q.needsApproval) return fail('This discount needs a sales manager’s approval first')
      if (action === 'sent' && q.status === 'sent') return fail('Already marked as sent')
      return { to: action }
    case 'lost':
      if (q.status === 'won' || q.status === 'lost') return fail('This quote is already closed')
      return { to: 'lost' }
    case 'reopen':
      if (q.status !== 'won' && q.status !== 'lost') return fail('Only a won or lost quote can be reopened')
      if (q.hasSchool) return fail('This school is already added, so the quote stays won')
      return { to: q.wasSent ? 'sent' : 'draft' }
  }
}

/** A quote can be changed until it is won or lost. A change to a quote that needs approval needs a new approval. */
export function statusAfterEdit(status: QuoteStatus, needsApproval: boolean): QuoteStatus | null {
  if (status === 'won' || status === 'lost') return null
  if (needsApproval || status === 'pending' || status === 'rejected') return 'draft'
  return status
}

export const quoteNumber = (id: number, createdAt: string) => `Q-${createdAt.slice(0, 4)}-${String(id).padStart(4, '0')}`

/** The WhatsApp message a salesperson sends the school. Plain text: WhatsApp shows *bold*. */
export function quoteMessage(q: { number: string; schoolName: string; contactName: string; validUntil: string | null; totals: QuoteTotals; sender: string; payUrl?: string | null }): string {
  const t = q.totals
  const lines = [
    `Hello${q.contactName ? ` ${q.contactName}` : ''},`,
    '',
    `Here is the WLYL quote for *${q.schoolName}* (${q.number}).`,
    '',
    ...t.lines.map(l => `• ${l.name}${l.qty > 1 ? ` × ${l.qty}` : ''}${l.detail ? ` (${l.detail})` : ''}: ${inr(l.list)}`),
    ...(t.included.length ? [`• Included: ${t.included.join(', ')}`] : []),
    ...(t.termOff ? [`• ${t.termLabel} discount (${t.termPct}%): −${inr(t.termOff)}`] : []),
    ...(t.discountOff ? [`• Special discount (${t.discountPct}%): −${inr(t.discountOff)}`] : []),
    `*${TERM_INFO[t.term].label} price: ${inr(t.net)} + GST ${inr(t.gst)} = ${inr(t.total)} ${t.per}*`,
    ...(t.once.length ? ['', ...t.once.map(o => `• ${o.name}${o.qty > 1 ? ` × ${o.qty}` : ''} (one time): ${inr(o.net)}`), `One-time total with GST: ${inr(t.onceTotal)}`] : []),
    '',
    `*First payment: ${inr(t.firstBill)}* (GST included)`,
    // The Cashfree link for it, when the salesperson made one (#657): paying it is the school's yes.
    ...(q.payUrl ? [`To go ahead, pay the first payment by UPI here: ${q.payUrl}`] : []),
    ...(q.validUntil ? [`This quote is valid until ${new Date(q.validUntil + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}.`] : []),
    '',
    `${q.sender}, WLYL`,
  ]
  return lines.join('\n')
}

/** A quote as the APIs return it. */
export type Quote = {
  id: number; number: string
  schoolName: string; contactName: string; contactPhone: string; contactEmail: string
  city: string; stateCode: string; board: string; approxStudents: number | null; notes: string
  tier: QuoteTotals['tier']; term: QuoteTotals['term']; input: z.infer<typeof quoteInputSchema>; totals: QuoteTotals; discountPct: number
  status: QuoteStatus; reviewNote: string; reviewedByName: string | null; reviewedAt: string | null; lostReason: string
  validUntil: string | null; sentAt: string | null; closedAt: string | null
  schoolId: number | null; linkedSchoolName: string | null; planSetAt: string | null
  createdBy: number | null; createdByName: string | null; createdAt: string; updatedAt: string
}
