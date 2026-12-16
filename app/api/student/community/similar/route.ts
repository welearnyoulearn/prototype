import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { similarDoubts } from '@/lib/community/service'
import { studentRoute } from '@/lib/community/routes'

// GET /api/student/community/similar?q= — up to 3 answered doubts in my band that share a long word with q.
export async function GET(req: NextRequest) {
  return studentRoute('similar', async me =>
    NextResponse.json(await similarDoubts(pool, me, (req.nextUrl.searchParams.get('q') ?? '').slice(0, 1000))))
}
