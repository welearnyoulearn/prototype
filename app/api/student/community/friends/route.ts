import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { friendRequestInput } from '@/lib/community/rules'
import { listFriends, sendRequest } from '@/lib/community/friends'
import { bodyOf, studentRoute } from '@/lib/community/routes'

// GET /api/student/community/friends — friends, incoming, outgoing (with status), suggestions, hasParent.
export async function GET() {
  return studentRoute('friends', async me => NextResponse.json(await listFriends(pool, me)))
}

// POST /api/student/community/friends { studentId } → 201 { friendshipId, status }
export async function POST(req: Request) {
  return studentRoute('friend request', async me => {
    const { studentId } = await bodyOf(req, friendRequestInput)
    return NextResponse.json(await sendRequest(pool, me, studentId), { status: 201 })
  }, { write: true })
}
