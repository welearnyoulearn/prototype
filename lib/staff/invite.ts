import { issueResetToken } from '@/lib/passwordReset'
import { sendPasswordResetEmail } from '@/lib/email'

/** Emails a one-time link to set a password. False when the mail could not be sent; the account itself is fine. */
export async function sendStaffLink(p: { id: number; full_name: string | null; email: string }): Promise<boolean> {
  try {
    const token = await issueResetToken('user', p.id)
    await sendPasswordResetEmail({ to: p.email, name: p.full_name || 'WLYL team', resetUrl: `${process.env.APP_URL || 'http://localhost:3000'}/reset-password?token=${token}` })
    return true
  } catch (err) {
    console.error('[staff] sign-in link email failed', err)
    return false
  }
}
