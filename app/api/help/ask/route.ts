import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { clientAddress, reserveCount } from '@/lib/authRateLimit'
import { completeOnce } from '@/lib/tutor'
import { checkQuery } from '@/lib/studentSearch/safety'
import { askPrompt, HELP_AUDIENCES, NO_ANSWER, searchGuides, type HelpSearchDoc, type HelpStep } from '@/lib/help/guides'

// `role` is sent by a portal's Help tab, so a parent is not answered from the school admin's guides.
const bodySchema = z.object({ q: z.string().trim().min(3).max(200), role: z.enum(HELP_AUDIENCES).optional() })
type Row = Omit<HelpSearchDoc, 'body'> & { steps: HelpStep[] }

// POST /api/help/ask { q, role? } — the Help Centre "Ask" box. Public. Finds the best-matching published guides and asks the
// AI to answer from those guides only. { answer: null } means "show the search results instead": AI not configured
// or failing, no guide matched, the AI said the guides do not answer it, the question was flagged, or the hourly cap
// (20 per address) is used up. Guides used are always returned so the page can link them.
export async function POST(req: NextRequest) {
  try {
    const body = bodySchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: 'Ask a question of 3 to 200 characters' }, { status: 400 })
    const q = body.data.q
    await ensureDB()
    const { rows } = await pool.query<Row>(`SELECT slug, title, summary, audience, app, category, keywords, steps FROM help_guides WHERE published AND ($1::text IS NULL OR audience = $1)`, [body.data.role ?? null])
    const matched = searchGuides(rows.map(({ steps, ...r }) => ({ ...r, body: steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n') })), q, 3)
    const guides = matched.map(g => ({ slug: g.slug, title: g.title }))
    if (!matched.length || checkQuery(q)) return NextResponse.json({ answer: null, guides })
    if (!await reserveCount(`help-ask:${clientAddress(req)}:${new Date().toISOString().slice(0, 13)}`, 20)) return NextResponse.json({ answer: null, guides })
    const text = (await completeOnce(askPrompt(q, matched), { maxTokens: 400, timeoutMs: 15_000 }))?.trim()
    const answer = text && !text.includes(NO_ANSWER) ? text.slice(0, 2000) : null
    return NextResponse.json({ answer, guides })
  } catch (err) {
    console.error('[help/ask]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
