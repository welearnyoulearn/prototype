import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { addCredit, closeWalletAndRefund, ensureMonthlyGrant } from '@/lib/whatsappWallet'
import { getSchoolDashboard } from '@/lib/whatsappDashboard'
import { cancelCampaign, resumePausedCampaigns } from '@/lib/whatsappCampaigns'

const paramsSchema = z.object({ schoolId: z.coerce.number().int().positive() })
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional()

// A recharge adds credit (and pays off any negative balance first, since it is one number).
// A correction can go either way but must say why.
const creditSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('topup'),
    amount: z.number().positive().max(1_000_000),
    reference: z.string().trim().min(1).max(120),
    note: z.string().trim().max(300).optional(),
  }).strict(),
  // Account closure: refund the unused paid credit (already paid out by WLYL — reference required);
  // unused plan credit expires; unfinished messages are stopped.
  z.object({
    type: z.literal('closure_refund'),
    reference: z.string().trim().min(3).max(120),
    note: z.string().trim().max(300).optional(),
  }).strict(),
  z.object({
    type: z.literal('adjustment'),
    amount: z.number().refine(n => n !== 0, 'Amount cannot be zero').refine(n => Math.abs(n) <= 1_000_000, 'Too large'),
    note: z.string().trim().min(3).max(300),
    reference: z.string().trim().max(120).optional(),
  }).strict(),
])

// GET /api/platform/whatsapp/[schoolId]?month=YYYY-MM — one school's wallet dashboard.
export async function GET(req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid school id' }, { status: 400 })
  const m = monthSchema.safeParse(req.nextUrl.searchParams.get('month') ?? undefined)
  if (!m.success) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 })
  try {
    const { rows: [school] } = await pool.query<{ name: string; tier: string | null }>(
      `SELECT s.name, ss.tier FROM schools s LEFT JOIN school_subscriptions ss ON ss.school_id = s.id WHERE s.id = $1`, [p.data.schoolId])
    if (!school) return NextResponse.json({ error: 'School not found' }, { status: 404 })
    await ensureMonthlyGrant(p.data.schoolId)
    return NextResponse.json({ schoolName: school.name, tier: school.tier, ...await getSchoolDashboard(p.data.schoolId, m.data) })
  } catch (err) {
    console.error('[API] platform/whatsapp/[schoolId]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/platform/whatsapp/[schoolId] — add credit for a recharge, or correct the balance.
export async function POST(req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  const session = await requirePlatformAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const p = paramsSchema.safeParse(await params)
  if (!p.success) return NextResponse.json({ error: 'Invalid school id' }, { status: 400 })
  const body = creditSchema.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  try {
    const { rowCount } = await pool.query(`SELECT 1 FROM schools WHERE id = $1`, [p.data.schoolId])
    if (!rowCount) return NextResponse.json({ error: 'School not found' }, { status: 404 })
    const b = body.data
    const by = session.displayName ?? `platform admin #${session.userId}`
    if (b.type === 'closure_refund') {
      const { rows: active } = await pool.query<{ id: number }>(`SELECT id FROM whatsapp_campaigns WHERE school_id = $1 AND status IN ('sending', 'paused')`, [p.data.schoolId])
      for (const c of active) await cancelCampaign(p.data.schoolId, c.id)
      const out = await closeWalletAndRefund(p.data.schoolId, { reference: b.reference, note: b.note, by })
      return NextResponse.json({ ok: true, ...out })
    }
    // A recharge reference (payment id / UTR) can only be applied once.
    const res = await addCredit({
      schoolId: p.data.schoolId, amount: b.amount, type: b.type, reference: b.reference, note: b.note,
      idempotencyKey: b.type === 'topup' ? `topup:${p.data.schoolId}:${b.reference}` : undefined,
      createdBy: by,
    })
    if (!res.applied) return NextResponse.json({ error: 'This payment reference was already applied' }, { status: 409 })
    if (b.amount > 0) await resumePausedCampaigns(p.data.schoolId)
    return NextResponse.json({ ok: true, balance: res.balance })
  } catch (err) {
    console.error('[API] platform/whatsapp/[schoolId] POST', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
