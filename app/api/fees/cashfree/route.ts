import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requireFeeAccess, schoolHasFeature, verifyPassword } from '@/lib/auth'
import { schoolCan } from '@/lib/school/roles'
import { auditSchool } from '@/lib/school/audit'
import { recheckSchoolCashfree, saveSchoolCashfree, schoolCashfreeStatus, SchoolCashfreeError } from '@/lib/schoolCashfree'
import { recentOnlineFeePayments } from '@/lib/feePayLinks'

// The school's own Cashfree account, for parents paying fees online (#652).
//   GET  /api/fees/cashfree?school_id=X  — where setup stands (never the secret) and the latest online payments
//   PUT  /api/fees/cashfree               — { school_id, password, app_id?, secret_key?, env?, active? } save keys or switch on/off
//   POST /api/fees/cashfree               — { school_id, action: 'check' } try the saved keys with Cashfree again
// Changing where a school's money goes is a school admin's job (the `settings` permission) or WLYL staff's, and
// every save asks for the person's own password again, like the school UPI ID does.

async function access(schoolId: unknown) {
  const a = await requireFeeAccess(schoolId as string)
  if (!a) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  if (!await schoolHasFeature(a.schoolId, 'online-payments')) {
    return { error: NextResponse.json({ error: 'Online payments is not enabled for this school' }, { status: 403 }) }
  }
  return { a }
}

const canChange = (role: string) => role === 'platform_admin' || schoolCan(role, 'settings')
const fail = (err: unknown, where: string) => {
  if (err instanceof SchoolCashfreeError) return NextResponse.json({ error: err.message }, { status: err.status })
  console.error(`[fees/cashfree] ${where}`, err instanceof Error ? err.message : err)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

export async function GET(req: NextRequest) {
  try {
    const { a, error } = await access(req.nextUrl.searchParams.get('school_id'))
    if (error) return error
    const [status, payments] = await Promise.all([schoolCashfreeStatus(a.schoolId), recentOnlineFeePayments(a.schoolId)])
    return NextResponse.json({ ...status, canChange: canChange(a.role), payments, returnPage: '/pay/done' })
  } catch (err) { return fail(err, 'GET') }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({})) as { school_id?: unknown; password?: unknown; app_id?: unknown; secret_key?: unknown; env?: unknown; active?: unknown }
    const { a, error } = await access(body.school_id)
    if (error) return error
    if (!canChange(a.role)) return NextResponse.json({ error: 'Only the school admin can change online payment settings.' }, { status: 403 })
    if (typeof body.password !== 'string' || !body.password) return NextResponse.json({ error: 'Enter your password to confirm.' }, { status: 400 })
    const { rows: [user] } = await pool.query<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = $1`, [a.userId])
    if (!user?.password_hash || !await verifyPassword(body.password, user.password_hash)) {
      return NextResponse.json({ error: 'Incorrect password' }, { status: 401 })
    }
    const status = await saveSchoolCashfree(a.schoolId, {
      appId: typeof body.app_id === 'string' ? body.app_id : undefined,
      secret: typeof body.secret_key === 'string' ? body.secret_key : undefined,
      env: typeof body.env === 'string' ? body.env : undefined,
      active: typeof body.active === 'boolean' ? body.active : undefined,
    }, a.actor)
    await auditSchool({
      schoolId: a.schoolId, actorType: a.role === 'platform_admin' ? 'wlyl_staff' : 'school_staff', actorId: a.userId, actorName: a.actor,
      action: 'fees.online_keys', entityType: 'cashfree', entityId: null,
      // Never the keys: only what changed.
      details: { newKeys: typeof body.secret_key === 'string' && !!body.secret_key, env: status.env, active: status.active },
    })
    return NextResponse.json(status)
  } catch (err) { return fail(err, 'PUT') }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({})) as { school_id?: unknown; action?: unknown }
    const { a, error } = await access(body.school_id)
    if (error) return error
    if (!canChange(a.role)) return NextResponse.json({ error: 'Only the school admin can check the Cashfree keys.' }, { status: 403 })
    if (body.action !== 'check') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    const ok = await recheckSchoolCashfree(a.schoolId)
    return NextResponse.json({ ok })
  } catch (err) { return fail(err, 'POST') }
}
