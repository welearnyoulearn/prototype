import { NextResponse } from 'next/server'
import { getPlatformSession, platformTwoStepRequired } from '@/lib/auth'

// GET /api/platform/me — which WLYL staff member is signed in, and their role. Platform Admin uses it to show only their
// own menu; every other API still checks the permission itself.
export async function GET() {
  try {
    // Allowed without two-step sign-in so the menu can send them to set it up when it is required (#620).
    const s = await getPlatformSession(undefined, { forTwoStepSetup: true })
    if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    return NextResponse.json({ id: s.userId, name: s.displayName ?? 'WLYL team', role: s.platformRole ?? null,
      twoStepOn: !!s.twoStepOn, twoStepNeeded: platformTwoStepRequired() && !s.twoStepOn })
  } catch (err) {
    console.error('[platform/me]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
