import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getParentSession } from '@/lib/auth'
import { AddonError, parentAddonView, syncChildAddonLinks } from '@/lib/aiAddon/store'

// POST /api/parent/ai-addon/check { student_id } — the parent's "I've paid" button (#697). Reads the child's open
// payment links back from Cashfree, records a payment the webhook hasn't brought yet, and answers whether the add-on is on.
// Who can call: a signed-in parent, for their own child only.
const postBody = z.object({ student_id: z.number().int().positive() })

export async function POST(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = postBody.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    // Ownership first, so a parent can't poke another child's links.
    await parentAddonView(session.parentId, session.schoolId, body.data.student_id)
    const recorded = await syncChildAddonLinks(body.data.student_id)
    const view = await parentAddonView(session.parentId, session.schoolId, body.data.student_id)
    return NextResponse.json({ recorded, active: view.active, validUntil: view.validUntil }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    if (err instanceof AddonError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[parent/ai-addon/check]', err)
    return NextResponse.json({ error: 'We couldn’t check the payment just now. Please try again.' }, { status: 500 })
  }
}
