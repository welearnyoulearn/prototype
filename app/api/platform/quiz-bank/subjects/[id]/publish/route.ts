import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { bankErrorResponse, positiveId, setPublished } from '@/lib/quizBank'
import { audited } from '@/lib/staff/auditedRoute'

const body = z.object({ published: z.boolean() })

// POST /api/platform/quiz-bank/subjects/[id]/publish { published } — after the spot-check, make the subject's
// questions available to the daily quiz (or take them back out).
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requirePlatformAdmin('content')
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const id = positiveId((await params).id)
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!id || !parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    return NextResponse.json(await setPublished(id, parsed.data.published, admin.userId))
  } catch (err) { return bankErrorResponse(err, 'publish') }
}

// Each successful change writes one line to Platform Admin → Audit Log (#618).
export const POST = audited(handlePOST)
