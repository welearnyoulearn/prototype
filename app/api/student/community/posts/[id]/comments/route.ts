import pool from '@/lib/db'
import { commentInput } from '@/lib/community/rules'
import { addComment } from '@/lib/community/service'
import { bodyOf, idOf, studentRoute, writtenResponse } from '@/lib/community/routes'

// POST /api/student/community/posts/[id]/comments { body } → 201 { comment } | 200 { care, message } | 422 { code, message }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return studentRoute('comment', async me => {
    const postId = idOf((await params).id)
    const { body } = await bodyOf(req, commentInput)
    return writtenResponse('comment', await addComment(pool, me, postId, body))
  }, { write: true })
}
