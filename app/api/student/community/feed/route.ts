import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { feedQuery } from '@/lib/community/rules'
import { CommunityError, feed } from '@/lib/community/service'
import { studentRoute } from '@/lib/community/routes'

// GET /api/student/community/feed?scope=all|school&kind=&cursor= — 20 visible posts in my age band, newest first.
export async function GET(req: NextRequest) {
  return studentRoute('feed', async me => {
    const q = feedQuery.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!q.success) throw new CommunityError(400, 'INVALID', 'Invalid filter')
    return NextResponse.json(await feed(pool, me, q.data))
  })
}
