// The first screen of Teacher Chat (#575): one row per person and subject, each holding its separate doubt
// sessions. A student sees their class's teachers, a teacher their students, a parent the child's teachers.
// Also the mute switch: a muted row sends no phone alert; the bell, unread counts and school alerts are unchanged.

import type { Pool } from 'pg'
import { ChatError } from './errors'
import { chatHours } from './extras'
import { ONLINE_SECONDS, withinHours } from './hours'
import { listThreads, studentSetup, ROUTED_TEACHER, type ChatViewer, type StudentSetup, type ThreadSummary } from './service'

type Db = Pick<Pool, 'query'>
type Person = Extract<ChatViewer, { role: 'student' | 'teacher' | 'parent' }>

export type Contact = {
  key: string
  studentId: number
  subject: string
  /** The other person: the teacher for a student or parent, the student for a teacher. */
  name: string | null
  className: string | null
  online: boolean
  muted: boolean
  unread: number
  /** Oldest message of the student's still without a reply, across this row's sessions. */
  waitingSince: string | null
  lastMessageAt: string | null
  sessions: number
  /** A student may start a new session in this row today. */
  canStart: boolean
}

export const contactKey = (studentId: number, subject: string) => `${studentId}-${subject.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}`

export type ChatList = { threads: ThreadSummary[]; contacts: Contact[]; setup?: StudentSetup }

export async function chatList(db: Db, viewer: Person, now: Date = new Date()): Promise<ChatList> {
  const threads = await listThreads(db, viewer, now)
  const setup = viewer.role === 'student' ? await studentSetup(db, viewer.studentId, viewer.schoolId) : undefined
  const rows = new Map<string, Contact>()
  const row = (studentId: number, subject: string, name: string | null, className: string | null) => {
    const key = contactKey(studentId, subject)
    let c = rows.get(key)
    if (!c) {
      c = { key, studentId, subject, name, className, online: false, muted: false, unread: 0, waitingSince: null, lastMessageAt: null, sessions: 0, canStart: false }
      rows.set(key, c)
    }
    return c
  }
  if (viewer.role === 'student' && setup) {
    for (const s of setup.subjects) row(viewer.studentId, s.name, s.teacher, null).canStart = setup.available
  }
  for (const t of threads) {
    const c = viewer.role === 'teacher' ? row(t.studentId, t.subject, t.student, t.className) : row(t.studentId, t.subject, t.teacher, null)
    c.sessions++
    c.unread += t.unread
    if (t.status === 'open' && t.waitingSince && (!c.waitingSince || t.waitingSince < c.waitingSince)) c.waitingSince = t.waitingSince
    if (!c.lastMessageAt || t.lastMessageAt > c.lastMessageAt) c.lastMessageAt = t.lastMessageAt
  }
  const contacts = [...rows.values()]
  if (viewer.role !== 'parent' && contacts.length) {
    await addOnline(db, viewer, contacts, now)
    const { rows: muted } = await db.query<{ student_id: number; subject: string }>(
      `SELECT student_id, subject FROM chat_mutes WHERE actor_type = $1 AND actor_id = $2`,
      [viewer.role, viewer.role === 'student' ? viewer.studentId : viewer.teacherId])
    for (const m of muted) {
      const c = rows.get(contactKey(m.student_id, m.subject))
      if (c) c.muted = true
    }
  }
  // A teacher sees whoever has waited longest first; others see the latest conversation first, then A to Z.
  contacts.sort(viewer.role === 'teacher'
    ? (a, b) => (a.waitingSince ?? '9').localeCompare(b.waitingSince ?? '9') || (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '')
    : (a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '') || a.subject.localeCompare(b.subject))
  return { threads, contacts, ...(setup ? { setup } : {}) }
}

/** Marks who is on their chat screen now, with one query, under the same rules as inside a chat. */
async function addOnline(db: Db, viewer: Extract<Person, { role: 'student' | 'teacher' }>, contacts: Contact[], now: Date) {
  if (!withinHours(await chatHours(db, viewer.schoolId), now)) return
  if (viewer.role === 'teacher') {
    const { rows } = await db.query<{ actor_id: number }>(
      `SELECT actor_id FROM chat_presence WHERE actor_type = 'student' AND actor_id = ANY($1::int[]) AND last_seen_at > $2::timestamptz - make_interval(secs => $3)`,
      [contacts.map(c => c.studentId), now, ONLINE_SECONDS])
    const on = new Set(rows.map(r => r.actor_id))
    for (const c of contacts) c.online = on.has(c.studentId)
    return
  }
  const { rows } = await db.query<{ subject: string }>(`
    SELECT q.subject FROM unnest($1::text[]) AS q(subject)
    JOIN students s ON s.id = $2
    JOIN classes c ON c.school_id = s.school_id AND c.grade = s.grade AND c.section = s.section AND c.deleted_at IS NULL
    JOIN chat_presence p ON p.actor_type = 'teacher' AND p.actor_id = ${ROUTED_TEACHER('c.id', 'q.subject')}
      AND p.last_seen_at > $3::timestamptz - make_interval(secs => $4)
    WHERE NOT EXISTS (SELECT 1 FROM chat_teacher_prefs tp WHERE tp.teacher_id = p.actor_id AND tp.hide_online)
  `, [contacts.map(c => c.subject), viewer.studentId, now, ONLINE_SECONDS])
  const on = new Set(rows.map(r => r.subject))
  for (const c of contacts) c.online = on.has(c.subject)
}

/** Mutes or unmutes one row. Only rows the person can actually see are accepted. */
export async function setMuted(db: Db, viewer: Extract<Person, { role: 'student' | 'teacher' }>, input: { studentId: number | null; subject: string; muted: boolean }, now: Date = new Date()) {
  const { contacts } = await chatList(db, viewer, now)
  const studentId = viewer.role === 'student' ? viewer.studentId : input.studentId
  const found = contacts.find(c => c.studentId === studentId && c.subject.toLowerCase() === input.subject.toLowerCase())
  if (!found) throw new ChatError('Chat not found', 404)
  const args = [viewer.role, viewer.role === 'student' ? viewer.studentId : viewer.teacherId, found.studentId, found.subject.toLowerCase()]
  if (input.muted) await db.query(`INSERT INTO chat_mutes (actor_type, actor_id, student_id, subject) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, args)
  else await db.query(`DELETE FROM chat_mutes WHERE actor_type = $1 AND actor_id = $2 AND student_id = $3 AND subject = $4`, args)
  return { muted: input.muted }
}
