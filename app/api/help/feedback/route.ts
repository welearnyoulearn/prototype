import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { clientAddress, reserveCount } from '@/lib/authRateLimit'

const bodySchema = z.object({ slug: z.string().min(1).max(80), helpful: z.boolean() })

// POST /api/help/feedback { slug, helpful } — "Was this helpful?" on a guide. Public (no login);
// one vote per address per guide per day, so the counts cannot be flooded.
export async function POST(req: NextRequest) {
  try {
    const body = bodySchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: 'slug and helpful are required' }, { status: 400 })
    const { slug, helpful } = body.data
    await ensureDB()
    const day = new Date().toISOString().slice(0, 10)
    if (!await reserveCount(`help-feedback:${clientAddress(req)}:${slug}:${day}`, 1)) return NextResponse.json({ ok: true })
    const col = helpful ? 'helpful_yes' : 'helpful_no'
    const { rowCount } = await pool.query(`UPDATE help_guides SET ${col} = ${col} + 1 WHERE slug = $1 AND published`, [slug])
    if (!rowCount) return NextResponse.json({ error: 'Guide not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[help/feedback]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
