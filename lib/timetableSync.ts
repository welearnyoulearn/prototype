import type { Pool, PoolClient } from 'pg'
import { invalidateCache } from './responseCache'

// Keeps saved lessons in step when a class, subject or teacher changes elsewhere in the portal.
// Pass the caller's transaction client so the timetable changes, or rolls back, together with the rest.
type Db = Pool | PoolClient

function clearTimetableCache(classId: number | string, schoolId?: number) {
  invalidateCache(`timetable:class:${classId}`)
  if (schoolId) invalidateCache(`timetable:school:${schoolId}`)
}

/** Gives a subject's lessons to its new teacher, skipping any lesson where they already teach another class. */
export async function assignTeacherToLessons(db: Db, a: { classId: number | string; subjectName: string; teacherId: number | string; schoolId?: number }) {
  await db.query(
    `UPDATE class_timetable ct SET teacher_id = $1
     WHERE ct.class_id = $2 AND ct.subject_name = $3 AND ct.is_break = FALSE
       AND ct.teacher_id IS DISTINCT FROM $1
       AND NOT EXISTS (
         SELECT 1 FROM class_timetable o
         WHERE o.school_id = ct.school_id AND o.class_id != ct.class_id
           AND o.day_of_week = ct.day_of_week AND o.period_number = ct.period_number
           AND o.teacher_id = $1 AND o.is_break = FALSE
       )`,
    [a.teacherId, a.classId, a.subjectName],
  )
  clearTimetableCache(a.classId, a.schoolId)
}

export async function renameLessonSubject(db: Db, a: { classId: number | string; from: string; to: string; schoolId: number }) {
  await db.query('UPDATE class_timetable SET subject_name = $1 WHERE class_id = $2 AND subject_name = $3', [a.to, a.classId, a.from])
  clearTimetableCache(a.classId, a.schoolId)
}

/** The subject is no longer taught in this class: its lessons become free periods. */
export async function clearSubjectLessons(db: Db, a: { classId: number | string; subjectName: string; schoolId: number }) {
  await db.query(
    `UPDATE class_timetable SET subject_name = NULL, teacher_id = NULL, is_manual = FALSE
     WHERE class_id = $1 AND subject_name = $2 AND is_break = FALSE`,
    [a.classId, a.subjectName],
  )
  clearTimetableCache(a.classId, a.schoolId)
}

/** The class was removed. Its rows stay, so a restored class still has its timetable, but no teacher is held by it. */
export async function releaseClassLessons(db: Db, classId: number | string, schoolId: number) {
  await db.query('UPDATE class_timetable SET teacher_id = NULL, is_manual = FALSE WHERE class_id = $1', [classId])
  await db.query('UPDATE substitute_assignments SET original_teacher_id = NULL, substitute_teacher_id = NULL WHERE class_id = $1', [classId])
  clearTimetableCache(classId, schoolId)
}

/** The teacher was switched off or removed: their lessons stay, without a teacher. */
export async function releaseTeacherLessons(db: Db, teacherId: number | string, schoolId: number) {
  const { rows } = await db.query<{ class_id: number }>(
    'UPDATE class_timetable SET teacher_id = NULL, is_manual = FALSE WHERE teacher_id = $1 RETURNING class_id', [teacherId],
  )
  for (const classId of new Set(rows.map(row => row.class_id))) invalidateCache(`timetable:class:${classId}`)
  invalidateCache(`timetable:school:${schoolId}`)
}

/** Removing a teacher for good also unlinks them from cover records. */
export async function unlinkTeacherFromCover(db: Db, teacherId: number | string) {
  await db.query('UPDATE substitute_assignments SET original_teacher_id = NULL WHERE original_teacher_id = $1', [teacherId])
  await db.query('UPDATE substitute_assignments SET substitute_teacher_id = NULL WHERE substitute_teacher_id = $1', [teacherId])
}
