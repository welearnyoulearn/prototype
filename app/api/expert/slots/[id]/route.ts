import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getExpertSession } from '@/lib/experts/auth'
import { removeSlot } from '@/lib/experts/expert'
import { fail, idParam } from '@/lib/experts/http'

type Ctx = { params: Promise<{ id: string }> }

// DELETE /api/expert/slots/[id] — Experts (#666): remove a session time nobody has booked. Who can call: its psychologist.
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    await removeSlot(pool, s.expertId, id.data)
    return NextResponse.json({ ok: true })
  } catch (err) { return fail('expert/slots DELETE', err) }
}
