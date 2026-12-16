import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { myCommunity } from '@/lib/community/service'
import { studentRoute } from '@/lib/community/routes'

// GET /api/student/community/me → { band, muted: null | { until }, counts: { posts, helped, best } }
export async function GET() {
  return studentRoute('me', async me => NextResponse.json(await myCommunity(pool, me)))
}
