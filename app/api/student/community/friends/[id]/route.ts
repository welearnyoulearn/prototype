import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { friendActionInput } from '@/lib/community/rules'
import { actOnFriendship } from '@/lib/community/friends'
import { assertNotMuted } from '@/lib/community/service'
import { bodyOf, idOf, studentRoute } from '@/lib/community/routes'

// POST /api/student/community/friends/[id] { action: accept|decline|cancel|unfriend|block } → { status }.
// A muted student can still decline, cancel, unfriend and block.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return studentRoute('friend action', async me => {
    const id = idOf((await params).id)
    const { action } = await bodyOf(req, friendActionInput)
    if (action === 'accept') await assertNotMuted(pool, me.studentId)
    return NextResponse.json(await actOnFriendship(pool, me, id, action))
  }, { write: true, allowMuted: true })
}
