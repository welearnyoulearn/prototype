import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getParentSession } from '@/lib/auth'
import { payLinkView } from '@/lib/billPayLinks'
import { AddonError, parentAddonView, startAddonOrder } from '@/lib/aiAddon/store'

// AI tutor add-on (#697): a parent buys the AI tutor for one child, paid to WLYL.
// Who can call: a signed-in parent, for their own child only.
const studentParam = z.coerce.number().int().positive()
const postBody = z.object({ student_id: z.number().int().positive() })
const noStore = { 'cache-control': 'no-store' }

function fail(where: string, err: unknown) {
  if (err instanceof AddonError) return NextResponse.json({ error: err.message }, { status: err.status })
  console.error(`[parent/ai-addon ${where}]`, err)
  return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
}

// GET /api/parent/ai-addon?student_id=N — the price, whether the child has the add-on, questions used, and any open link.
export async function GET(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = studentParam.safeParse(req.nextUrl.searchParams.get('student_id'))
  if (!id.success) return NextResponse.json({ error: 'Invalid student_id' }, { status: 400 })
  try {
    const view = await parentAddonView(session.parentId, session.schoolId, id.data)
    return NextResponse.json({ ...view, openLink: view.openLink ? await payLinkView(view.openLink) : null }, { headers: noStore })
  } catch (err) { return fail('GET', err) }
}

// POST /api/parent/ai-addon { student_id } — makes (or reuses) the Cashfree payment link for the add-on at today's price.
export async function POST(req: NextRequest) {
  const session = await getParentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = postBody.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    const link = await startAddonOrder(session.parentId, session.schoolId, body.data.student_id)
    if (!link) return NextResponse.json({ error: 'Online payment isn’t switched on yet. Please try again later.' }, { status: 503 })
    return NextResponse.json({ link: await payLinkView(link) }, { headers: noStore })
  } catch (err) { return fail('POST', err) }
}
