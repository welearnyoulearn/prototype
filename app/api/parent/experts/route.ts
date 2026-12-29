import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getParentSession, schoolHasFeature } from '@/lib/auth'
import { listExperts } from '@/lib/experts/family'
import { cashfreeConfig } from '@/lib/experts/cashfree'
import { EXPERT_KINDS, KIND_FEATURE, POLICY } from '@/lib/experts/rules'
import { fail, noStore } from '@/lib/experts/http'

// GET /api/parent/experts?kind=psychologist|tutor|career_counsellor — Experts (#666, #671): checked experts of one kind
// with every free time for the next 30 days, the fee, and the policies a parent reads before booking. Tutors here are
// for a one-hour doubt session. Who can call: a signed-in parent whose school has that kind's feature on
// (psychologist: expert-sessions, tutor: tuitions, career_counsellor: careers).
const kindParam = z.enum(EXPERT_KINDS).default('psychologist')

export async function GET(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const kind = kindParam.safeParse(req.nextUrl.searchParams.get('kind') ?? undefined)
  if (!kind.success) return NextResponse.json({ error: 'Invalid kind' }, { status: 400 })
  try {
    if (!await schoolHasFeature(session.schoolId, KIND_FEATURE[kind.data])) {
      return NextResponse.json({ error: 'This feature is not on for your school.', code: 'FEATURE_DISABLED', feature: KIND_FEATURE[kind.data] }, { status: 403 })
    }
    const experts = await listExperts(pool, kind.data, session.schoolId)
    // `psychologists` stays for older app versions that read it.
    return NextResponse.json({ experts, ...(kind.data === 'psychologist' ? { psychologists: experts } : {}), paymentsReady: !!cashfreeConfig(), policy: POLICY }, { headers: noStore })
  } catch (err) { return fail('parent/experts GET', err) }
}
