import { NextRequest, NextResponse } from 'next/server'
import type { z } from 'zod'
import pool from './db'
import { canAccessSyllabusClass, getTeacherSession, requireSchoolPermission, type SyllabusSession } from './auth'
import { isSchoolRole } from './school/roles'

// One guard for every timetable-management route (generate, conflicts, swap, publish, versions,
// templates, availability, schedule settings…). Before this, these routes had no sign-in check and trusted
// whatever school_id / class_id / teacher_id the request carried — anyone could regenerate another school's
// timetable or email its teachers.
//
//   • Sign-in: school staff whose role has `academics` (school admin, principal, vice principal, academic
//     coordinator). Publishing needs `portal`, which the coordinator does not have. A teacher is admitted only where
//     `allowTeacher` is set (their own availability) and only for their own teacher id.
//   • The school comes from the login. A `school_id` in the request that differs is refused (403).
//   • Every id in the request (class, teacher, slot, template, version) must belong to that school —
//     otherwise it is answered as "not found" so ids of other schools cannot be probed.

export type TimetableActor = { schoolId: number; role: 'admin' | 'teacher'; teacherId?: number }

type IdKind = 'class' | 'template' | 'version'
type Options = {
  allowTeacher?: boolean          // teachers may call it, but only about themselves (teacher_id must be their own)
  idKind?: IdKind                 // what a bare `id` (query string or route param) refers to
  routeId?: string                // the `[id]` route parameter, if the route has one
  publish?: boolean               // sends the timetable to teachers, students and parents
}

const OWNER_TABLE = { class: 'classes', teacher: 'teachers', template: 'schedule_templates', version: 'timetable_versions', slot: 'class_timetable' } as const

/** Does this class, teacher, template, version or lesson belong to the school? */
export async function owned(kind: keyof typeof OWNER_TABLE, id: unknown, schoolId: number): Promise<boolean> {
  const n = Number(id)
  if (!Number.isInteger(n) || n <= 0) return false
  const { rowCount } = await pool.query(`SELECT 1 FROM ${OWNER_TABLE[kind]} WHERE id = $1 AND school_id = $2`, [n, schoolId])
  return (rowCount ?? 0) > 0
}

const isSet = (v: unknown) => v !== undefined && v !== null && v !== '' && v !== 'default'

export async function guardTimetable(req: NextRequest, opts: Options = {}): Promise<TimetableActor | NextResponse> {
  try {
    const deny = (error: string, status: number) => NextResponse.json({ error }, { status })

    let actor: TimetableActor | null = null
    const admin = await requireSchoolPermission(opts.publish ? 'portal' : 'academics')
    if (admin?.schoolId) actor = { schoolId: admin.schoolId, role: 'admin' }
    else if (opts.allowTeacher) {
      const t = await getTeacherSession()
      if (t) actor = { schoolId: t.schoolId, role: 'teacher', teacherId: t.teacherId }
    }
    if (!actor) return deny('Unauthorized', 401)

    // Everything the request names: query string plus JSON body.
    const input: Record<string, unknown> = Object.fromEntries(req.nextUrl.searchParams)
    if (!['GET', 'HEAD'].includes(req.method)) {
      const body = await req.clone().json().catch(() => null)
      if (body && typeof body === 'object') Object.assign(input, body)
    }

    if (isSet(input.school_id) && Number(input.school_id) !== actor.schoolId) return deny('Forbidden', 403)

    if (actor.role === 'teacher') {
      if (!isSet(input.teacher_id) || Number(input.teacher_id) !== actor.teacherId) return deny('Forbidden', 403)
    }

    const checks: [keyof typeof OWNER_TABLE, unknown][] = [
      ['class', input.class_id], ['class', input.master_source_id],
      ['teacher', input.teacher_id], ['teacher', input.new_teacher_id],
      ['template', input.template_id],
      ['slot', input.slot_id],
    ]
    if (opts.idKind && isSet(input.id)) checks.push([opts.idKind, input.id])
    if (opts.idKind && opts.routeId !== undefined) checks.push([opts.idKind, opts.routeId])

    for (const [kind, value] of checks) {
      if (isSet(value) && !(await owned(kind, value, actor.schoolId))) return deny('Not found', 404)
    }
    return actor
  } catch (err) {
    console.error('[timetable guard]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** The JSON body checked against `schema`, or the 400 to answer with. */
export async function readTimetableBody<T extends z.ZodType>(req: NextRequest, schema: T): Promise<z.output<T> | NextResponse> {
  const parsed = schema.safeParse(await req.json().catch(() => undefined))
  if (parsed.success) return parsed.data
  const [issue] = parsed.error.issues
  const field = issue?.path.join('.')
  return NextResponse.json({ error: field ? `${field}: ${issue.message}` : 'Send the details as JSON' }, { status: 400 })
}

/**
 * May this person open this class's timetable? Staff: any class in their school. Teachers: the classes they teach
 * and the class they are class teacher of. Students: their own class. Parents: their children's classes.
 */
export async function canViewClassTimetable(session: SyllabusSession, classId: string | number): Promise<boolean> {
  if (!/^\d{1,9}$/.test(String(classId))) return false
  if (isSchoolRole(session.role)) return owned('class', classId, session.schoolId)
  if (await canAccessSyllabusClass(session, classId)) return true
  if (session.role !== 'teacher' || !session.actorId) return false
  // A lesson given to them by hand counts too, even when the class's subject list names someone else.
  const { rowCount } = await pool.query(
    `SELECT 1 FROM class_timetable ct JOIN classes c ON c.id = ct.class_id AND c.deleted_at IS NULL
      WHERE ct.class_id = $1 AND ct.school_id = $2 AND ct.teacher_id = $3 LIMIT 1`, [classId, session.schoolId, session.actorId])
  return (rowCount ?? 0) > 0
}
export const isStudentOrParent = (role: string) => role === 'student' || role === 'parent'
/** Is this a teacher asking about themselves? Teachers do not open a colleague's week. */
export const isOwnTeacherId = (session: SyllabusSession, teacherId: unknown) =>
  session.role === 'teacher' && !!session.actorId && Number(teacherId) === Number(session.actorId)
