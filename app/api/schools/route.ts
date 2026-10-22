import { NextRequest, NextResponse } from 'next/server'
import pool, { ensureDB } from '@/lib/db'
import { hashPassword, generateTempPassword, generateSchoolCode, requirePlatformAdmin, generateResetToken, hashResetToken } from '@/lib/auth'
import { sendPasswordResetEmail } from '@/lib/email'
import { z } from 'zod'
import { OnboardingError, quotePlan, startNewSchoolPlan, type PlanChoice } from '@/lib/planOnboarding'
import { INDIAN_MOBILE_ERROR, normalizeIndianMobile } from '@/lib/phone'
import { academicYearFor, saveSchoolDetails, seedClasses } from '@/lib/schoolProfile'
import { schoolDetailsSchema, type SchoolDetails } from '@/lib/schoolDetails'
import { todayIST } from '@/lib/istDate'

// The plan chosen in Add School (DOCS/PAYMENTS-WORKFLOW.md §2.5): a paid plan always comes with its price,
// so a school never gets a paid plan without a bill.
const planSchema = z.object({
  tier: z.enum(['basic', 'standard', 'premium']),
  billingPeriod: z.enum(['yearly', 'monthly']),
  discount: z.object({
    type: z.enum(['none', 'percent', 'amount']),
    value: z.number().min(0).max(10_000_000),
    reason: z.string().trim().max(200),
    renews: z.boolean(),
  }),
}).strict()
import { buildFeedbackCategorySeedQuery } from '@/lib/feedback-defaults'

export async function GET(req: NextRequest) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureDB()

  try {
    const sp     = req.nextUrl.searchParams
    const search = sp.get('search')
    const scope  = sp.get('scope') // 'active' (default) | 'inactive' | 'deleted' | 'all'

    if (search && search.trim()) {
      const result = await pool.query(
        `SELECT id, name, city, country FROM schools WHERE name ILIKE $1 AND deleted_at IS NULL ORDER BY name LIMIT 20`,
        [`%${search.trim()}%`]
      )
      return NextResponse.json(result.rows)
    }

    let whereClause = 's.deleted_at IS NULL AND s.status != \'deleted\''
    if (scope === 'deleted')  whereClause = 's.deleted_at IS NOT NULL'
    else if (scope === 'inactive') whereClause = 's.deleted_at IS NULL AND s.status = \'inactive\''
    else if (scope === 'all') whereClause = '1=1'

    const result = await pool.query(`
      SELECT
        s.*,
        sub.tier,
        (SELECT COUNT(*) FROM teachers t  WHERE t.school_id  = s.id AND t.status  = 'active') AS teacher_count,
        (SELECT COUNT(*) FROM students st WHERE st.school_id = s.id AND st.status = 'active') AS student_count,
        u.last_login_at AS admin_last_login,
        COALESCE(
          (SELECT bool_or(enabled) FROM school_feature_overrides WHERE school_id = s.id AND feature_key = 'student-portal'),
          (SELECT bool_or(enabled) FROM plan_features WHERE tier = sub.tier AND feature_key = 'student-portal'),
          FALSE
        ) AS student_portal_enabled,
        COALESCE(
          (SELECT bool_or(enabled) FROM school_feature_overrides WHERE school_id = s.id AND feature_key = 'parent-portal'),
          (SELECT bool_or(enabled) FROM plan_features WHERE tier = sub.tier AND feature_key = 'parent-portal'),
          FALSE
        ) AS parent_portal_enabled,
        (SELECT COUNT(*) FROM students st2 WHERE st2.school_id = s.id AND st2.status = 'active' AND st2.password_hash IS NULL) AS portal_pending_count
      FROM schools s
      LEFT JOIN school_subscriptions sub ON sub.school_id = s.id
      LEFT JOIN users u ON u.school_id = s.id AND u.role = 'school_admin'
      WHERE ${whereClause}
      ORDER BY s.created_at DESC
    `)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Failed to fetch schools' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const client = await pool.connect()
  try {
    const body = await req.json()
    const { name, type, email, tier } = body
    const adminName = typeof body.admin_name === 'string' ? body.admin_name.trim().slice(0, 255) : ''
    // The admin's WhatsApp mobile: the pay link, the invoice and the login details go here.
    const adminMobile = normalizeIndianMobile(typeof body.admin_mobile === 'string' ? body.admin_mobile : '')
    if (!adminMobile) return NextResponse.json({ error: `Admin WhatsApp mobile: ${INDIAN_MOBILE_ERROR}` }, { status: 400 })
    if (adminName.length < 2) return NextResponse.json({ error: 'Enter the admin’s name' }, { status: 400 })
    // Everything else we keep about the school (DOCS/SCHOOL-ONBOARDING.md §1).
    const det = schoolDetailsSchema.safeParse(body.details)
    if (!det.success) return NextResponse.json({ error: det.error.issues[0]?.message ?? 'Check the school details' }, { status: 400 })
    const details: SchoolDetails = det.data
    let plan: PlanChoice | null = null
    if (body.plan != null) {
      const parsed = planSchema.safeParse(body.plan)
      if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid plan' }, { status: 400 })
      plan = parsed.data
      try { await quotePlan(plan) } catch (err) {
        if (err instanceof OnboardingError) return NextResponse.json({ error: err.message }, { status: err.status })
        throw err
      }
    } else if (tier && tier !== 'none') {
      return NextResponse.json({ error: 'Choose the plan price (Add School → Plan) — a paid plan needs its bill' }, { status: 400 })
    }

    if (!name || typeof name !== 'string' || !name.trim()) return NextResponse.json({ error: 'School name is required' }, { status: 400 })
    // Required: the school's first admin logs in with this email (the School ID is not a login).
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'A valid admin email address is required' }, { status: 400 })
    }

    await client.query('BEGIN')

    const schoolRes = await client.query(
      `INSERT INTO schools (name, type, city, country, phone, email, address)
       VALUES ($1, $2, $3, 'India', $4, $5, $6) RETURNING *`,
      [name.trim(), type || 'Private', details.city, details.phone ?? adminMobile, email, details.address]
    )
    const school = schoolRes.rows[0]
    await saveSchoolDetails(school.id, { ...details, phone: details.phone ?? adminMobile }, client)

    const schoolCode = generateSchoolCode(school.name, school.id)
    await client.query('UPDATE schools SET school_code = $1 WHERE id = $2', [schoolCode, school.id])
    school.school_code = schoolCode

    const passwordHash = await hashPassword(generateTempPassword(32))

    const ownerRes = await client.query(
      `INSERT INTO users (email, school_code, password_hash, role, school_id, first_login, is_primary_admin, full_name)
       VALUES ($1, $2, $3, 'school_admin', $4, TRUE, TRUE, $5)
       ON CONFLICT (school_code) DO NOTHING RETURNING id`,
      [email.trim().toLowerCase(), schoolCode, passwordHash, school.id, adminName || null]
    )
    if (!ownerRes.rows[0]?.id) throw new Error('School owner account could not be created')
    await client.query(
      `INSERT INTO user_profiles (user_id, full_name, phone, designation, updated_at) VALUES ($1, $2, $3, 'School admin', NOW())
       ON CONFLICT (user_id) DO UPDATE SET full_name = $2, phone = $3, updated_at = NOW()`,
      [ownerRes.rows[0].id, adminName, adminMobile])

    await client.query(
      `INSERT INTO school_subscriptions (school_id, tier) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [school.id, 'none'] // a paid plan is set by startNewSchoolPlan, together with its bill
    )

    // The current academic year from the school's start month (default June → 1 June – 31 May).
    const ay = academicYearFor(details.academicStartMonth, todayIST())
    await client.query(
      `INSERT INTO academic_years (school_id, label, start_date, end_date, is_current)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT DO NOTHING`,
      [school.id, ay.label, ay.start, ay.end]
    )
    // The classes it runs, section A each — ready on first login, editable.
    await seedClasses(school.id, details.classesFrom, details.classesTo, client)

    // Seed default Feedback Management categories for this school — the
    // same list existing schools were backfilled with in lib/db.ts.
    const feedbackSeed = buildFeedbackCategorySeedQuery(school.id)
    await client.query(feedbackSeed.sql, feedbackSeed.params)

    const token = generateResetToken()
    await client.query(
      `INSERT INTO password_reset_tokens (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
      [ownerRes.rows[0].id, hashResetToken(token)],
    )

    await client.query('COMMIT')

    // Plan, payment request and the WhatsApp pay link. With something to pay now, the login details go out
    // only after payment (O4); a monthly or complimentary plan gets them at once, as before.
    let onboarding: Awaited<ReturnType<typeof startNewSchoolPlan>> | null = null
    let planError: string | null = null
    if (plan) {
      try {
        onboarding = await startNewSchoolPlan(school.id, plan, { id: session.userId, name: session.displayName ?? `user #${session.userId}` })
      } catch (err) {
        console.error('[POST /api/schools] plan', err)
        planError = err instanceof Error ? err.message : 'The plan could not be set'
      }
    }
    if (onboarding?.billId) {
      return NextResponse.json({ ...school, school_code: schoolCode, setup_email_sent: false, bill_id: onboarding.billId, quote: onboarding.quote }, { status: 201 })
    }

    const resetUrl = `${process.env.APP_URL || 'https://welearnyoulearn.com'}/reset-password?token=${token}`
    let setupEmailSent = false
    try {
      await sendPasswordResetEmail({ to: email.trim(), name: school.name, resetUrl, schoolId: school.id })
      setupEmailSent = true
    } catch (err) {
      console.error('[email/onboarding] Failed:', err instanceof Error ? err.message : err)
    }

    return NextResponse.json({ ...school, school_code: schoolCode, setup_email_sent: setupEmailSent, bill_id: null, quote: onboarding?.quote ?? null, plan_error: planError }, { status: 201 })
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('[POST /api/schools]', error)
    const msg = error instanceof Error ? error.message : String(error)
    // Friendly messages for common constraint errors
    if (msg.includes('duplicate') || msg.includes('unique')) {
      if (msg.includes('email')) return NextResponse.json({ error: 'A school with this email already exists' }, { status: 409 })
      if (msg.includes('school_code')) return NextResponse.json({ error: 'School code conflict — please try again' }, { status: 409 })
    }
    return NextResponse.json({ error: msg || 'Failed to create school' }, { status: 500 })
  } finally {
    client.release()
  }
}
