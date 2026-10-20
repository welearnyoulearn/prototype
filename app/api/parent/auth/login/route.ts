import { NextRequest, NextResponse } from 'next/server'
import { isSchoolLocked, LOCKED_MESSAGE_PORTAL } from '@/lib/planAccess'
import pool, { ensureDB } from '@/lib/db'
import { verifyPasswordForLogin, setParentAuthCookie, ParentJWTPayload, schoolHasFeature, createPortalSession } from '@/lib/auth'
import { recordSessionStart } from '@/lib/usageTracking'
import { normalizeIndianMobile, PARENT_PHONE_LAST10_SQL } from '@/lib/phone'
import { checkAuthRateLimit, clearAuthRateLimit, LOGIN_LIMIT } from '@/lib/authRateLimit'

// Login accepts either the parent's email or phone in one field. Matching by
// phone is only safe because parents now carries a per-school unique index
// on phone (idx_parents_school_phone_unique, lib/db.ts) — a given school can
// never have two live parent rows sharing a phone going forward.
//
// It's still possible for the SAME real parent to end up as two separate
// rows within one school — e.g. one child onboarded with only email, a
// sibling onboarded with only phone, before either field existed on both
// rows, or a rare race between two concurrent onboarding requests. If the
// identifier matches more than one row in the same school, that's exactly
// the "these are actually the same parent" case: merge them into one row
// (keep the older id, move every student_parents link and any non-null
// email/phone/name onto it, drop the duplicate) rather than silently
// picking one and hiding the other child.
async function mergeDuplicateParents(schoolId: number, parentIds: number[]): Promise<number> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const survivorId = Math.min(...parentIds)
    const others = parentIds.filter(id => id !== survivorId)

    const rows = (await client.query(
      `SELECT id, name, email, phone FROM parents WHERE id = ANY($1)`,
      [parentIds]
    )).rows as { id: number; name: string | null; email: string | null; phone: string | null }[]

    const survivor = rows.find(r => r.id === survivorId)!
    const mergedName = survivor.name || rows.find(r => r.name)?.name || null
    const mergedEmail = survivor.email || rows.find(r => r.email)?.email || null
    const mergedPhone = survivor.phone || rows.find(r => r.phone)?.phone || null

    await client.query(
      `UPDATE parents SET name = $1, email = $2, phone = $3 WHERE id = $4`,
      [mergedName, mergedEmail, mergedPhone, survivorId]
    )

    // Repoint every child link onto the survivor. ON CONFLICT DO NOTHING
    // covers the case where the same student was (incorrectly) linked to
    // both duplicate rows already.
    await client.query(
      `INSERT INTO student_parents (student_id, parent_id)
       SELECT student_id, $1 FROM student_parents WHERE parent_id = ANY($2)
       ON CONFLICT DO NOTHING`,
      [survivorId, others]
    )
    await client.query(`DELETE FROM student_parents WHERE parent_id = ANY($1)`, [others])
    await client.query(`DELETE FROM parents WHERE id = ANY($1)`, [others])

    await client.query('COMMIT')
    console.warn(`[parent/auth/login] Merged duplicate parent rows ${JSON.stringify(others)} into ${survivorId} for school ${schoolId}`)
    return survivorId
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureDB()
    const { identifier, password } = await req.json()
    const trimmed = typeof identifier === 'string' ? identifier.trim() : ''
    if (!trimmed || !password) {
      return NextResponse.json({ error: 'Email or phone, and password, are required' }, { status: 400 })
    }
    if (!await checkAuthRateLimit(req, 'parent-login', trimmed, LOGIN_LIMIT)) {
      return NextResponse.json({ error: 'Too many login attempts. Please try again later.' }, { status: 429, headers: { 'Retry-After': '900' } })
    }

    // A phone typed in any format ("98765 43210", "+91 98765-43210") matches how the
    // school stored it, by comparing the last 10 digits.
    const phoneKey = trimmed.includes('@') ? null : normalizeIndianMobile(trimmed)
    const matches = await pool.query(
      `SELECT p.id, p.name, p.email, p.school_id, p.password_hash, p.password_changed
       FROM parents p
       WHERE p.password_hash IS NOT NULL
         AND (LOWER(p.email) = LOWER($1) OR p.phone = $1
              OR ($2::text IS NOT NULL AND ${PARENT_PHONE_LAST10_SQL} = $2::text))`,
      [trimmed, phoneKey]
    )

    if (matches.rows.length === 0) {
      await verifyPasswordForLogin(password)
      return NextResponse.json({ error: 'Invalid email/phone or password' }, { status: 401 })
    }

    // Try each candidate's password — normally there's exactly one match.
    // Multiple rows only happens for the duplicate-parent edge case above,
    // and even then only rows in the same school could plausibly be the
    // same person (different schools sharing a phone is coincidence/test
    // data, never a merge candidate — see lib/db.ts migration comment).
    let parent: typeof matches.rows[number] | null = null
    for (const candidate of matches.rows) {
      if (await verifyPasswordForLogin(password, candidate.password_hash)) { parent = candidate; break }
    }
    if (!parent) {
      return NextResponse.json({ error: 'Invalid email/phone or password' }, { status: 401 })
    }
    await clearAuthRateLimit(req, 'parent-login', trimmed)

    const sameSchoolDuplicates = matches.rows.filter(r => r.school_id === parent!.school_id)
    if (sameSchoolDuplicates.length > 1) {
      const survivorId = await mergeDuplicateParents(parent.school_id, sameSchoolDuplicates.map(r => r.id))
      if (survivorId !== parent.id) {
        const refreshed = await pool.query(
          `SELECT id, name, email, school_id, password_hash, password_changed FROM parents WHERE id = $1`,
          [survivorId]
        )
        parent = refreshed.rows[0]
      }
    }

    if (!parent.school_id) {
      return NextResponse.json({ error: 'Invalid email/phone or password' }, { status: 401 })
    }

    // Password is already verified at this point, so it's safe to name the
    // real reason instead of the generic invalid-credentials message.
    if (!(await schoolHasFeature(parent.school_id, 'parent-portal'))) {
      return NextResponse.json({ error: "You don't have access. Please contact your school admin." }, { status: 403 })
    }

    const schoolResult = await pool.query('SELECT name FROM schools WHERE id = $1', [parent.school_id])
    const schoolName = schoolResult.rows[0]?.name || null

    const payload: ParentJWTPayload = {
      parentId: parent.id,
      schoolId: parent.school_id,
      role: 'parent',
      passwordChanged: parent.password_changed,
      name: parent.name || trimmed,
      email: parent.email,
    }

    // A school whose plan has ended is locked: no portal access for teachers, students or parents.

    if (await isSchoolLocked(parent.school_id)) {

      return NextResponse.json({ error: LOCKED_MESSAGE_PORTAL, code: 'PLAN_EXPIRED' }, { status: 403 })

    }

    payload.sid = await createPortalSession('parent', parent.id, parent.school_id)
    await setParentAuthCookie(payload)

    const usageSessionId = await recordSessionStart({
      schoolId: parent.school_id,
      actorId: parent.id,
      actorRole: 'parent',
      actorName: parent.name || parent.email || trimmed,
    })

    return NextResponse.json({
      success: true,
      passwordChanged: parent.password_changed,
      name: parent.name,
      schoolName,
      usageSessionId,
    })
  } catch (error) {
    console.error('[parent/auth/login]', error)
    return NextResponse.json({ error: 'Login failed' }, { status: 500 })
  }
}
