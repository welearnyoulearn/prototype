import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { deletePost, getPost } from '@/lib/community/service'
import { idOf, studentRoute } from '@/lib/community/routes'

type Ctx = { params: Promise<{ id: string }> }

// GET /api/student/community/posts/[id] — the post and its visible comments.
export async function GET(_req: Request, { params }: Ctx) {
  return studentRoute('post', async me => NextResponse.json(await getPost(pool, me, idOf((await params).id))))
}

// DELETE /api/student/community/posts/[id] — the author removes their own post.
export async function DELETE(_req: Request, { params }: Ctx) {
  return studentRoute('post delete', async me => {
    await deletePost(pool, me, idOf((await params).id))
    return new Response(null, { status: 204 })
  }, { write: true })
}
