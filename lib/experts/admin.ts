// Experts (#666), WLYL side: adding and checking experts, approving them, and the money list (payouts, refunds).
import type { Pool } from 'pg'
import { INVITE_DAYS, newToken, tokenHash } from './auth-tokens'
import { approvalBlockers, bookingBlockers, expertTitle, type ExpertKind, type ExpertStatus } from './rules'
import { payExpert, type Gateway } from './payments'

type Db = Pick<Pool, 'query'>
export class AdminError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

export type NewExpert = { kind: ExpertKind; name: string; email: string; phone: string | null; qualification: string | null; subjects: string[]; rciNumber: string | null }

export async function listExperts(db: Db) {
  const { rows } = await db.query<{
    id: number; kind: ExpertKind; name: string; email: string; phone: string | null; qualification: string | null; subjects: string[]
    rci_number: string | null; rci_verified: boolean; police_verified: boolean; rules_accepted_at: Date | null; session_fee_paise: number | null
    cashfree_vendor_id: string | null; commission_pct: string; status: ExpertStatus; teaches_at_school_id: number | null; school_name: string | null
    admin_note: string | null; has_password: boolean; invite_open: boolean
    experience_years: number | null; id_checked: boolean; qualification_checked: boolean; experience_checked: boolean
  }>(
    `SELECT e.*, s.name AS school_name, e.password_hash IS NOT NULL AS has_password, COALESCE(e.invite_expires_at > NOW(), FALSE) AS invite_open
     FROM experts e LEFT JOIN schools s ON s.id = e.teaches_at_school_id ORDER BY e.status, e.created_at DESC`)
  return rows.map(e => ({
    id: e.id, kind: e.kind, name: e.name, email: e.email, phone: e.phone, qualification: e.qualification, subjects: e.subjects,
    rciNumber: e.rci_number, rciVerified: e.rci_verified, policeVerified: e.police_verified, rulesAccepted: !!e.rules_accepted_at,
    sessionFeePaise: e.session_fee_paise, vendorId: e.cashfree_vendor_id, commissionPct: Number(e.commission_pct), status: e.status,
    teachesAtSchoolId: e.teaches_at_school_id, teachesAtSchool: e.school_name, note: e.admin_note, title: expertTitle(e.kind, e.rci_verified),
    signedUp: e.has_password, inviteOpen: e.invite_open,
    experienceYears: e.experience_years, idChecked: e.id_checked, qualificationChecked: e.qualification_checked, experienceChecked: e.experience_checked,
    approvalBlockers: approvalBlockers({ kind: e.kind, policeVerified: e.police_verified, qualification: e.qualification, idChecked: e.id_checked,
      qualificationChecked: e.qualification_checked, experienceChecked: e.experience_checked, experienceYears: e.experience_years }),
    blockers: bookingBlockers({ kind: e.kind, status: e.status, rciVerified: e.rci_verified, policeVerified: e.police_verified, declaredRules: !!e.rules_accepted_at, vendorId: e.cashfree_vendor_id }),
  }))
}

/** Adds an expert and returns a one-time sign-up token for their invite link. */
export async function addExpert(db: Db, x: NewExpert) {
  const token = newToken()
  try {
    const { rows: [row] } = await db.query<{ id: number }>(
      `INSERT INTO experts (kind, name, email, phone, qualification, subjects, rci_number, invite_token_hash, invite_expires_at)
       VALUES ($1, $2, LOWER($3), $4, $5, $6, $7, $8, NOW() + make_interval(days => $9)) RETURNING id`,
      [x.kind, x.name.trim(), x.email.trim(), x.phone, x.qualification?.trim() || null, x.subjects, x.rciNumber?.trim() || null, tokenHash(token), INVITE_DAYS])
    return { id: row.id, token }
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new AdminError('An expert with this email is already listed.', 409)
    throw err
  }
}

export async function newInvite(db: Db, expertId: number) {
  const token = newToken()
  const { rowCount } = await db.query(
    `UPDATE experts SET invite_token_hash = $2, invite_expires_at = NOW() + make_interval(days => $3), updated_at = NOW() WHERE id = $1`,
    [expertId, tokenHash(token), INVITE_DAYS])
  if (!rowCount) throw new AdminError('Not found', 404)
  return token
}

export type ExpertUpdate = {
  qualification?: string | null; subjects?: string[]; rciNumber?: string | null; rciVerified?: boolean; policeVerified?: boolean
  sessionFeePaise?: number | null; vendorId?: string | null; commissionPct?: number; teachesAtSchoolId?: number | null; note?: string | null
  status?: ExpertStatus
  experienceYears?: number | null; idChecked?: boolean; qualificationChecked?: boolean; experienceChecked?: boolean
}

export async function updateExpert(db: Db, expertId: number, adminId: number, u: ExpertUpdate) {
  const { rows: [e] } = await db.query<{
    kind: ExpertKind; police_verified: boolean; qualification: string | null; rci_number: string | null
    experience_years: number | null; id_checked: boolean; qualification_checked: boolean; experience_checked: boolean
  }>(`SELECT kind, police_verified, qualification, rci_number, experience_years, id_checked, qualification_checked, experience_checked
      FROM experts WHERE id = $1`, [expertId])
  if (!e) throw new AdminError('Not found', 404)
  const next = {
    kind: e.kind, policeVerified: u.policeVerified ?? e.police_verified,
    qualification: u.qualification !== undefined ? u.qualification : e.qualification,
    rciNumber: u.rciNumber !== undefined ? u.rciNumber : e.rci_number,
    idChecked: u.idChecked ?? e.id_checked,
    // A changed qualification or experience has to be checked again.
    qualificationChecked: u.qualification !== undefined && (u.qualification?.trim() || null) !== e.qualification ? !!u.qualificationChecked : u.qualificationChecked ?? e.qualification_checked,
    experienceYears: u.experienceYears !== undefined ? u.experienceYears : e.experience_years,
    experienceChecked: u.experienceYears !== undefined && u.experienceYears !== e.experience_years ? !!u.experienceChecked : u.experienceChecked ?? e.experience_checked,
  }
  if (u.rciVerified && !next.rciNumber?.trim()) throw new AdminError('Add the RCI registration number before marking it checked.')
  if (u.status === 'approved') {
    const blockers = approvalBlockers(next)
    if (blockers.length) throw new AdminError(blockers.join('. '))
  }
  const set: string[] = []
  const args: unknown[] = [expertId]
  const put = (col: string, v: unknown) => { args.push(v); set.push(`${col} = $${args.length}`) }
  if (u.qualification !== undefined) put('qualification', u.qualification?.trim() || null)
  if (next.qualificationChecked !== e.qualification_checked) put('qualification_checked', next.qualificationChecked)
  if (u.experienceYears !== undefined) put('experience_years', u.experienceYears)
  if (next.experienceChecked !== e.experience_checked) put('experience_checked', next.experienceChecked)
  if (u.idChecked !== undefined) put('id_checked', u.idChecked)
  if (u.subjects !== undefined) put('subjects', u.subjects)
  if (u.rciNumber !== undefined) { put('rci_number', u.rciNumber?.trim() || null); if (!u.rciNumber?.trim()) put('rci_verified', false) }
  if (u.rciVerified !== undefined && (u.rciNumber === undefined || u.rciNumber?.trim())) put('rci_verified', u.rciVerified)
  if (u.policeVerified !== undefined) put('police_verified', u.policeVerified)
  if (u.sessionFeePaise !== undefined) put('session_fee_paise', u.sessionFeePaise)
  if (u.vendorId !== undefined) put('cashfree_vendor_id', u.vendorId?.trim() || null)
  if (u.commissionPct !== undefined) put('commission_pct', u.commissionPct)
  if (u.teachesAtSchoolId !== undefined) put('teaches_at_school_id', u.teachesAtSchoolId)
  if (u.note !== undefined) put('admin_note', u.note?.trim() || null)
  if (u.status !== undefined) {
    put('status', u.status)
    if (u.status === 'approved') { put('approved_at', new Date()); put('approved_by', adminId) }
  }
  if (!set.length) return
  await db.query(`UPDATE experts SET ${set.join(', ')}, updated_at = NOW() WHERE id = $1`, args)
  // A suspended expert can't take new bookings; their sign-ins end.
  if (u.status === 'suspended') await db.query(`UPDATE expert_login_sessions SET revoked_at = NOW() WHERE expert_id = $1 AND revoked_at IS NULL`, [expertId])
}

export async function listPayments(db: Db) {
  const { rows } = await db.query<{
    id: number; purpose: string; month: string | null; amount_paise: number; commission_paise: number; status: string; paid_at: Date | null
    split_status: string; split_error: string | null; refund_status: string; refund_note: string | null; cf_order_id: string | null
    expert: string; parent: string; booking_id: number | null; enrolment_id: number | null; created_at: Date
  }>(
    `SELECT p.*, e.name AS expert, pa.name AS parent FROM expert_payments p JOIN experts e ON e.id = p.expert_id JOIN parents pa ON pa.id = p.parent_id
     WHERE p.status = 'paid' ORDER BY (p.refund_status = 'due') DESC, (p.split_status = 'failed') DESC, p.paid_at DESC LIMIT 200`)
  return rows.map(p => ({
    id: p.id, purpose: p.purpose, month: p.month, amountPaise: p.amount_paise, commissionPaise: p.commission_paise, paidAt: p.paid_at?.toISOString() ?? null,
    split: p.split_status, splitError: p.split_error, refund: p.refund_status, refundNote: p.refund_note, orderId: p.cf_order_id,
    expert: p.expert, parent: p.parent, bookingId: p.booking_id, enrolmentId: p.enrolment_id,
  }))
}

/** WLYL refunded the family in the Cashfree dashboard; record it. */
export async function markRefunded(db: Db, paymentId: number, note: string | null) {
  const { rows: [p] } = await db.query<{ booking_id: number | null; enrolment_id: number | null }>(
    `UPDATE expert_payments SET refund_status = 'done', refund_note = COALESCE($2, refund_note), updated_at = NOW()
     WHERE id = $1 AND refund_status = 'due' RETURNING booking_id, enrolment_id`, [paymentId, note?.trim() || null])
  if (!p) throw new AdminError('No refund is due on this payment.', 409)
  if (p.booking_id) await db.query(`UPDATE expert_bookings SET status = 'refunded', updated_at = NOW() WHERE id = $1 AND status = 'refund_due'`, [p.booking_id])
  if (p.enrolment_id) await db.query(
    `UPDATE tuition_enrolments SET status = 'refunded', updated_at = NOW() WHERE id = $1 AND status = 'refund_due'
       AND NOT EXISTS (SELECT 1 FROM expert_payments WHERE enrolment_id = $1 AND refund_status = 'due')`, [p.enrolment_id])
}

export async function retrySplit(db: Db, gw: Gateway, paymentId: number) {
  await db.query(`UPDATE expert_payments SET split_status = 'none' WHERE id = $1 AND split_status = 'failed'`, [paymentId])
  return payExpert(db, gw, paymentId)
}
