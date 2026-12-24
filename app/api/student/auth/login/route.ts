import { NextRequest, NextResponse } from 'next/server'
import { isSchoolLocked, LOCKED_MESSAGE_PORTAL } from '@/lib/planAccess'
import pool, { ensureDB } from '@/lib/db'
import { verifyPasswordForLogin, setStudentAuthCookie, StudentJWTPayload, schoolHasFeature, createPortalSession } from '@/lib/auth'
import { recordSessionStart } from '@/lib/usageTracking'
import { checkAuthRateLimit, clearAuthRateLimit, LOGIN_LIMIT } from '@/lib/authRateLimit'
import { isMobileClient, MOBILE_CLIENT_HEADER } from '@/lib/portalSessionPolicy'

export async function POST(req: NextRequest) {
  try {
    await ensureDB()
    const { rollNumber, password } = await req.json()
    if (!rollNumber || !password) {
      return NextResponse.json({ error: 'Roll number and password are required' }, { status: 400 })
    }
    const normalizedId = String(rollNumber).trim().toLowerCase()
    if (!await checkAuthRateLimit(req, 'student-login', normalizedId, LOGIN_LIMIT)) {
      return NextResponse.json({ error: 'Too many login attempts. Please try again later.' }, { status: 429, headers: { 'Retry-After': '900' } })
    }

    const result = await pool.query(
      `SELECT s.id, s.name, s.email, s.grade, s.section, s.roll_number,
              s.school_id, s.password_hash, s.password_changed, s.status,
              sc.name AS school_name
       FROM students s
       JOIN schools sc ON sc.id = s.school_id
       WHERE LOWER(s.roll_number) = LOWER($1)
       ORDER BY s.id`,
      [normalizedId]
    )

    if (result.rows.length === 0) {
      await verifyPasswordForLogin(password)
      return NextResponse.json({ error: 'Invalid roll number or password' }, { status: 401 })
    }

    const matching = []
    for (const candidate of result.rows) {
      if (await verifyPasswordForLogin(password, candidate.password_hash)) matching.push(candidate)
    }
    if (matching.length !== 1 || matching[0].status !== 'active') {
      return NextResponse.json({ error: 'Invalid roll number or password' }, { status: 401 })
    }
    const student = matching[0]
    await clearAuthRateLimit(req, 'student-login', normalizedId)

    if (!(await schoolHasFeature(student.school_id, 'student-portal'))) {
      return NextResponse.json({ error: "You don't have access. Please contact your school admin." }, { status: 403 })
    }

    const payload: StudentJWTPayload = {
      studentId: student.id,
      schoolId: student.school_id,
      role: 'student',
      passwordChanged: student.password_changed,
      name: student.name,
      grade: student.grade,
      section: student.section,
      rollNumber: student.roll_number,
      // The student app stays signed in until the student logs out or leaves it unused for 90 days (#552, #610); the web portal keeps its short session.
      ...(isMobileClient(req.headers.get(MOBILE_CLIENT_HEADER)) ? { mobile: true } : {}),
    }

    // A school whose plan has ended is locked: no portal access for teachers, students or parents.

    if (await isSchoolLocked(student.school_id)) {

      return NextResponse.json({ error: LOCKED_MESSAGE_PORTAL, code: 'PLAN_EXPIRED' }, { status: 403 })

    }

    payload.sid = await createPortalSession('student', student.id, student.school_id, { longLived: payload.mobile === true })
    await setStudentAuthCookie(payload)

    const usageSessionId = await recordSessionStart({
      schoolId: student.school_id,
      actorId: student.id,
      actorRole: 'student',
      actorName: student.name,
    })

    return NextResponse.json({
      success: true,
      passwordChanged: student.password_changed,
      name: student.name,
      grade: student.grade,
      section: student.section,
      schoolName: student.school_name,
      usageSessionId,
    })
  } catch (error) {
    console.error('[student/auth/login]', error)
    return NextResponse.json({ error: 'Login failed' }, { status: 500 })
  }
}
