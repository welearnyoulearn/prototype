import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { clientAddress, reserveCount } from '@/lib/authRateLimit'
import { checkQuery } from '@/lib/studentSearch/safety'

const bodySchema = z.object({ q: z.string().trim().min(2).max(120), results: z.number().int().min(0).max(50) })

// POST /api/help/search-log { q, results } — the Help Centre search runs in the browser; it reports each search
// the person paused on, for the "top searches / no result" report. Public; capped per address per hour.
export async function POST(req: NextRequest) {
  try {
    const body = bodySchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: 'q and results are required' }, { status: 400 })
    // A search holding a phone number, email or ID number (or another flagged search) is not stored.
    if (checkQuery(body.data.q)) return NextResponse.json({ ok: true })
    await ensureDB()
    const hour = new Date().toISOString().slice(0, 13)
    if (!await reserveCount(`help-search:${clientAddress(req)}:${hour}`, 60)) return NextResponse.json({ ok: true })
    await pool.query(`INSERT INTO help_searches (query, results) VALUES ($1, $2)`, [body.data.q.toLowerCase(), body.data.results])
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[help/search-log]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
