// Student Community (#584): friends with parent approval, and chat between approved friends.
// request → pending → addressee accepts → awaiting_parents → each child's linked parent approves → approved.
// Any decline → declined. Block → blocked: hidden from each other's feed, suggestions and chat.
import { BAND_SQL, bandFromGrade, chatOpen, friendAction, parentVote, type FriendAction, type FriendStatus } from './rules'
import {
  AUTHOR_COLS, CommunityError, notify, parentsOf, screen, toAuthor, spendDailyLimit,
  type AuthorDTO, type Db, type Viewer, type Written,
} from './service'

const FRIENDS_URL = '/student/community/friends'
const chatUrl = (id: number) => `/student/community/chat/${id}`
const PARENT_URL = '/parent'
const notFound = () => new CommunityError(404, 'NOT_FOUND', 'Not found')
const samePair = (a: string, b: string) => `LEAST(f.requester_id, f.addressee_id) = LEAST(${a}, ${b}) AND GREATEST(f.requester_id, f.addressee_id) = GREATEST(${a}, ${b})`

type FriendRow = { id: number; status: FriendStatus; requester_id: number; addressee_id: number; requester_parent_ok: boolean; addressee_parent_ok: boolean }
type AuthorRow = Parameters<typeof toAuthor>[0]

export async function listFriends(db: Db, me: Viewer) {
  const { rows } = await db.query<AuthorRow & { id: number; status: FriendStatus; requester_id: number }>(`
    SELECT f.id, f.status, f.requester_id, ${AUTHOR_COLS('o', 'sc')}
    FROM community_friendships f
    JOIN students o ON o.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
    JOIN schools sc ON sc.id = o.school_id
    WHERE $1 IN (f.requester_id, f.addressee_id) AND f.status IN ('pending', 'awaiting_parents', 'approved')
    ORDER BY f.updated_at DESC`, [me.studentId])
  const entry = (r: (typeof rows)[number]) => ({ friendshipId: r.id, student: toAuthor(r) })
  const { rows: [p] } = await db.query<{ has: boolean }>(`SELECT EXISTS (SELECT 1 FROM student_parents WHERE student_id = $1) AS has`, [me.studentId])
  return {
    friends: rows.filter(r => r.status === 'approved').map(entry),
    incoming: rows.filter(r => r.status === 'pending' && r.requester_id !== me.studentId).map(entry),
    // Sent requests, and accepted ones still waiting for a parent on either side.
    outgoing: rows.filter(r => r.status === 'awaiting_parents' || (r.status === 'pending' && r.requester_id === me.studentId))
      .map(r => ({ ...entry(r), status: r.status })),
    suggestions: await suggestions(db, me),
    hasParent: p.has,
  }
}

/** Up to 10 students in my band who were active this month in my subjects (any active ones if I have none yet). */
async function suggestions(db: Db, me: Viewer): Promise<{ student: AuthorDTO; reason: string }[]> {
  const { rows } = await db.query<AuthorRow & { shared: string | null }>(`
    WITH mine AS (
      SELECT lower(p.subject) AS subject FROM community_posts p WHERE p.author_student_id = $1 AND p.created_at > now() - interval '30 days'
      UNION
      SELECT lower(p.subject) FROM community_comments c JOIN community_posts p ON p.id = c.post_id
        WHERE c.author_student_id = $1 AND c.created_at > now() - interval '30 days'
    ), activity AS (
      SELECT p.author_student_id AS student_id, p.subject, p.created_at FROM community_posts p
        WHERE p.band = $3 AND p.status = 'visible' AND (p.audience = 'all' OR p.school_id = $2::int) AND p.created_at > now() - interval '30 days'
      UNION ALL
      SELECT c.author_student_id, p.subject, c.created_at FROM community_comments c JOIN community_posts p ON p.id = c.post_id
        WHERE p.band = $3 AND c.status = 'visible' AND (p.audience = 'all' OR p.school_id = $2::int) AND c.created_at > now() - interval '30 days'
    ), ranked AS (
      SELECT student_id, MAX(created_at) AS last_at,
        (array_agg(subject ORDER BY created_at DESC) FILTER (WHERE lower(subject) IN (SELECT subject FROM mine)))[1] AS shared
      FROM activity GROUP BY student_id
    )
    SELECT r.shared, ${AUTHOR_COLS('st', 'sc')}
    FROM ranked r JOIN students st ON st.id = r.student_id AND st.status = 'active' JOIN schools sc ON sc.id = st.school_id
    WHERE r.student_id <> $1 AND st.school_id = ANY($4::int[]) AND ${BAND_SQL('st')} = $3
      AND (r.shared IS NOT NULL OR NOT EXISTS (SELECT 1 FROM mine))
      AND NOT EXISTS (SELECT 1 FROM community_friendships f WHERE ${samePair('$1::int', 'r.student_id')})
    ORDER BY (r.shared IS NOT NULL) DESC, r.last_at DESC LIMIT 10`, [me.studentId, me.schoolId, me.band, me.schools])
  return rows.map(r => ({ student: toAuthor(r), reason: r.shared ? `Also asks about ${r.shared}` : 'Active in Community this month' }))
}

export async function sendRequest(db: Db, me: Viewer, targetId: number) {
  if (targetId === me.studentId) throw new CommunityError(400, 'SELF', 'You can’t add yourself.')
  const { rows: [t] } = await db.query<{ grade: string | null; school_id: number }>(
    `SELECT grade, school_id FROM students WHERE id = $1 AND status = 'active'`, [targetId])
  if (!t || !me.schools.includes(t.school_id) || bandFromGrade(t.grade) !== me.band) throw notFound()
  await spendDailyLimit(me.studentId, 'friendRequests')
  const { rows: [existing] } = await db.query<FriendRow>(`SELECT * FROM community_friendships f WHERE ${samePair('$1::int', '$2::int')}`, [me.studentId, targetId])
  let id: number
  if (existing?.status === 'blocked') throw new CommunityError(403, 'BLOCKED', 'You can’t send a request to this student.')
  if (existing && existing.status !== 'declined') throw new CommunityError(409, 'EXISTS', 'You already have a request or friendship with this student.')
  if (existing) {
    // A declined pair can try again; whoever asks now is the requester.
    await db.query(`
      UPDATE community_friendships SET requester_id = $2, addressee_id = $3, status = 'pending', requester_parent_ok = false,
        addressee_parent_ok = false, blocked_by = NULL, updated_at = now() WHERE id = $1 AND status = 'declined'`, [existing.id, me.studentId, targetId])
    id = existing.id
  } else {
    try {
      id = (await db.query<{ id: number }>(
        `INSERT INTO community_friendships (requester_id, addressee_id) VALUES ($1, $2) RETURNING id`, [me.studentId, targetId])).rows[0].id
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new CommunityError(409, 'EXISTS', 'You already have a request or friendship with this student.')
      throw err
    }
  }
  await notify(db, 'recipient_student_id', targetId, t.school_id, 'community_friend_request', '👋 New friend request',
    'Someone in Community wants to be friends. Open Friends to answer.', `friend:${id}`, FRIENDS_URL)
  return { friendshipId: id, status: 'pending' as const }
}

async function friendshipOf(db: Db, me: Viewer, id: number): Promise<FriendRow> {
  const { rows: [f] } = await db.query<FriendRow>(
    `SELECT * FROM community_friendships WHERE id = $1 AND $2 IN (requester_id, addressee_id)`, [id, me.studentId])
  if (!f) throw notFound()
  return f
}

const schoolOf = async (db: Db, studentId: number) =>
  (await db.query<{ school_id: number }>(`SELECT school_id FROM students WHERE id = $1`, [studentId])).rows[0].school_id

export async function actOnFriendship(db: Db, me: Viewer, id: number, action: FriendAction) {
  const f = await friendshipOf(db, me, id)
  const next = friendAction({ status: f.status, requesterId: f.requester_id, addresseeId: f.addressee_id }, me.studentId, action)
  if (!next) throw new CommunityError(409, 'NOT_ALLOWED', 'That can’t be done now.')
  const { rowCount } = await db.query(
    `UPDATE community_friendships SET status = $3, blocked_by = $4, updated_at = now() WHERE id = $1 AND status = $2`,
    [id, f.status, next, next === 'blocked' ? me.studentId : null])
  if (!rowCount) throw new CommunityError(409, 'NOT_ALLOWED', 'That changed meanwhile. Please refresh.')
  if (next === 'awaiting_parents') {
    for (const p of await parentsOf(db, [f.requester_id, f.addressee_id])) {
      await notify(db, 'recipient_parent_id', p.parent_id, p.school_id, 'community_friend_parent', '👋 Friend request needs your approval',
        'Your child wants to add a friend in Student Community. Please review it.', `friend:${id}`, PARENT_URL)
    }
    await notify(db, 'recipient_student_id', f.requester_id, await schoolOf(db, f.requester_id), 'community_friend_accepted', '🎉 Friend request accepted',
      'Now your parents need to approve it.', `friend:${id}`, FRIENDS_URL)
  }
  return { status: next }
}

// ── Parents ──────────────────────────────────────────────────────────────────
/** Friendships waiting for this parent's approval for one of their own children (in a school with Community on). */
export async function parentRequests(db: Db, parentId: number, schools: number[]) {
  const { rows } = await db.query<AuthorRow & { id: number; child_id: number; child_name: string; helpful: number; reports: number }>(`
    SELECT f.id, ch.id AS child_id, ch.name AS child_name, ${AUTHOR_COLS('o', 'sc')},
      (SELECT COUNT(*)::int FROM community_posts p JOIN community_comments c ON c.id = p.best_comment_id
        WHERE c.author_student_id = o.id AND p.author_student_id <> o.id) AS helpful,
      ((SELECT COUNT(*) FROM community_reports r JOIN community_posts x ON r.target_type = 'post' AND x.id = r.target_id WHERE x.author_student_id = o.id)
       + (SELECT COUNT(*) FROM community_reports r JOIN community_comments x ON r.target_type = 'comment' AND x.id = r.target_id WHERE x.author_student_id = o.id)
       + (SELECT COUNT(*) FROM community_reports r JOIN community_messages x ON r.target_type = 'message' AND x.id = r.target_id WHERE x.sender_id = o.id))::int AS reports
    FROM community_friendships f
    JOIN student_parents sp ON sp.parent_id = $1 AND sp.student_id IN (f.requester_id, f.addressee_id)
    JOIN students ch ON ch.id = sp.student_id
    JOIN students o ON o.id = CASE WHEN f.requester_id = ch.id THEN f.addressee_id ELSE f.requester_id END
    JOIN schools sc ON sc.id = o.school_id
    WHERE f.status = 'awaiting_parents' AND ch.school_id = ANY($2::int[])
      AND ((f.requester_id = ch.id AND NOT f.requester_parent_ok) OR (f.addressee_id = ch.id AND NOT f.addressee_parent_ok))
    ORDER BY f.updated_at`, [parentId, schools])
  return {
    requests: rows.map(r => ({
      friendshipId: r.id, child: { id: r.child_id, name: r.child_name },
      other: { ...toAuthor(r), helpfulAnswers: r.helpful, reports: r.reports },
    })),
  }
}

export async function parentDecide(db: Db, parentId: number, schools: number[], id: number, approve: boolean) {
  const { rows: [f] } = await db.query<FriendRow & { is_req: boolean; is_add: boolean }>(`
    SELECT f.*,
      EXISTS (SELECT 1 FROM student_parents sp JOIN students s ON s.id = sp.student_id
        WHERE sp.parent_id = $2 AND sp.student_id = f.requester_id AND s.school_id = ANY($3::int[])) AS is_req,
      EXISTS (SELECT 1 FROM student_parents sp JOIN students s ON s.id = sp.student_id
        WHERE sp.parent_id = $2 AND sp.student_id = f.addressee_id AND s.school_id = ANY($3::int[])) AS is_add
    FROM community_friendships f WHERE f.id = $1`, [id, parentId, schools])
  if (!f || (!f.is_req && !f.is_add)) throw notFound()
  const next = parentVote({ status: f.status, requesterOk: f.requester_parent_ok, addresseeOk: f.addressee_parent_ok },
    { requester: f.is_req, addressee: f.is_add }, approve)
  if (!next) throw new CommunityError(409, 'NOT_WAITING', 'This request is no longer waiting for you.')
  const { rowCount } = await db.query(`
    UPDATE community_friendships SET status = $2, requester_parent_ok = $3, addressee_parent_ok = $4, updated_at = now()
    WHERE id = $1 AND status = 'awaiting_parents'`, [id, next.status, next.requesterOk, next.addresseeOk])
  if (!rowCount) throw new CommunityError(409, 'NOT_WAITING', 'This request is no longer waiting for you.')
  if (next.status === 'approved') {
    for (const s of [f.requester_id, f.addressee_id]) {
      await notify(db, 'recipient_student_id', s, await schoolOf(db, s), 'community_friend_approved', '🎉 You are now friends',
        'Your parents approved it. You can chat now.', `friend:${id}`, chatUrl(id))
    }
  }
  return { status: next.status }
}

// ── Chat ─────────────────────────────────────────────────────────────────────
async function approvedFriendship(db: Db, me: Viewer, id: number) {
  const f = await friendshipOf(db, me, id)
  if (f.status !== 'approved') throw new CommunityError(403, 'NOT_FRIENDS', 'You can chat once you are friends and your parents have approved.')
  return { ...f, friendId: f.requester_id === me.studentId ? f.addressee_id : f.requester_id }
}

export async function readChat(db: Db, me: Viewer, id: number, after: number | null, now = new Date()) {
  const f = await approvedFriendship(db, me, id)
  const { rows } = after
    ? await db.query<{ id: number; sender_id: number; body: string; created_at: Date }>(`
        SELECT id, sender_id, body, created_at FROM community_messages WHERE friendship_id = $1 AND NOT hidden AND id > $2 ORDER BY id LIMIT 200`, [id, after])
    : await db.query<{ id: number; sender_id: number; body: string; created_at: Date }>(`
        SELECT * FROM (SELECT id, sender_id, body, created_at FROM community_messages WHERE friendship_id = $1 AND NOT hidden ORDER BY id DESC LIMIT 50) x
        ORDER BY id`, [id])
  const { rows: [friend] } = await db.query<AuthorRow>(
    `SELECT ${AUTHOR_COLS('st', 'sc')} FROM students st JOIN schools sc ON sc.id = st.school_id WHERE st.id = $1`, [f.friendId])
  // Reading the chat clears its bell entry, so the next message can ring again.
  await db.query(`UPDATE notifications SET is_read = TRUE WHERE recipient_student_id = $1 AND type = 'community_message' AND is_read = FALSE AND data->>'ref' = $2`,
    [me.studentId, `chat:${id}`])
  return {
    messages: rows.map(m => ({ id: m.id, mine: m.sender_id === me.studentId, body: m.body, createdAt: m.created_at.toISOString() })),
    friend: toAuthor(friend), open: chatOpen(now),
  }
}

export type ChatMessageDTO = { id: number; mine: true; body: string; createdAt: string }

export async function sendChat(db: Db, me: Viewer, id: number, body: string, now = new Date()): Promise<Written<ChatMessageDTO>> {
  const f = await approvedFriendship(db, me, id)
  if (!chatOpen(now)) throw new CommunityError(403, 'QUIET_HOURS', 'Chat is open from 6 am to 9 pm.')
  await spendDailyLimit(me.studentId, 'messages')
  const insert = (flag: string | null) => db.query<{ id: number; created_at: Date }>(
    `INSERT INTO community_messages (friendship_id, sender_id, body, flag, hidden) VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
    [id, me.studentId, body, flag, flag !== null])
  const held = await screen(body, flag => insert(flag))
  if (held) return { care: true, message: held.care }
  const { rows: [m] } = await insert(null)
  await notify(db, 'recipient_student_id', f.friendId, await schoolOf(db, f.friendId), 'community_message', '💬 New message from a friend',
    'Open Community to read it.', `chat:${id}`, chatUrl(id), 10)
  return { care: false, item: { id: m.id, mine: true, body, createdAt: m.created_at.toISOString() } }
}
