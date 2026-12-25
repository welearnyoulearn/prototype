import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { invalidateCache } from '@/lib/responseCache'
import {
  hashPortalPassword, generateTempPassword, getPlatformSession, getSession, getTeacherSession,
  requireSchoolAdmin, schoolHasAnyFeature, schoolHasFeature,
} from '@/lib/auth'
import { STUDENT_READ_FEATURES } from '@/lib/featureRoutes'
import { sendStudentWelcomeEmail, sendParentWelcomeEmail, sendChildCredentialsToParentEmail } from '@/lib/email'
import { sendWhatsappMessage } from '@/lib/whatsapp'
import { findOrCreateParent, linkStudentParent, parentEmailTakenWarning, generateUniqueStudentIds } from '@/lib/studentOnboarding'
import { gradeOrderSql } from '@/lib/grades'
import { normalizeStudentInput } from '@/lib/studentValidation'
import { withWatchline } from '@/lib/logger'
import { ClassWorkflowError, ensureClassWithSetup } from '@/lib/classManagement'
import { auditedSchool } from '@/lib/school/audit'

// Never `SELECT *`: students carries password_hash, which would otherwise be
// serialised straight to the browser. Enumerate every safe column instead.
const STUDENT_COLUMNS = `id, school_id, name, email, phone, grade, section,
         roll_number, school_roll_number, parent_name, parent_phone, parent_email,
         status, password_changed, created_at`

// Hard ceiling on rows per request so a roster can never come back unbounded.
const MAX_LIMIT = 500

// Non-negative integer query param. Absent => fallback; malformed => NaN so the
// caller can reject it (Math.min/clamping keeps NaN, which Number.isInteger catches).
function parseCount(raw: string | null, fallback: number): number {
  if (raw === null) return fallback
  return /^\d+$/.test(raw) ? Number(raw) : NaN
}

// Wrapped with withWatchline so its duration_ms shows up in request_logs
// alongside the fee routes that already call it (ledger, reports, stats, ...) —
// this is the route Passbook and Reports hit for a school's full roster, so
// its cost matters just as much for diagnosing slow fee-tab loads as theirs.
async function handleGET(req: NextRequest) {
  try {
    const platform = await getPlatformSession('schools.data')
    const admin = platform ? null : await getSession()
    const teacher = platform || admin ? null : await getTeacherSession()
    if (!platform && !admin && !teacher) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    try {
      const { searchParams } = new URL(req.url)
      const school_id = searchParams.get('school_id')
      const grade = searchParams.get('grade')
      const section = searchParams.get('section')

      const scopedSchoolId = platform?.role === 'platform_admin'
        ? Number(school_id)
        : Number(admin?.schoolId ?? teacher?.schoolId)
      if (!Number.isInteger(scopedSchoolId)) {
        return NextResponse.json({ error: 'Invalid school_id' }, { status: 400 })
      }
      if (!platform && school_id && Number(school_id) !== scopedSchoolId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }

      if (admin && !(await schoolHasAnyFeature(scopedSchoolId, STUDENT_READ_FEATURES))) {
        return NextResponse.json({ error: 'Feature not enabled' }, { status: 403 })
      }

      // Teachers receive only a roster for a class they are explicitly assigned
      // to as class teacher or subject teacher. Student and parent sessions never
      // reach this route; their self/child endpoints derive identity from cookies.
      if (teacher) {
        if (!grade || !section) {
          return NextResponse.json({ error: 'grade and section are required for teacher access' }, { status: 400 })
        }
        const assigned = await pool.query(
          `SELECT 1
           FROM classes c
           LEFT JOIN class_subjects cs ON cs.class_id = c.id AND cs.teacher_id = $1
           WHERE c.school_id = $2 AND c.grade = $3 AND c.section = $4
             AND (c.class_teacher_id = $1 OR cs.teacher_id = $1)
           LIMIT 1`,
          [teacher.teacherId, scopedSchoolId, grade, section],
        )
        if (assigned.rowCount === 0) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }

      // Lightweight mode: just the distinct grades with active students, for screens
      // that need to know which grades are actually in use (e.g. fee setup validation)
      // without paying for a full roster fetch.
      if (searchParams.get('grades_only') === '1') {
        if (teacher) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
        const { rows } = await pool.query(
          `SELECT DISTINCT grade FROM students WHERE school_id = $1 AND (status IS NULL OR status = 'active')`,
          [scopedSchoolId]
        )
        return NextResponse.json(rows.map(r => r.grade))
      }

      // Summary mode: counts and the grade/section/status breakdown, so a paginated
      // directory can show accurate totals and filter options without the full roster.
      if (searchParams.get('summary') === '1') {
        if (teacher) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
        const { rows } = await pool.query(
          `SELECT grade, UPPER(section) AS section, COALESCE(status, 'active') AS status, COUNT(*)::int AS count
           FROM students WHERE school_id = $1
           GROUP BY grade, UPPER(section), COALESCE(status, 'active')`,
          [scopedSchoolId]
        )
        const counts = { total: 0, active: 0, inactive: 0 }
        for (const r of rows) {
          counts.total += r.count
          if (r.status === 'inactive') counts.inactive += r.count
          else counts.active += r.count
        }
        return NextResponse.json({ counts, classes: rows })
      }

      // Lightweight mode: only the roll-number fields, for onboarding duplicate checks.
      if (searchParams.get('rolls_only') === '1') {
        if (teacher) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
        const { rows } = await pool.query(
          `SELECT grade, section, school_roll_number, status FROM students
           WHERE school_id = $1 AND school_roll_number IS NOT NULL`,
          [scopedSchoolId]
        )
        return NextResponse.json(rows)
      }

      // school_id is seeded as $1 rather than pushed conditionally, so there is no
      // code path that can emit a school-less query.
      const values: (string | number)[] = [scopedSchoolId]
      const conditions: string[] = ['school_id = $1']

      // Directory filters are opt-in via `status` / `q`. Section matching turns
      // case-insensitive alongside them, because the directory treats "a" and "A" as one class.
      const status = searchParams.get('status')
      if (status !== null && !['active', 'inactive', 'all'].includes(status)) {
        return NextResponse.json({ error: 'status must be active, inactive or all' }, { status: 400 })
      }

      if (grade) { values.push(grade); conditions.push(`grade = $${values.length}`) }
      if (section) {
        values.push(section)
        conditions.push(status !== null ? `UPPER(section) = UPPER($${values.length})` : `section = $${values.length}`)
      }
      if (status === 'active') conditions.push(`(status IS NULL OR status = 'active')`)
      else if (status === 'inactive') conditions.push(`status = 'inactive'`)

      const q = (searchParams.get('q') ?? '').trim().slice(0, 100)
      if (q) {
        values.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`)
        const n = values.length
        conditions.push(`(name ILIKE $${n} OR roll_number ILIKE $${n} OR school_roll_number::text LIKE $${n})`)
      }

      const where = `WHERE ${conditions.join(' AND ')}`

      // Pagination is strictly opt-in. A default cap was tried and rejected: several
      // screens (FeeManagement, StudentsManagement) fetch the
      // whole roster and aggregate over it, so a silent LIMIT would quietly produce
      // WRONG fee totals for any school past the cap. A slow correct answer beats a
      // fast wrong one — callers that want paging ask for it and get `total` back so
      // they can tell how much is left.
      const paginated = searchParams.has('limit') || searchParams.has('offset')
      let pageClause = ''
      let limit = 0
      let offset = 0
      if (paginated) {
        limit = Math.min(parseCount(searchParams.get('limit'), MAX_LIMIT), MAX_LIMIT)
        offset = parseCount(searchParams.get('offset'), 0)
        if (!Number.isInteger(limit) || !Number.isInteger(offset)) {
          return NextResponse.json({ error: 'limit and offset must be non-negative integers' }, { status: 400 })
        }
        values.push(limit, offset)
        pageClause = `LIMIT $${values.length - 1} OFFSET $${values.length}`
      }

      const result = await pool.query(
        `SELECT ${STUDENT_COLUMNS} FROM students ${where}
         ORDER BY ${gradeOrderSql('grade')}, section, school_roll_number NULLS LAST, name
         ${pageClause}`,
        values
      )
      if (!paginated) return NextResponse.json(result.rows)

      // Only paginated callers pay for the count.
      const { rows: [{ total }] } = await pool.query<{ total: string }>(
        `SELECT COUNT(*)::int AS total FROM students ${where}`,
        values.slice(0, values.length - 2)
      )
      return NextResponse.json({ data: result.rows, limit, offset, total })
    } catch (error) {
      console.error(error)
      return NextResponse.json({ error: 'Failed to fetch students' }, { status: 500 })
    }
} catch (err: unknown) {
    console.error('[API]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
export const GET = withWatchline(handleGET, { route: '/api/students' })

async function handlePOST(req: NextRequest) {
  const admin = await requireSchoolAdmin()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const body = await req.json()
    const school_id = Number(body.school_id)
    if (!Number.isInteger(school_id)) return NextResponse.json({ error: 'Valid school_id is required' }, { status: 400 })
    if (admin.schoolId !== school_id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!await schoolHasFeature(school_id, 'students')) return NextResponse.json({ error: 'Feature not enabled' }, { status: 403 })
    const validated = normalizeStudentInput(body)
    if (!validated.data) return NextResponse.json({ error: validated.errors.join(' · '), errors: validated.errors }, { status: 422 })
    const { name, email, grade, section, phone, parent_name, parent_phone, parent_email, school_roll_number } = validated.data

    if (phone?.trim()) {
      const dupPhone = await pool.query(
        `SELECT id, name FROM students WHERE school_id = $1 AND phone = $2 AND status = 'active'`,
        [school_id, phone.trim()]
      )
      if (dupPhone.rows.length > 0) {
        return NextResponse.json({ error: `Phone ${phone} already exists (${dupPhone.rows[0].name})` }, { status: 409 })
      }
    }

    if (email?.trim()) {
      const dupEmail = await pool.query(
        `SELECT id, name FROM students WHERE school_id = $1 AND LOWER(email) = LOWER($2) AND status = 'active'`,
        [school_id, email.trim()]
      )
      if (dupEmail.rows.length > 0) {
        return NextResponse.json({ error: `Email ${email} already exists (${dupEmail.rows[0].name})` }, { status: 409 })
      }
    }

    // Deliberately NOT filtered to status='active': idx_students_school_roll_unique
    // ignores status too, so an inactive student still owns the roll number and the
    // insert would fail — this check just turns that 500 into a friendly 409.
    if (school_roll_number != null && grade && section) {
      const dupRoll = await pool.query(
        `SELECT id FROM students WHERE school_id = $1 AND grade = $2 AND section = $3 AND school_roll_number = $4`,
        [school_id, grade, section, school_roll_number]
      )
      if (dupRoll.rows.length > 0) {
        return NextResponse.json({ error: `Roll number ${school_roll_number} already exists in Grade ${grade} Section ${section}` }, { status: 409 })
      }
    }

    const [studentPortalEnabled, parentPortalEnabled] = await Promise.all([
      schoolHasFeature(school_id, 'student-portal'),
      schoolHasFeature(school_id, 'parent-portal'),
    ])

    let cachedSchoolName = ''
    const getSchoolName = async (): Promise<string> => {
      if (cachedSchoolName) return cachedSchoolName
      const r = await pool.query('SELECT name FROM schools WHERE id = $1', [school_id])
      cachedSchoolName = (r.rows[0]?.name as string | undefined) || 'Your School'
      return cachedSchoolName
    }

    // Generate student temp password (only if the portal is enabled for this school)
    const tempPassword = studentPortalEnabled ? generateTempPassword(8) : null
    const passwordHash = tempPassword ? await hashPortalPassword(tempPassword) : null

    // roll_number is the system ID — the student's permanent id and login. It is always
    // generated server-side (never taken from the request: nothing enforced uniqueness of a
    // caller-supplied value, so it could duplicate another student's login) and is not editable.
    const [effectiveRollNumber] = await generateUniqueStudentIds(pool, 1)

    const client = await pool.connect()
    let result
    try {
      await client.query('BEGIN')
      await ensureClassWithSetup(client, { schoolId: school_id, grade, section, restoreDeleted: false })
      result = await client.query(
        `INSERT INTO students
           (school_id, name, email, grade, section, phone, parent_name, parent_phone, parent_email,
            roll_number, school_roll_number, status, password_hash, password_changed)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',$12,FALSE)
         RETURNING ${STUDENT_COLUMNS}`,
        [school_id, name, email, grade, section, phone, parent_name, parent_phone, parent_email,
         effectiveRollNumber, school_roll_number ?? null, passwordHash]
      )
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      if (error instanceof ClassWorkflowError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
      }
      throw error
    } finally {
      client.release()
    }

    const student = result.rows[0]
    const appUrl = process.env.APP_URL || 'http://localhost:3000'
    const studentRollNumber: string = result.rows[0]?.roll_number || effectiveRollNumber

    // Send student welcome email/WhatsApp — email needs the student's own
    // email, WhatsApp needs their own phone. Independent checks since a
    // student can have one contact method without the other.
    if (studentPortalEnabled && studentRollNumber && tempPassword) {
      if (email) {
        const name_ = await getSchoolName()
        sendStudentWelcomeEmail({
          schoolId: school_id, to: email, name, schoolName: name_, rollNumber: studentRollNumber,
          tempPassword, loginUrl: `${appUrl}/student/login`,
        }).catch(console.error)
      }
      if (phone) {
        const name_ = await getSchoolName()
        sendWhatsappMessage({
          schoolId: school_id, to: phone, templateName: 'student_credentials', recipientName: name,
          templateParams: {
            student_name: name, school_name: name_, login: studentRollNumber,
            temp_password: tempPassword, login_url: `${appUrl}/student/login`,
          },
        }).catch(console.error)
      }
    }

    // Create/link parent account + send parent welcome email if parent_email provided.
    // Even when parent-portal is disabled, still link to an existing parent (e.g. a
    // sibling onboarded earlier while the flag was on) — only suppress creating a new one.
    let parentWarning: string | null = null
    if (parent_email || parent_phone) {
      const parentResult = await provisionParentAccount({
        parentEmail: parent_email, parentPhone: parent_phone, parentName: parent_name,
        studentId: student.id, schoolId: school_id, studentName: name, appUrl,
        allowCreate: parentPortalEnabled,
      })
      parentWarning = parentResult.warning

      // The parent always gets a copy of their child's OWN student-portal
      // credentials, sent to the parent's real (resolved) contact email —
      // not necessarily the parentEmail typed into this form, since an
      // existing parent's actual account email may differ (typo on this
      // submission, or this is a later sibling and the parent's email was
      // set at an earlier onboarding). This fires regardless of whether the
      // parent account was newly created or already existed, and regardless
      // of whether the student also has their own email on file.
      if (studentPortalEnabled && studentRollNumber && tempPassword) {
        const parentDisplayName = parentResult.resolvedName || parent_name || parentResult.resolvedEmail || parentResult.resolvedPhone || 'there'
        if (parentResult.resolvedEmail) {
          const name_ = await getSchoolName()
          sendChildCredentialsToParentEmail({
            schoolId: school_id, to: parentResult.resolvedEmail,
            parentName: parentDisplayName,
            studentName: name,
            schoolName: name_,
            rollNumber: studentRollNumber,
            tempPassword,
            loginUrl: `${appUrl}/student/login`,
          }).catch(console.error)
        }
        if (parentResult.resolvedPhone) {
          const name_ = await getSchoolName()
          sendWhatsappMessage({
            schoolId: school_id, to: parentResult.resolvedPhone, templateName: 'student_credentials', recipientName: parentDisplayName,
            templateParams: {
              student_name: name, school_name: name_, login: studentRollNumber,
              temp_password: tempPassword, login_url: `${appUrl}/student/login`,
            },
          }).catch(console.error)
        }
      }
    }

    invalidateCache(`classes:${school_id}`)
    return NextResponse.json(
      {
        ...student,
        ...(tempPassword ? { temp_password: tempPassword } : {}),
        ...(parentWarning ? { parent_warning: parentWarning } : {}),
      },
      { status: 201 }
    )
  } catch (error) {
    console.error(error)
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json({ error: 'A student with this roll number, email, or phone already exists' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Failed to create student' }, { status: 500 })
  }
}

// Create or link a parent account, sending welcome email/WhatsApp only on
// first creation. allowCreate=false only links to an existing parent and
// never inserts a new row — used when parent-portal is disabled for the
// school. Always returns the resolved parent's actual email/phone/name (from
// the DB row that matched or was created) so the caller can send the child's
// own credentials there — that's the real login-holding contact info, which
// can differ from what was typed into this particular submission for an
// existing parent.
async function provisionParentAccount({
  parentEmail, parentPhone, parentName, studentId, schoolId, studentName, appUrl, allowCreate
}: {
  parentEmail: string | null; parentPhone: string | null; parentName: string | null
  studentId: number; schoolId: number; studentName: string; appUrl: string; allowCreate: boolean
}): Promise<{ warning: string | null; resolvedEmail: string | null; resolvedPhone: string | null; resolvedName: string | null }> {
  try {
    const batchCache = new Map<string, number>()
    let parentHash: string | null = null
    let tempPassword: string | null = null
    if (allowCreate) {
      tempPassword = generateTempPassword(10)
      parentHash = await hashPortalPassword(tempPassword)
    }

    const client = await pool.connect()
    let match: Awaited<ReturnType<typeof findOrCreateParent>>
    try {
      match = await findOrCreateParent(
        client, schoolId, { name: parentName, email: parentEmail, phone: parentPhone },
        parentHash, batchCache, allowCreate
      )
      if (match) await linkStudentParent(client, studentId, match.parentId)
    } finally {
      client.release()
    }

    if (!match) return { warning: null, resolvedEmail: null, resolvedPhone: null, resolvedName: null }

    const parentRow = await pool.query('SELECT email, phone, name FROM parents WHERE id = $1', [match.parentId])
    const resolvedEmail: string | null = parentRow.rows[0]?.email || null
    const resolvedPhone: string | null = parentRow.rows[0]?.phone || null
    const resolvedName: string | null = parentRow.rows[0]?.name || null

    if (match.wasCreated && tempPassword) {
      const schoolResult = await pool.query('SELECT name FROM schools WHERE id = $1', [schoolId])
      const schoolName = schoolResult.rows[0]?.name || 'Your School'
      const displayName = parentName || parentEmail || resolvedPhone || 'there'
      if (parentEmail && !match.emailTaken) {
        sendParentWelcomeEmail({
          schoolId: schoolId, to: parentEmail, parentName: displayName, studentName, schoolName,
          tempPassword, loginUrl: `${appUrl}/parent/login`,
        }).catch(console.error)
      }
      if (resolvedPhone) {
        sendWhatsappMessage({
          schoolId, to: resolvedPhone, templateName: 'parent_credentials', recipientName: displayName,
          templateParams: {
            parent_name: displayName, student_name: studentName, school_name: schoolName,
            login: resolvedEmail || resolvedPhone, temp_password: tempPassword, login_url: `${appUrl}/parent/login`,
          },
        }).catch(console.error)
      }
    }
    const warning = match.emailTaken ? parentEmailTakenWarning(parentName) : null
    return { warning, resolvedEmail, resolvedPhone, resolvedName }
  } catch (err) {
    console.error('[provisionParentAccount]', err)
    return {
      warning: 'Student was created but the parent account could not be set up. Please retry by editing the student or contact support.',
      resolvedEmail: null, resolvedPhone: null, resolvedName: null,
    }
  }
}

export const POST = auditedSchool(handlePOST)
