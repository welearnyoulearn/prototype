import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getParentSession } from '@/lib/auth'
import { listPsychologists } from '@/lib/experts/family'
import { cashfreeConfig } from '@/lib/experts/cashfree'
import { POLICY } from '@/lib/experts/rules'
import { fail, noStore } from '@/lib/experts/http'

// GET /api/parent/experts — Experts (#666): checked psychologists with their free times for the next 30 days, the fee,
// and the policies a parent reads before booking. Who can call: a signed-in parent whose school has expert-sessions.
export async function GET() {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ psychologists: await listPsychologists(pool), paymentsReady: !!cashfreeConfig(), policy: POLICY }, { headers: noStore })
  } catch (err) { return fail('parent/experts GET', err) }
}
