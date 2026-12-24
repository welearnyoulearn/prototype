import type { NextRequest } from 'next/server'
import pool from '@/lib/db'
import { getPlatformSession, getSession, getTeacherSession } from '@/lib/auth'
import { schoolAuditFieldsFor, type SchoolAuditAction } from './auditPath'
import { schoolRoleLabel } from './roles'

export type SchoolAuditEntry = {
  schoolId: number
  actorType: 'school_staff' | 'teacher' | 'wlyl_staff'
  actorId: number | null
  actorName: string | null
  action: SchoolAuditAction
  entityType: string
  entityId: number | null
  details?: Record<string, unknown>
}

/** One line in the school's Activity log. A failed write is logged and never undoes the work it describes. */
export async function auditSchool(e: SchoolAuditEntry): Promise<void> {
  await pool.query(
    `INSERT INTO school_audit_log (school_id, actor_type, actor_id, actor_name, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [e.schoolId, e.actorType, e.actorId, e.actorName?.slice(0, 200) ?? null, e.action, e.entityType.slice(0, 30), e.entityId,
      JSON.stringify(e.details ?? {})],
  ).catch(err => console.error('[school-audit]', e.action, err))
}

type Actor = Pick<SchoolAuditEntry, 'schoolId' | 'actorType' | 'actorId' | 'actorName'>

const pageOf = (req: NextRequest): string => {
  try { return new URL(req.headers.get('referer') ?? '').pathname } catch { return '' }
}

// Who made this change? The page it came from decides when a browser holds several logins (teacher pages act as the
// teacher, everything else as school staff first), then WLYL staff who opened the school's records.
async function whoActed(req: NextRequest, bodySchoolId: number | null): Promise<Actor | null> {
  const staff = async (): Promise<Actor | null> => {
    const s = await getSession({ passive: true }).catch(() => null)
    return s?.schoolId ? { schoolId: Number(s.schoolId), actorType: 'school_staff', actorId: s.userId,
      actorName: `${s.displayName ?? 'Staff'} (${schoolRoleLabel(s.role)})` } : null
  }
  const teacher = async (): Promise<Actor | null> => {
    const t = await getTeacherSession().catch(() => null)
    return t ? { schoolId: Number(t.schoolId), actorType: 'teacher', actorId: t.teacherId, actorName: `${t.name} (Teacher)` } : null
  }
  const order = pageOf(req).startsWith('/teacher') ? [teacher, staff] : [staff, teacher]
  for (const find of order) { const a = await find(); if (a) return a }

  const p = await getPlatformSession('schools.data').catch(() => null)
  const schoolId = Number(req.nextUrl.searchParams.get('school_id') ?? bodySchoolId ?? 0)
  return p?.role === 'platform_admin' && schoolId
    ? { schoolId, actorType: 'wlyl_staff', actorId: p.userId, actorName: `${p.displayName ?? 'WLYL staff'} (WLYL)` }
    : null
}

// Extra facts worth keeping for some actions, read after the change.
async function detailsFor(action: SchoolAuditAction, entityId: number | null, schoolId: number): Promise<Record<string, unknown>> {
  if (action === 'marks.save' && entityId) {
    const { rows: [exam] } = await pool.query<{ exam_name: string | null; status: string | null }>(
      'SELECT exam_name, status FROM exam_records WHERE id = $1 AND school_id = $2', [entityId, schoolId]).catch(() => ({ rows: [] }))
    if (exam) return { exam: exam.exam_name, after_release: exam.status === 'released' }
  }
  return {}
}

// Wrap a school write handler so each successful change leaves one line in the school's Activity log (#624).
//   async function handlePUT(req: NextRequest, ctx: Ctx) { … }
//   export const PUT = auditedSchool(handlePUT)
// Only routes listed in lib/school/auditPath.ts are recorded. The audit never changes the response.
export function auditedSchool<H extends (req: NextRequest, ...rest: never[]) => Promise<Response>>(handler: H): H {
  const wrapped = async (req: NextRequest, ...rest: never[]): Promise<Response> => {
    const fields = schoolAuditFieldsFor(req.method, req.nextUrl.pathname)
    let bodySchoolId: number | null = null
    if (fields && req.headers.get('content-type')?.includes('application/json')) {
      const body = await req.clone().json().catch(() => null) as { school_id?: unknown } | null
      bodySchoolId = body && Number(body.school_id) > 0 ? Number(body.school_id) : null
    }
    const res = await handler(req, ...rest)
    if (fields && res.status < 400) {
      try {
        const actor = await whoActed(req, bodySchoolId)
        if (actor) {
          const details = { ...await detailsFor(fields.action, fields.entityId, actor.schoolId), status: res.status }
          await auditSchool({ ...actor, ...fields, details })
        }
      } catch (err) { console.error('[school-audit]', fields.action, err) }
    }
    return res
  }
  return wrapped as H
}
