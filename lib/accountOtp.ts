// Password reset by a WhatsApp code for students, teachers and school staff (school admin, principal, vice
// principal). Parents have their own flow (lib/otp.ts, by phone number: one number can own several parent
// accounts). Here the person types their LOGIN (email, or a student's roll number / email); the code goes to
// the WhatsApp number on that account — a student without one gets it on a parent's number. A correct code
// is traded for the same one-hour reset token the email link uses, and the user finishes on the existing
// "set a new password" page of their portal (same password rules, all sessions signed out).
//
// Like the parent flow: every request gets a challenge id whether or not the account exists or has a number,
// so neither the response nor the timing tells anyone which logins are real; the code is sent after the
// response; 5 minutes, single use, 5 attempts, cooldown and hourly limits, and a daily cap on real sends.
import { randomUUID } from 'crypto'
import pool from './db'
import { normalizePhone } from './phone'
import { generateOtpCode, hashOtp, verifyOtp } from './otpCrypto'
import { OTP_DAILY_SEND_CAP, OTP_MAX_ATTEMPTS, OTP_RESEND_COOLDOWN_SECONDS, OTP_TTL_MINUTES, otpSecret } from './otp'
import { issueResetToken, type ResetRole } from './passwordReset'
import { sendWhatsappOtp } from './whatsapp'
import { STAFF_ROLES } from './staffAccounts'

export type OtpAccountRole = 'student' | 'teacher' | 'staff'
export const OTP_ACCOUNT_ROLES: OtpAccountRole[] = ['student', 'teacher', 'staff']
const PURPOSE: Record<OtpAccountRole, string> = { student: 'student_password_reset', teacher: 'teacher_password_reset', staff: 'staff_password_reset' }
const RESET_ROLE: Record<OtpAccountRole, ResetRole> = { student: 'student', teacher: 'teacher', staff: 'user' }
// Where the person finishes: their portal's existing reset page.
const RESET_PAGE: Record<OtpAccountRole, string> = { student: '/student/reset-password', teacher: '/teacher/reset-password', staff: '/reset-password' }
const MAX_SENDS_PER_ACCOUNT_PER_HOUR = 3

type Account = { id: number; schoolId: number; name: string | null; phone: string }

// The account behind a login, and the WhatsApp number its code goes to. null = no such active account, or
// no number on file (then nothing is sent — the person uses the email link instead).
export async function findAccount(role: OtpAccountRole, login: string): Promise<Account | null> {
  const l = login.trim()
  if (!l) return null
  if (role === 'teacher') {
    const { rows } = await pool.query<{ id: number; school_id: number; name: string; phone: string | null }>(
      `SELECT id, school_id, name, phone FROM teachers
        WHERE LOWER(email) = LOWER($1) AND removed_at IS NULL AND COALESCE(status, 'active') = 'active'`, [l])
    const t = rows.length === 1 ? rows[0] : null
    const phone = t?.phone ? normalizePhone(t.phone) : null
    return t && phone ? { id: t.id, schoolId: t.school_id, name: t.name, phone } : null
  }
  if (role === 'staff') {
    const { rows } = await pool.query<{ id: number; school_id: number; name: string | null; phone: string | null }>(
      `SELECT u.id, u.school_id, COALESCE(p.full_name, u.full_name) AS name, p.phone
         FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
        WHERE LOWER(u.email) = LOWER($1) AND u.role = ANY($2) AND u.school_id IS NOT NULL AND COALESCE(u.status, 'active') = 'active'`,
      [l, STAFF_ROLES])
    const u = rows.length === 1 ? rows[0] : null
    const phone = u?.phone ? normalizePhone(u.phone) : null
    return u && phone ? { id: u.id, schoolId: u.school_id, name: u.name, phone } : null
  }
  // Student: by roll number (their login) or email; exactly one active match, as on the email flow.
  const { rows } = await pool.query<{ id: number; school_id: number; name: string; phone: string | null; parent_phone: string | null }>(
    `SELECT s.id, s.school_id, s.name, s.phone,
            (SELECT p.phone FROM student_parents sp JOIN parents p ON p.id = sp.parent_id
              WHERE sp.student_id = s.id AND p.phone IS NOT NULL AND p.phone <> '' ORDER BY p.id LIMIT 1) AS parent_phone
       FROM students s
      WHERE (LOWER(s.roll_number) = LOWER($1) OR LOWER(s.email) = LOWER($1)) AND s.status = 'active'`, [l])
  const s = rows.length === 1 ? rows[0] : null
  const phone = s ? normalizePhone(s.phone ?? '') ?? normalizePhone(s.parent_phone ?? '') : null
  return s && phone ? { id: s.id, schoolId: s.school_id, name: s.name, phone } : null
}

export type SendResult = { ok: true; challengeId: string } | { ok: false; retryAfter: number; message: string }

// Step 1. Limits are per account (cooldown, 3 an hour) and a daily cap on real sends; per-IP and per-login
// limits are applied by the route (lib/authRateLimit). The caller sends `deliver` AFTER responding.
export async function startAccountOtp(role: OtpAccountRole, login: string, ip: string): Promise<SendResult & { deliver?: () => Promise<void> }> {
  const account = await findAccount(role, login)
  if (account) {
    const { rows: [last] } = await pool.query<{ age: number | null; hour: number; wait: number | null }>(
      `SELECT EXTRACT(EPOCH FROM (NOW() - MAX(created_at)))::int AS age,
              COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour')::int AS hour,
              CEIL(EXTRACT(EPOCH FROM (MIN(created_at) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour') + INTERVAL '1 hour' - NOW())))::int AS wait
         FROM otp_challenges WHERE account_role = $1 AND account_id = $2`, [role, account.id])
    if (last?.age != null && last.age < OTP_RESEND_COOLDOWN_SECONDS) {
      return { ok: false, retryAfter: OTP_RESEND_COOLDOWN_SECONDS - last.age, message: 'Please wait before requesting another code.' }
    }
    if ((last?.hour ?? 0) >= MAX_SENDS_PER_ACCOUNT_PER_HOUR) {
      return { ok: false, retryAfter: Math.max(last?.wait ?? 3600, 1), message: 'Too many codes requested. Please try again later or use the email link.' }
    }
    const { rows: [daily] } = await pool.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM otp_challenges
        WHERE (cardinality(parent_ids) > 0 OR account_id IS NOT NULL) AND created_at > NOW() - INTERVAL '24 hours'`)
    if (daily.c >= OTP_DAILY_SEND_CAP) {
      return { ok: false, retryAfter: 3600, message: 'Codes are temporarily unavailable. Please use the email link or contact your school.' }
    }
  }
  const id = randomUUID()
  const code = generateOtpCode()
  await pool.query(
    `INSERT INTO otp_challenges (id, purpose, phone, code_hash, ip, expires_at, account_role, account_id)
     VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(mins => $6), $7, $8)`,
    // Salted with the challenge id: a code can only ever be used for this challenge.
    [id, PURPOSE[role], account?.phone ?? '', hashOtp(code, id, otpSecret()), ip.slice(0, 64), OTP_TTL_MINUTES, account ? role : null, account?.id ?? null])
  if (!account) return { ok: true, challengeId: id }
  return {
    ok: true, challengeId: id,
    deliver: async () => {
      const r = await sendWhatsappOtp({ to: account.phone, code, schoolId: account.schoolId, recipientName: account.name, purpose: `${role}_otp` })
      await pool.query(`UPDATE otp_challenges SET send_status = $2, send_error = $3 WHERE id = $1`,
        [id, r.ok ? 'sent' : 'failed', r.ok ? null : r.reason.slice(0, 300)])
      if (!r.ok) console.error(`[account-otp] ${role} send failed: ${r.reason}`)
    },
  }
}

export type VerifyResult =
  | { ok: true; resetUrl: string }
  | { ok: false; reason: 'expired' | 'locked' | 'incorrect'; message: string; attemptsLeft?: number }

// Step 2. A correct code is consumed once and traded for the normal reset token; the person continues on
// their portal's reset page. Attempts are counted before comparing, atomically.
export async function verifyAccountOtp(role: OtpAccountRole, challengeId: string, code: string): Promise<VerifyResult> {
  const { rows: [c] } = await pool.query<{ code_hash: string; account_id: number | null }>(
    `SELECT code_hash, account_id FROM otp_challenges
      WHERE id = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > NOW()`, [challengeId, PURPOSE[role]])
  if (!c) return { ok: false, reason: 'expired', message: 'That code has expired. Please request a new one.' }
  const { rows: [counted] } = await pool.query<{ attempts: number }>(
    `UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = $1 AND attempts < $2 RETURNING attempts`, [challengeId, OTP_MAX_ATTEMPTS])
  if (!counted) return { ok: false, reason: 'locked', message: 'Too many wrong attempts. Please request a new code.' }
  // A challenge without an account was never sent, so no code can match it.
  if (!c.account_id || !verifyOtp(code, challengeId, otpSecret(), c.code_hash)) {
    const left = OTP_MAX_ATTEMPTS - counted.attempts
    return left > 0
      ? { ok: false, reason: 'incorrect', message: `Incorrect code. ${left} ${left === 1 ? 'try' : 'tries'} left.`, attemptsLeft: left }
      : { ok: false, reason: 'locked', message: 'Too many wrong attempts. Please request a new code.', attemptsLeft: 0 }
  }
  const { rowCount } = await pool.query(`UPDATE otp_challenges SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL`, [challengeId])
  if (!rowCount) return { ok: false, reason: 'expired', message: 'That code has already been used. Please request a new one.' }
  const token = await issueResetToken(RESET_ROLE[role], c.account_id)
  return { ok: true, resetUrl: `${RESET_PAGE[role]}?token=${encodeURIComponent(token)}` }
}
