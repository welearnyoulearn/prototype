import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getParentSession } from '@/lib/auth'
import { stopTuition } from '@/lib/experts/family'
import { fail, idParam } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// POST /api/parent/tuitions/[id]/stop — Experts (#666): stop a tuition. A paid month runs to its end; nothing more is
// charged (there is no autopay). Who can call: the parent who enrolled the child, even if the feature is later off.
export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    return NextResponse.json(await stopTuition(pool, { parentId: session.parentId }, id.data))
  } catch (err) { return fail('parent/tuitions stop', err) }
}
