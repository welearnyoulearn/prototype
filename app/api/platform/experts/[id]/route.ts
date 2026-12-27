import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { requirePlatformAdmin } from '@/lib/auth'
import { auditStaff } from '@/lib/staff/audit'
import { updateExpert } from '@/lib/experts/admin'
import { fail, idParam, zodError } from '@/lib/experts/http'
import { EXPERT_STATUSES, MAX_EXPERIENCE_YEARS, MAX_SESSION_FEE_RUPEES, MIN_FEE_RUPEES, toPaise } from '@/lib/experts/rules'

type Ctx = { params: Promise<{ id: string }> }

// PATCH /api/platform/experts/[id] — Experts (#666): record the checks (photo ID, degree, experience, RCI register, police
// verification, #671), the fee, the Cashfree vendor id and commission, the school a tutor teaches at, and approve or
// suspend. Only that a check was done is kept: there is no field for an ID number or a document.
// Who can call: WLYL staff with the experts permission.
const body = z.object({
  qualification: z.string().trim().max(300).nullable().optional(),
  subjects: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  rciNumber: z.string().trim().max(40).nullable().optional(),
  rciVerified: z.boolean().optional(),
  policeVerified: z.boolean().optional(),
  sessionFeeRupees: z.number().int().min(MIN_FEE_RUPEES).max(MAX_SESSION_FEE_RUPEES).nullable().optional(),
  vendorId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,50}$/, 'Use the vendor id from Cashfree').nullable().optional(),
  commissionPct: z.number().min(0).max(50).optional(),
  teachesAtSchoolId: z.number().int().positive().nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
  status: z.enum(EXPERT_STATUSES).optional(),
  experienceYears: z.number().int().min(0).max(MAX_EXPERIENCE_YEARS).nullable().optional(),
  idChecked: z.boolean().optional(),
  qualificationChecked: z.boolean().optional(),
  experienceChecked: z.boolean().optional(),
}).strict()

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await requirePlatformAdmin('experts')
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = idParam.safeParse((await params).id)
  if (!id.success) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  const { sessionFeeRupees, ...rest } = parsed.data
  try {
    await updateExpert(pool, id.data, session.userId, {
      ...rest, ...(sessionFeeRupees !== undefined ? { sessionFeePaise: sessionFeeRupees === null ? null : toPaise(sessionFeeRupees) } : {}),
    })
    await auditStaff(session, 'update_expert', 'expert', id.data, `Expert ${id.data}`, { fields: Object.keys(parsed.data), status: parsed.data.status ?? null })
    return NextResponse.json({ ok: true })
  } catch (err) { return fail('platform/experts PATCH', err) }
}
