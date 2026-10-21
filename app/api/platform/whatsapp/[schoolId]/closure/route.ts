import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePlatformAdmin } from '@/lib/auth'
import { ClosureError, closeSchoolWhatsapp, listRefunds, planClosure } from '@/lib/whatsappClosure'

const paramsSchema = z.object({ schoolId: z.coerce.number().int().positive() })
const bodySchema = z.object({ manualReference: z.string().trim().max(120).optional() }).strict()

// GET — what closing this school's WhatsApp account would do: plan credit that expires, paid credit refunded
// to each original payment (and any part to pay by bank transfer), debt left, earlier refunds.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  if (!await requirePlatformAdmin()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid school id' }, { status: 400 })
  try {
    const [plan, refunds] = await Promise.all([planClosure(p.data.schoolId), listRefunds(p.data.schoolId)])
    return NextResponse.json({ ...plan, refunds })
  } catch (err) {
    if (err instanceof ClosureError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[API] platform/whatsapp/closure GET', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST — close it: WhatsApp off, messages stopped, plan credit expires, paid credit refunded to the original
// payments through Cashfree (offline credit by bank transfer: reference required).
export async function POST(req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid school id' }, { status: 400 })
  const body = bodySchema.safeParse(await req.json().catch(() => ({})))
  if (!body.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    const out = await closeSchoolWhatsapp(p.data.schoolId, { by: session.displayName ?? `platform admin #${session.userId}`, manualReference: body.data.manualReference })
    return NextResponse.json(out)
  } catch (err) {
    if (err instanceof ClosureError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[API] platform/whatsapp/closure POST', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
