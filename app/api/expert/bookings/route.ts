import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getExpertSession } from '@/lib/experts/auth'
import { listBookings } from '@/lib/experts/expert'
import { fail, noStore } from '@/lib/experts/http'

// GET /api/expert/bookings — Experts (#666): the psychologist's paid sessions, with the child's first name, class and
// the parent's note. Who can call: a signed-in expert.
export async function GET() {
  const s = await getExpertSession(pool)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try { return NextResponse.json({ bookings: await listBookings(pool, s.expertId) }, { headers: noStore }) } catch (err) { return fail('expert/bookings GET', err) }
}
