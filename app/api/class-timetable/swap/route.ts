import { NextRequest, NextResponse } from 'next/server'
import { guardTimetable, readTimetableBody } from '@/lib/timetableAuth'
import { swapSchema } from '@/lib/validation/timetable'
import pool, { ensureDB } from '@/lib/db'
import { clearTimetableCache } from '@/lib/responseCache'

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/class-timetable/swap
//
// Swaps two academic period slots within a class timetable.
// Refused (409, with the reason) when a teacher would be in two classes at once, or in a period they cannot teach.
//
// Body: {
//   school_id:   number,
//   class_id:    number,
//   template_id: number | null,   // null = school default
//   slot_a: { day: string, period_number: number },
//   slot_b: { day: string, period_number: number },
// }
// ─────────────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const guard = await guardTimetable(req)
  if (guard instanceof NextResponse) return guard

  const body = await readTimetableBody(req, swapSchema)
  if (body instanceof NextResponse) return body
  const { school_id, class_id, slot_a, slot_b, template_id = null } = body

  if (slot_a.day === slot_b.day && slot_a.period_number === slot_b.period_number) {
    return NextResponse.json({ error: 'Cannot swap a slot with itself' }, { status: 400 })
  }

  // Template param for typed query ($6)
  const tmplVal = template_id ?? null

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    // Fetch both slots scoped to the correct template
    const { rows: slots } = await client.query(
      `SELECT id, day_of_week, period_number, subject_name, teacher_id, room, time_from, time_to, is_break
       FROM class_timetable
       WHERE class_id=$1
         AND template_id IS NOT DISTINCT FROM $6
         AND (
           (day_of_week=$2 AND period_number=$3) OR
           (day_of_week=$4 AND period_number=$5)
         )`,
      [class_id, slot_a.day, slot_a.period_number, slot_b.day, slot_b.period_number, tmplVal]
    )

    const rowA = slots.find(s => s.day_of_week === slot_a.day && Math.round(Number(s.period_number)) === slot_a.period_number)
    const rowB = slots.find(s => s.day_of_week === slot_b.day && Math.round(Number(s.period_number)) === slot_b.period_number)

    if (!rowA || !rowB) {
      await client.query('ROLLBACK')
      return NextResponse.json({ error: 'An empty period cannot be swapped. Choose two lessons.' }, { status: 404 })
    }
    if (rowA.is_break || rowB.is_break) {
      await client.query('ROLLBACK')
      return NextResponse.json({ error: 'Cannot swap break slots' }, { status: 400 })
    }

    // ── Can each teacher take the other period? ───────────────────────────
    const conflicts: string[] = []
    const check = async (teacherId: number | null, to: { day: string; period_number: number }) => {
      if (!teacherId) return
      const { rows: [found] } = await client.query<{ name: string; busy: boolean; blocked: boolean }>(
        `SELECT t.name,
                EXISTS (SELECT 1 FROM class_timetable ct
                         WHERE ct.school_id = $1 AND ct.teacher_id = t.id AND ct.day_of_week = $3 AND ct.period_number = $4
                           AND ct.class_id != $5 AND ct.template_id IS NOT DISTINCT FROM $6) AS busy,
                EXISTS (SELECT 1 FROM teacher_unavailability u
                         WHERE u.school_id = $1 AND u.teacher_id = t.id AND u.day_of_week = $3 AND u.period_number = $4) AS blocked
           FROM teachers t WHERE t.id = $2`,
        [school_id, teacherId, to.day, to.period_number, class_id, tmplVal]
      )
      if (found?.busy) conflicts.push(`${found.name} is already teaching another class on ${to.day} P${to.period_number}`)
      else if (found?.blocked) conflicts.push(`${found.name} can't teach on ${to.day} P${to.period_number} (marked as unavailable)`)
    }
    // Two lessons of the same teacher: they teach in both periods before and after.
    if (rowA.teacher_id !== rowB.teacher_id) {
      await check(rowA.teacher_id, slot_b)
      await check(rowB.teacher_id, slot_a)
    }

    if (conflicts.length > 0) {
      await client.query('ROLLBACK')
      return NextResponse.json({ error: `Cannot swap: ${conflicts.join('. ')}`, conflicts }, { status: 409 })
    }

    // ── Perform swap — swap subject_name, teacher_id, room only ───────────
    await client.query(
      `UPDATE class_timetable
       SET subject_name=$1, teacher_id=$2, room=$3
       WHERE class_id=$4 AND day_of_week=$5 AND period_number=$6
         AND template_id IS NOT DISTINCT FROM $7`,
      [rowB.subject_name, rowB.teacher_id, rowB.room, class_id, slot_a.day, slot_a.period_number, tmplVal]
    )
    await client.query(
      `UPDATE class_timetable
       SET subject_name=$1, teacher_id=$2, room=$3
       WHERE class_id=$4 AND day_of_week=$5 AND period_number=$6
         AND template_id IS NOT DISTINCT FROM $7`,
      [rowA.subject_name, rowA.teacher_id, rowA.room, class_id, slot_b.day, slot_b.period_number, tmplVal]
    )

    await client.query(
      `UPDATE class_timetable SET is_manual=TRUE, source='manual'
       WHERE class_id=$1 AND template_id IS NOT DISTINCT FROM $6
         AND ((day_of_week=$2 AND period_number=$3) OR (day_of_week=$4 AND period_number=$5))`,
      [class_id, slot_a.day, slot_a.period_number, slot_b.day, slot_b.period_number, tmplVal]
    )

    await client.query('COMMIT')
    clearTimetableCache(school_id)

    return NextResponse.json({ success: true, message: 'Slots swapped successfully' })

  } catch (err) {
    await client.query('ROLLBACK')
    console.error('POST /api/class-timetable/swap error:', err)
    return NextResponse.json({ error: 'Swap failed' }, { status: 500 })
  } finally {
    client.release()
  }
}
