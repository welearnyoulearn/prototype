import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { parentVoteInput } from '@/lib/community/rules'
import { parentDecide } from '@/lib/community/friends'
import { bodyOf, idOf, parentRoute } from '@/lib/community/routes'

// POST /api/parent/community/requests/[id] { approve } → { status }. Both children's parents must approve.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return parentRoute('parent decide', async (parentId, schools) => {
    const id = idOf((await params).id)
    const { approve } = await bodyOf(req, parentVoteInput)
    return NextResponse.json(await parentDecide(pool, parentId, schools, id, approve))
  })
}
