// Shared plumbing for the Student Community routes (#584): session, feature switch, mute, body parsing, and turning
// a CommunityError into its status. Route files under app/api/{student,parent,platform}/community stay thin.
import { NextResponse, after } from 'next/server'
import type { z } from 'zod'
import pool, { ensureDB } from '@/lib/db'
import { getParentSession, getStudentSession, requirePlatformAdmin, schoolHasFeature } from '@/lib/auth'
import { dispatchPendingPushes } from '@/lib/push'
import { parseId } from './rules'
import { CommunityError, FEATURE, assertNotMuted, communitySchoolIds, viewerFor, type Viewer, type Written } from './service'

const NO_STORE = { 'Cache-Control': 'private, no-store' }
const disabled = () => NextResponse.json({ error: 'Feature not enabled', code: 'FEATURE_DISABLED', feature: FEATURE }, { status: 403 })
const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

async function guarded(where: string, work: () => Promise<Response>): Promise<Response> {
  try {
    await ensureDB()
    return await work()
  } catch (err) {
    if (err instanceof CommunityError) return NextResponse.json({ error: err.message, code: err.code, ...err.extra }, { status: err.status })
    console.error(`[community] ${where}`, err)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}

/** A student route. `write` sends any notifications the work queued and refuses muted students, unless `allowMuted`
 * (reporting and blocking stay open to everyone). */
export function studentRoute(where: string, work: (me: Viewer) => Promise<Response>, { write = false, allowMuted = false } = {}) {
  return guarded(where, async () => {
    const s = await getStudentSession()
    if (!s) return unauthorized()
    if (!await schoolHasFeature(s.schoolId, FEATURE)) return disabled()
    if (write) {
      if (!allowMuted) await assertNotMuted(pool, s.studentId)
      after(() => dispatchPendingPushes())
    }
    const res = await work(await viewerFor(pool, s.studentId, s.schoolId))
    if (!write) for (const [k, v] of Object.entries(NO_STORE)) res.headers.set(k, v)
    return res
  })
}

/** A parent route; their children's schools must have the feature on too (checked in the queries). */
export function parentRoute(where: string, work: (parentId: number, schools: number[]) => Promise<Response>) {
  return guarded(where, async () => {
    const p = await getParentSession()
    if (!p) return unauthorized()
    if (!await schoolHasFeature(p.schoolId, FEATURE)) return disabled()
    after(() => dispatchPendingPushes())
    return work(p.parentId, await communitySchoolIds(pool))
  })
}

export function platformRoute(where: string, work: (actor: string) => Promise<Response>) {
  return guarded(where, async () => {
    const admin = await requirePlatformAdmin()
    if (!admin) return unauthorized()
    after(() => dispatchPendingPushes())
    return work(`platform:${admin.userId}`)
  })
}

/** The JSON body checked against `schema`, or a 400. */
export async function bodyOf<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) throw new CommunityError(400, 'INVALID', parsed.error.issues[0]?.message ?? 'Invalid request')
  return parsed.data
}

export function idOf(raw: string | null): number {
  const n = parseId(raw)
  if (!n) throw new CommunityError(400, 'INVALID', 'Invalid id')
  return n
}

/** 201 { [key]: item }, or 200 { care: true, message } when the text was held back for a moderator. */
export function writtenResponse<T>(key: string, result: Written<T>) {
  return result.care
    ? NextResponse.json({ care: true, message: result.message })
    : NextResponse.json({ [key]: result.item }, { status: 201 })
}
