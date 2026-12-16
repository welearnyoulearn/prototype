import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { reportInput } from '@/lib/community/rules'
import { report } from '@/lib/community/service'
import { bodyOf, studentRoute } from '@/lib/community/routes'

// POST /api/student/community/report { targetType, targetId, reason } → 201. Three students reporting hides a post or comment.
export async function POST(req: Request) {
  return studentRoute('report', async me => {
    await report(pool, me, await bodyOf(req, reportInput))
    return NextResponse.json({ ok: true }, { status: 201 })
  }, { write: true, allowMuted: true })
}
