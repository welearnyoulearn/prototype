import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { AddonError, setSchoolAllowed } from '@/lib/aiAddon/store'

const paramsSchema = z.object({ schoolId: z.coerce.number().int().positive() })
const bodySchema = z.object({ allowed: z.boolean() })

// PATCH /api/platform/ai-addon/schools/[schoolId] { allowed } — lets a school's parents buy the AI tutor add-on, or stops
// new purchases there (#697). Children who already have it keep it until it ends. Only people who can change prices.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  const session = await requirePlatformAdmin('pricing')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  const body = bodySchema.safeParse(await req.json().catch(() => null))
  if (!p.success || !body.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    await setSchoolAllowed(p.data.schoolId, body.data.allowed, { id: session.userId, email: null, name: session.displayName ?? `staff #${session.userId}` })
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof AddonError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[platform/ai-addon/school]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
