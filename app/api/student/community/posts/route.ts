import { after } from 'next/server'
import pool from '@/lib/db'
import { postInput } from '@/lib/community/rules'
import { createPost, draftAiAnswer } from '@/lib/community/service'
import { bodyOf, studentRoute, writtenResponse } from '@/lib/community/routes'

// POST /api/student/community/posts { kind, subject, body, audience } → 201 { post } | 200 { care, message } | 422 { code, message }.
// A new doubt gets an AI draft answer after the response.
export async function POST(req: Request) {
  return studentRoute('posts', async me => {
    const input = await bodyOf(req, postInput)
    const result = await createPost(pool, me, input)
    if (!result.care && input.kind === 'doubt') after(() => draftAiAnswer(pool, result.item.id, me.band, input.subject, input.body))
    return writtenResponse('post', result)
  }, { write: true })
}
