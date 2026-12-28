import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { endSession } from '@/lib/experts/auth'

// POST /api/expert/auth/logout — Experts (#666): ends the expert's sign-in. Who can call: anyone (no-op without one).
export async function POST() {
  try {
    await endSession(pool)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[expert/auth/logout]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
