// Experts (#666): psychologist sessions and paid online tuitions that parents book in WLYL. Pure rules, unit-tested.
//
// Who may offer what (India):
// - "Clinical psychologist" is a title only people on the RCI Central Rehabilitation Register may use (RCI Act 1992,
//   s13, and the Mental Healthcare Act 2017). A psychologist without a verified RCI number is shown as a
//   "Counselling psychologist" and must still hold a postgraduate degree in psychology.
// - RTE Act 2009 s28: a teacher in a school may not give private tuition. Tutors declare they don't teach in a school
//   for Classes 1 to 8, and can never tutor a student of a school they teach at.
// - Every tutor and psychologist has a police verification certificate checked by WLYL before approval.
// Money: WLYL's Cashfree account collects; after payment Cashfree Easy Split sends the expert's share to the expert's
// own Cashfree vendor account, so WLYL never holds the expert's money.

export const FEATURE_SESSIONS = 'expert-sessions'
export const FEATURE_TUITIONS = 'tuitions'
export const FEATURE_CAREERS = 'careers'

// Career counsellors (#671) give one-to-one online career guidance sessions, booked from Careers.
export const EXPERT_KINDS = ['psychologist', 'tutor', 'career_counsellor'] as const
export type ExpertKind = (typeof EXPERT_KINDS)[number]
/** The school feature that lets families book this kind of expert's one-to-one sessions. */
export const KIND_FEATURE: Record<ExpertKind, string> = {
  psychologist: FEATURE_SESSIONS, tutor: FEATURE_TUITIONS, career_counsellor: FEATURE_CAREERS,
}
export const KIND_LABEL: Record<ExpertKind, string> = { psychologist: 'Psychologist', tutor: 'Tutor', career_counsellor: 'Career counsellor' }
/** Where the parent comes back to after paying for each kind of session. */
export const KIND_TAB: Record<ExpertKind, string> = { psychologist: 'wellbeing', tutor: 'tuitions', career_counsellor: 'careers' }
// A tutor's one-to-one "doubt session" (#671) is always one hour.
export const DOUBT_SESSION_MINUTES = 60
export const MAX_EXPERIENCE_YEARS = 50
export const EXPERT_STATUSES = ['pending', 'approved', 'suspended'] as const
export type ExpertStatus = (typeof EXPERT_STATUSES)[number]

export const BOOKING_STATUSES = ['pending_payment', 'confirmed', 'completed', 'cancelled', 'refund_due', 'refunded'] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]
export const ENROLMENT_STATUSES = ['pending_payment', 'active', 'stopped', 'cancelled', 'refund_due', 'refunded'] as const
export type EnrolmentStatus = (typeof ENROLMENT_STATUSES)[number]

export const SESSION_MINUTES = [30, 45, 60] as const
export const MIN_FEE_RUPEES = 100
export const MAX_SESSION_FEE_RUPEES = 5000
export const MAX_MONTHLY_FEE_RUPEES = 10000
export const DEFAULT_COMMISSION_PCT = 20
export const MAX_BATCH_SEATS = 25
// A slot can be booked up to this many hours before it starts, and no later.
export const BOOK_BEFORE_HOURS = 2
// An unpaid booking holds the slot (or seat) this long.
export const HOLD_MINUTES = 20
// Cancelled by the parent this long before the start: full refund. Later: no refund.
export const FREE_CANCEL_HOURS = 24
// The session's join link shows to the child and parent from this long before the start.
export const LINK_OPENS_MINUTES = 15
export const SLOTS_AHEAD_DAYS = 30
export const TUITION_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type TuitionDay = (typeof TUITION_DAYS)[number]
export const DAY_LABEL: Record<TuitionDay, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }

export const GRADES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const

export type ExpertCheck = {
  kind: ExpertKind
  status: ExpertStatus
  rciVerified: boolean
  policeVerified: boolean
  declaredRules: boolean
  vendorId: string | null
}

/** The public title. Only a verified RCI registration earns "Clinical psychologist". */
export const expertTitle = (kind: ExpertKind, rciVerified: boolean) =>
  kind === 'tutor' ? 'Tutor' : kind === 'career_counsellor' ? 'Career counsellor'
    : rciVerified ? 'Clinical psychologist (RCI registered)' : 'Counselling psychologist'

/** What still stops this expert from taking paid bookings; empty means bookable. */
export function bookingBlockers(e: ExpertCheck): string[] {
  const out: string[] = []
  if (e.status !== 'approved') out.push(e.status === 'suspended' ? 'Suspended' : 'Not approved yet')
  if (!e.policeVerified) out.push('Police verification not checked')
  if (!e.declaredRules) out.push('Expert has not accepted the WLYL expert rules')
  if (!e.vendorId) out.push('No Cashfree vendor account for payouts')
  return out
}

/** The checks WLYL does on every expert before listing them (#671). Only that each was checked is kept, never the
 * ID number or a copy of a document. */
export type Verification = {
  idChecked: boolean; qualificationChecked: boolean; experienceChecked: boolean; experienceYears: number | null
}

/** What must be true before a platform admin can approve. */
export function approvalBlockers(e: Pick<ExpertCheck, 'kind' | 'policeVerified'> & { qualification: string | null } & Verification): string[] {
  const out: string[] = []
  if (!e.idChecked) out.push('Check a photo ID (Aadhaar, PAN, passport or driving licence) on a video call. Don’t write the number down')
  if (!e.qualification?.trim()) out.push(e.kind === 'psychologist' ? 'Add the psychology degree (MA/MSc or MPhil)' : 'Add the qualification')
  else if (!e.qualificationChecked) out.push('Check the degree certificate against the qualification')
  if (e.experienceYears === null) out.push('Add the years of experience')
  else if (!e.experienceChecked) out.push('Check proof of experience (a letter from a school, clinic or past students)')
  if (!e.policeVerified) out.push('Check the police verification certificate')
  return out
}

export const toPaise = (rupees: number) => Math.round(rupees * 100)
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

/** Splits a payment: WLYL keeps the commission (rounded to the paisa), the expert gets the rest. */
export function split(amountPaise: number, commissionPct: number) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error('amount must be a positive whole number of paise')
  if (!(commissionPct >= 0 && commissionPct <= 50)) throw new Error('commission must be 0 to 50 percent')
  const commission = Math.round((amountPaise * commissionPct) / 100)
  return { commissionPaise: commission, expertPaise: amountPaise - commission, expertPct: 100 - commissionPct }
}

export type CancelBy = 'parent' | 'expert' | 'admin'
/** What happens to the money when a paid booking is cancelled. */
export function refundOnCancel(by: CancelBy, startsAt: Date, now: Date = new Date()): 'full' | 'none' {
  if (by !== 'parent') return 'full' // the expert or WLYL cancelled: always a full refund
  return startsAt.getTime() - now.getTime() >= FREE_CANCEL_HOURS * 3_600_000 ? 'full' : 'none'
}

export const canBookSlot = (startsAt: Date, now: Date = new Date()) =>
  startsAt.getTime() - now.getTime() >= BOOK_BEFORE_HOURS * 3_600_000

export const linkVisible = (startsAt: Date, minutes: number, now: Date = new Date()) =>
  now.getTime() >= startsAt.getTime() - LINK_OPENS_MINUTES * 60_000 && now.getTime() <= startsAt.getTime() + minutes * 60_000

/** A join link must be a plain https address (Google Meet, Zoom, Teams and the like). */
export function isMeetingLink(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && !!u.hostname.includes('.') && !u.username && !u.password && v.length <= 300
  } catch { return false }
}

/** Student grades are stored as "9" or "Class 9"; compare the number only. */
export const gradeOf = (grade: string | null | undefined) => (grade ?? '').replace(/^class\s*/i, '').trim()

// Monthly tuition: a month is paid through the last day of the calendar month (India time).
export function monthKey(d: Date = new Date()) {
  const ist = new Date(d.getTime() + 330 * 60_000)
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`
}
export function nextMonthKey(month: string) {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}
export const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** From the 25th of a month, the parent can pay the next month ahead. */
export function payableMonth(paidThrough: string | null, now: Date = new Date()): string {
  const current = monthKey(now)
  if (!paidThrough || paidThrough < current) return current
  return nextMonthKey(paidThrough)
}
export function canPayAhead(paidThrough: string | null, now: Date = new Date()) {
  const current = monthKey(now)
  if (!paidThrough || paidThrough < current) return true
  if (paidThrough > current) return false
  const istDate = new Date(now.getTime() + 330 * 60_000).getUTCDate()
  return istDate >= 25
}

// Shown on every booking and enrolment screen, as the Consumer Protection (E-Commerce) Rules 2020 ask.
export const POLICY = {
  marketplace: 'WLYL lists independent psychologists and tutors. The session or class is given by the expert named, not by WLYL or your school.',
  refunds: `Cancel at least ${FREE_CANCEL_HOURS} hours before a session for a full refund. If the expert cancels or doesn't join, you get a full refund. Tuition: stopping ends the class at the end of the paid month; a month already started is not refunded unless the tutor stops the class.`,
  sessions: 'Sessions are online and are never recorded. A parent agrees for a child under 18. In an emergency, call 112 or Tele-MANAS on 14416.',
  refundTime: 'Refunds go back to the way you paid, usually within 5 to 7 working days.',
}
