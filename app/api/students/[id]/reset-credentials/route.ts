import { NextRequest, NextResponse } from 'next/server'
import pool, { ensureDB } from '@/lib/db'
import { requireSchoolAdmin, generateTempPassword, hashPassword, revokePortalSessions } from '@/lib/auth'
import { sendStudentWelcomeEmail, sendChildCredentialsToParentEmail } from '@/lib/email'
import { sendWhatsappMessage } from '@/lib/whatsapp'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await ensureDB()
  const admin = await requireSchoolAdmin()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const studentId = parseInt(id, 10)
  if (isNaN(studentId)) return NextResponse.json({ error: 'Invalid student ID' }, { status: 400 })

  const studentRes = await pool.query(
    `SELECT s.id, s.name, s.email, s.phone, s.school_id, s.roll_number, s.status, sc.name as school_name
     FROM students s JOIN schools sc ON sc.id = s.school_id
     WHERE s.id = $1`,
    [studentId]
  )
  if (studentRes.rows.length === 0) return NextResponse.json({ error: 'Student not found' }, { status: 404 })

  const student = studentRes.rows[0]
  if (student.school_id !== admin.schoolId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // A deactivated student can't log in either way — resetting their password
  // would just email fresh credentials to an account nobody can use.
  if (student.status && student.status !== 'active') {
    return NextResponse.json({ error: 'This student is not active — restore them before resetting their password' }, { status: 400 })
  }

  const tempPassword = generateTempPassword(8)
  const passwordHash = await hashPassword(tempPassword)

  await pool.query(
    `UPDATE students SET password_hash = $1, password_changed = FALSE WHERE id = $2`,
    [passwordHash, studentId]
  )
  await revokePortalSessions('student', studentId)

  const appUrl = process.env.APP_URL || 'http://localhost:3000'

  // Send new credentials via email if student has one
  if (student.email) {
    sendStudentWelcomeEmail({
      schoolId: student.school_id, to: student.email, name: student.name, schoolName: student.school_name,
      rollNumber: student.roll_number, tempPassword,
      loginUrl: `${appUrl}/student/login`,
    }).catch(console.error)
  }

  // Parent always gets a copy too — looked up via student_parents (the real
  // link table), not the students.parent_email display column, since that
  // column can silently diverge from the parent's actual login email.
  const parentRes = await pool.query(
    `SELECT p.email, p.name FROM student_parents sp
     JOIN parents p ON p.id = sp.parent_id
     WHERE sp.student_id = $1 AND p.email IS NOT NULL`,
    [studentId]
  )
  for (const parent of parentRes.rows) {
    sendChildCredentialsToParentEmail({
      schoolId: student.school_id, to: parent.email, parentName: parent.name || parent.email,
      studentName: student.name, schoolName: student.school_name,
      rollNumber: student.roll_number, tempPassword,
      loginUrl: `${appUrl}/student/login`,
    }).catch(console.error)
  }

  // And on WhatsApp, the same as when the student was added (lib/studentOnboarding.ts): to the student's own
  // number and every linked parent's number.
  const loginUrl = `${appUrl}/student/login`
  if (student.phone) {
    sendWhatsappMessage({
      schoolId: student.school_id, to: student.phone, templateName: 'student_credentials', recipientName: student.name,
      templateParams: { student_name: student.name, school_name: student.school_name, login: student.roll_number, temp_password: tempPassword, login_url: loginUrl },
    }).catch(console.error)
  }
  const { rows: parentPhones } = await pool.query<{ phone: string; name: string | null }>(
    `SELECT DISTINCT p.phone, p.name FROM student_parents sp JOIN parents p ON p.id = sp.parent_id
     WHERE sp.student_id = $1 AND p.phone IS NOT NULL AND p.phone <> ''`, [studentId])
  for (const p of parentPhones) {
    sendWhatsappMessage({
      schoolId: student.school_id, to: p.phone, templateName: 'parent_credentials', recipientName: p.name ?? undefined,
      templateParams: { parent_name: p.name || 'Parent', student_name: student.name, school_name: student.school_name, login: student.roll_number, temp_password: tempPassword, login_url: loginUrl },
    }).catch(console.error)
  }

  return NextResponse.json({ temp_password: tempPassword })
}
