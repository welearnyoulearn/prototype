import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { HELP_AUDIENCES } from '@/lib/help/guides'
import { loadGuides } from '@/lib/help/load'
import { legalInfo } from '@/lib/legalInfo'

const roleSchema = z.enum(HELP_AUDIENCES)

// GET /api/help/guides?role=parent — published guides for one role, with the support contact, for a portal's Help tab.
// Public, like /help itself: published guides hold no school data.
export async function GET(req: NextRequest) {
  const role = roleSchema.safeParse(req.nextUrl.searchParams.get('role'))
  if (!role.success) return NextResponse.json({ error: 'role is required' }, { status: 400 })
  const guides = await loadGuides()
  if (!guides) return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  const { email, phone } = legalInfo()
  return NextResponse.json({ guides: guides.filter(g => g.audience === role.data), contact: { email, phone } })
}
