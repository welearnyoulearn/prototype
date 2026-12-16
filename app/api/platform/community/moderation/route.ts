import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { moderationInput } from '@/lib/community/rules'
import { moderate, moderationQueue } from '@/lib/community/service'
import { bodyOf, platformRoute } from '@/lib/community/routes'

// GET /api/platform/community/moderation?status=open — flagged and reported items no moderator has acted on yet.
export async function GET() {
  return platformRoute('moderation', async () => NextResponse.json(await moderationQueue(pool), { headers: { 'Cache-Control': 'private, no-store' } }))
}

// POST /api/platform/community/moderation { targetType, targetId, action: hide|restore|mute|warn, note? } — logged.
export async function POST(req: Request) {
  return platformRoute('moderate', async actor => {
    await moderate(pool, actor, await bodyOf(req, moderationInput))
    return NextResponse.json({ ok: true })
  })
}
