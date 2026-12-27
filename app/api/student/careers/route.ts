import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import pool from '@/lib/db'
import { getStudentSession, schoolHasFeature } from '@/lib/auth'
import { CAREERS, type CareerKey } from '@/lib/careers/content'
import { FEATURE, saveInterests, setSaved, view } from '@/lib/careers/service'

// Career guidance for the signed-in student (#661). Shown only when the school has the feature on and the student
// is in Class 8, 9 or 10; anyone else gets { enabled: false } and the portal shows nothing.

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const CAREER_KEYS = CAREERS.map(c => c.key) as [CareerKey, ...CareerKey[]]
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('interests'), answers: z.record(z.string().max(10), z.union([z.literal(0), z.literal(1), z.literal(2)])) }).strict(),
  z.object({ action: z.literal('save'), career: z.enum(CAREER_KEYS), saved: z.boolean() }).strict(),
])

async function child() {
  const session = await getStudentSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return { studentId: session.studentId, schoolId: session.schoolId }
}

async function current(c: { studentId: number; schoolId: number }) {
  if (!await schoolHasFeature(c.schoolId, FEATURE)) return null
  const v = await view(pool, c)
  return v && v.inCareerClass ? v : null
}

// GET /api/student/careers — the student's interests, saved careers and (Class 9 and 10) stream options.
export async function GET() {
  try {
    const c = await child()
    if (c instanceof NextResponse) return c
    const v = await current(c)
    return NextResponse.json(v ? { enabled: true, ...v } : { enabled: false }, NO_STORE)
  } catch (err) {
    console.error('[student/careers GET]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/student/careers { action: 'interests', answers } | { action: 'save', career, saved } — returns the new view.
export async function POST(req: NextRequest) {
  try {
    const c = await child()
    if (c instanceof NextResponse) return c
    const parsed = body.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    if (!await current(c)) return NextResponse.json({ error: 'Not available' }, { status: 403 })
    if (parsed.data.action === 'interests') await saveInterests(pool, c, parsed.data.answers)
    else await setSaved(pool, c, parsed.data.career, parsed.data.saved)
    return NextResponse.json({ enabled: true, ...(await view(pool, c))! }, NO_STORE)
  } catch (err) {
    console.error('[student/careers POST]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
