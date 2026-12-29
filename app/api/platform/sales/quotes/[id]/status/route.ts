import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { closeQuotePayLinks } from '@/lib/quotePayLinks'
import { addDays } from '@/lib/planExpiry'
import { todayIST } from '@/lib/istDate'
import { nextStatus, quoteActionSchema } from '@/lib/sales/quotes'
import { actorFor, canSeeQuote, getQuote, loadSettings, parseId } from '@/lib/sales/server'

// POST /api/platform/sales/quotes/[id]/status — { action: submit | approve | reject | sent | won | lost | reopen }.
// Approve and reject need a sales manager or above. Marking a quote sent starts its validity again from today.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePlatformAdmin(['sales.quotes', 'sales.approve'])
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = parseId((await params).id)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = quoteActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid action' }, { status: 400 })
  const a = parsed.data
  try {
    const quote = await getQuote(id)
    if (!quote || !canSeeQuote(session, quote)) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    const step = nextStatus(
      { status: quote.status, needsApproval: quote.totals.needsApproval, hasSchool: !!quote.schoolId, wasSent: !!quote.sentAt },
      a.action, actorFor(session, quote))
    if ('error' in step) return NextResponse.json({ error: step.error }, { status: 409 })
    const validUntil = a.action === 'sent' ? addDays(todayIST(), (await loadSettings()).validDays) : null
    const note = a.action === 'approve' || a.action === 'reject' ? a.note : null
    const reason = a.action === 'lost' ? a.reason : null
    // The status is checked again in the UPDATE, so two people acting at once can't both move it.
    const { rowCount } = await pool.query(
      `UPDATE sales_quotes SET status = $2,
         review_note = COALESCE($4, review_note),
         reviewed_by = CASE WHEN $4::text IS NULL THEN reviewed_by ELSE $5 END,
         reviewed_at = CASE WHEN $4::text IS NULL THEN reviewed_at ELSE NOW() END,
         lost_reason = COALESCE($6, CASE WHEN $2 = 'lost' THEN lost_reason ELSE '' END),
         sent_at = CASE WHEN $8 = 'sent' THEN NOW() ELSE sent_at END,
         valid_until = COALESCE($7::date, valid_until),
         closed_at = CASE WHEN $2 IN ('won', 'lost') THEN NOW() ELSE NULL END,
         updated_at = NOW()
       WHERE id = $1 AND status = $3`,
      [id, step.to, quote.status, note, session.userId, reason, validUntil, a.action])
    if (!rowCount) return NextResponse.json({ error: 'Someone else just changed this quote. Reload and try again' }, { status: 409 })
    await auditStaff(session, `sales_quote_${a.action}`, 'sales_quote', id, quote.schoolName, { from: quote.status, to: step.to, note, reason })
    // A lost quote's pay link must not take money any more (#657).
    if (step.to === 'lost') await closeQuotePayLinks(id).catch(err => console.error('[quotes/:id/status] close pay links', id, err))
    return NextResponse.json(await getQuote(id))
  } catch (err) {
    console.error('[platform/sales/quotes/:id/status POST]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
