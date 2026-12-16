import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { bestInput } from '@/lib/community/rules'
import { chooseBest } from '@/lib/community/service'
import { bodyOf, idOf, studentRoute } from '@/lib/community/routes'

// POST /api/student/community/posts/[id]/best { commentId } — the doubt's author picks the best answer.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return studentRoute('best', async me => {
    const postId = idOf((await params).id)
    const { commentId } = await bodyOf(req, bestInput)
    await chooseBest(pool, me, postId, commentId)
    return NextResponse.json({ ok: true })
  }, { write: true })
}
