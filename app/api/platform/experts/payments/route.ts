import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { listPayments } from '@/lib/experts/admin'
import { fail, noStore } from '@/lib/experts/http'

// GET /api/platform/experts/payments — Experts (#666): paid sessions and tuition months, refunds due first, then
// failed payouts. Who can call: WLYL staff with the experts permission.
export async function GET() {
  const session = await requirePlatformAdmin('experts')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try { return NextResponse.json({ payments: await listPayments(pool) }, { headers: noStore }) } catch (err) { return fail('platform/experts/payments GET', err) }
}
