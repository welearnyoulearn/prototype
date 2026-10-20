import { NextResponse } from 'next/server'
import { getSession, type JWTPayload } from './auth'

// School admin / principal of their own school — the only people who spend WhatsApp credit.
// The school always comes from the session, never from the request.
export async function requireWhatsappAdmin(): Promise<{ session: JWTPayload; schoolId: number } | { error: NextResponse }> {
  const session = await getSession()
  if (!session) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!['school_admin', 'principal'].includes(session.role) || !session.schoolId) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { session, schoolId: session.schoolId }
}
