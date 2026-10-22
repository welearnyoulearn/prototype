import { NextRequest, NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth'
import { onboardingStatus } from '@/lib/planOnboarding'

// GET /api/platform/schools/<id>/onboarding — live status of the school's latest plan bill: WhatsApp sent /
// delivered / read, payment started, paid and verified, plan active, invoice and login sent. Polled by the
// Add School wizard every few seconds. DOCS/PAYMENTS-WORKFLOW.md §2.5.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: 'Invalid school id' }, { status: 400 })
  try {
    return NextResponse.json({ status: await onboardingStatus(Number(id)) })
  } catch (err) {
    console.error('[platform/onboarding]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
