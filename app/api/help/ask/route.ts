import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { clientAddress, reserveCount } from '@/lib/authRateLimit'
import { completeOnce } from '@/lib/tutor'
import { checkQuery, STUDENT_MESSAGES } from '@/lib/studentSearch/safety'
import { askPrompt, coverage, HELP_AUDIENCES, NO_ANSWER, searchGuides, withPrevious, type HelpSearchDoc, type HelpStep } from '@/lib/help/guides'
import { SUPPORT_ROLES } from '@/lib/support/rules'
import { supportActor } from '@/lib/support/service'

// `role` is sent by a portal's Help tab, so a parent is not answered from the school admin's guides. `previous` is the
// question before this one in the same chat.
const bodySchema = z.object({ q: z.string().trim().min(3).max(200), role: z.enum(HELP_AUDIENCES).optional(), previous: z.string().trim().max(200).optional() })
type Row = Omit<HelpSearchDoc, 'body'> & { steps: HelpStep[] }

// POST /api/help/ask { q, role?, previous? } — the Help Centre "Ask" box. Public. Finds the best-matching published guides and asks the
// AI to answer from those guides only. { answer: null } means "show the search results instead": AI not configured
// or failing, no guide matched, the AI said the guides do not answer it, the question was flagged, or the hourly cap
// (20 per address, or 40 per signed-in person, because a whole school can share one address) is used up. Guides used are
// always returned so the page can link them. With no AI answer, `steps` holds the closest guide's own steps when it covers
// at least half the question. `support` is set, and nothing else, when the words suggest the person may be in distress.
export async function POST(req: NextRequest) {
  try {
    const body = bodySchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: 'Ask a question of 3 to 200 characters' }, { status: 400 })
    const q = body.data.q
    await ensureDB()
    const { rows } = await pool.query<Row>(`SELECT slug, title, summary, audience, app, category, keywords, steps FROM help_guides WHERE published AND ($1::text IS NULL OR audience = $1)`, [body.data.role ?? null])
    const previous = body.data.previous || undefined
    const flag = checkQuery(q)
    if (flag === 'support') return NextResponse.json({ answer: null, guides: [], support: STUDENT_MESSAGES.support.body })
    const matched = searchGuides(rows.map(({ steps, ...r }) => ({ ...r, body: steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n') })), withPrevious(q, previous), 3)
    const guides = matched.map(g => ({ slug: g.slug, title: g.title }))
    const best = matched[0]
    const steps = best && coverage(best, withPrevious(q, previous)) >= 0.5 ? { slug: best.slug, title: best.title, text: best.body } : null
    const noAnswer = () => NextResponse.json({ answer: null, guides, steps })
    if (!matched.length || flag) return noAnswer()
    const portal = SUPPORT_ROLES.find(r => r === body.data.role)
    const actor = portal ? await supportActor(portal) : null
    const hour = new Date().toISOString().slice(0, 13)
    if (!await reserveCount(actor ? `help-ask:${actor.role}:${actor.id}:${hour}` : `help-ask:${clientAddress(req)}:${hour}`, actor ? 40 : 20)) return noAnswer()
    const text = (await completeOnce(askPrompt(q, matched, previous), { maxTokens: 400, timeoutMs: 15_000 }))?.trim()
    const answer = text && !text.includes(NO_ANSWER) ? text.slice(0, 2000) : null
    return answer ? NextResponse.json({ answer, guides, steps: null }) : noAnswer()
  } catch (err) {
    console.error('[help/ask]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
