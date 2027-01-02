import { NextResponse } from 'next/server'
import { requireSchoolPermission } from '@/lib/auth'
import { ledger } from '@/lib/whatsappCredits/store'

// GET /api/school/whatsapp/ledger — every credit in and out of the school's WhatsApp balance, newest first (#696).
export async function GET() {
  const session = await requireSchoolPermission(['notices', 'plan'])
  if (!session?.schoolId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ entries: await ledger(session.schoolId, 100) }, { headers: { 'cache-control': 'no-store' } })
  } catch (err) {
    console.error('[school/whatsapp/ledger]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
