import { NextResponse } from 'next/server'
import { getPlatformSession } from '@/lib/auth'

// GET /api/platform/me — which WLYL staff member is signed in, and their role. Platform Admin uses it to show only their
// own menu; every other API still checks the permission itself.
export async function GET() {
  try {
    const s = await getPlatformSession()
    if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    return NextResponse.json({ id: s.userId, name: s.displayName ?? 'WLYL team', role: s.platformRole ?? null })
  } catch (err) {
    console.error('[platform/me]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
