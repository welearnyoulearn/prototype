import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { messageInput, parseId } from '@/lib/community/rules'
import { readChat, sendChat } from '@/lib/community/friends'
import { bodyOf, idOf, studentRoute, writtenResponse } from '@/lib/community/routes'

type Ctx = { params: Promise<{ friendshipId: string }> }

// GET /api/student/community/chats/[friendshipId]?after=<id> — messages (new ones only with ?after), the friend, open.
export async function GET(req: NextRequest, { params }: Ctx) {
  return studentRoute('chat', async me => NextResponse.json(
    await readChat(pool, me, idOf((await params).friendshipId), parseId(req.nextUrl.searchParams.get('after')))))
}

// POST /api/student/community/chats/[friendshipId] { body } → 201 { message } | 200 { care, message } | 422 | 403 QUIET_HOURS
export async function POST(req: Request, { params }: Ctx) {
  return studentRoute('chat send', async me => {
    const id = idOf((await params).friendshipId)
    const { body } = await bodyOf(req, messageInput)
    return writtenResponse('message', await sendChat(pool, me, id, body))
  }, { write: true })
}
