import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { reactInput } from '@/lib/community/rules'
import { react } from '@/lib/community/service'
import { bodyOf, idOf, studentRoute } from '@/lib/community/routes'

// POST /api/student/community/posts/[id]/react { kind: like|helped, on } → { likes, helped, mine }. The first "helped"
// from each student pays the author points.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return studentRoute('react', async me => {
    const postId = idOf((await params).id)
    const { kind, on } = await bodyOf(req, reactInput)
    return NextResponse.json(await react(pool, me, postId, kind, on))
  }, { write: true })
}
