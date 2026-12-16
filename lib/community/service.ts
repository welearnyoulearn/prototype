// Student Community (#584): posts, comments, reactions, reports, translations and platform moderation.
// A student sees visible posts from every school with the feature on, in their own age band, never from someone
// they blocked (or who blocked them). Ids always come from the session; route files stay thin (lib/community/routes.ts).
import type { Pool } from 'pg'
import { reserveCount, releaseCount } from '@/lib/authRateLimit'
import { todayIST } from '@/lib/istDate'
import { awardPoints } from '@/lib/rewards'
import { cached } from '@/lib/ttlCache'
import { completeOnce } from '@/lib/tutor'
import { checkCommunityText } from './safety'
import { DAILY_LIMITS, MUTE_DAYS, PAGE_SIZE, POINTS, REPORTS_TO_HIDE, bandFromGrade, displayName, similarTerms, type Band } from './rules'
import type { z } from 'zod'
import type { moderationInput, postInput, reportInput, translateInput } from './rules'

export type Db = Pick<Pool, 'query'>
export const FEATURE = 'student-community'

/** A problem the student can be told about: HTTP status, a machine code and a message. */
export class CommunityError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) {
    super(message)
  }
}
const notFound = () => new CommunityError(404, 'NOT_FOUND', 'Not found')

export type Viewer = { studentId: number; schoolId: number; band: Band; schools: number[] }

/** Schools with the feature on, resolved the way schoolHasFeature does (override first, then the plan's tiers). */
export function communitySchoolIds(db: Db): Promise<number[]> {
  // ponytail: one list per instance for 60 s; a school switched on shows up in other schools' feeds within a minute.
  return cached('community:schools', 60_000, async () => (await db.query<{ id: number }>(`
    SELECT s.id FROM schools s
    LEFT JOIN school_feature_overrides o ON o.school_id = s.id AND o.feature_key = $1
    LEFT JOIN school_subscriptions sub ON sub.school_id = s.id
    WHERE COALESCE(o.enabled, EXISTS (
      SELECT 1 FROM plan_features pf WHERE pf.feature_key = $1 AND pf.enabled AND pf.tier = ANY(CASE sub.tier
        WHEN 'premium' THEN ARRAY['basic', 'standard', 'premium'] WHEN 'standard' THEN ARRAY['basic', 'standard'] ELSE ARRAY[sub.tier]::text[] END)))
  `, [FEATURE])).rows.map(r => r.id))
}

export async function viewerFor(db: Db, studentId: number, schoolId: number): Promise<Viewer> {
  const { rows: [s] } = await db.query<{ grade: string | null }>(`SELECT grade FROM students WHERE id = $1`, [studentId])
  const schools = await communitySchoolIds(db)
  return { studentId, schoolId, band: bandFromGrade(s?.grade), schools: schools.includes(schoolId) ? schools : [...schools, schoolId] }
}

/** Throws 403 MUTED while a moderator's mute lasts. Reading stays allowed. */
export async function assertNotMuted(db: Db, studentId: number) {
  const { rows: [m] } = await db.query<{ until: Date }>(`SELECT until FROM community_mutes WHERE student_id = $1 AND until > now()`, [studentId])
  if (m) throw new CommunityError(403, 'MUTED', 'You can’t post in Community for now.', { until: m.until.toISOString() })
}

/** Counts one write against today's (IST) limit, or throws 429. */
export async function spendDailyLimit(studentId: number, what: keyof typeof DAILY_LIMITS): Promise<string> {
  const key = `community:${what}:${studentId}:${todayIST()}`
  if (!await reserveCount(key, DAILY_LIMITS[what])) {
    throw new CommunityError(429, 'LIMIT', `You’ve reached today’s limit (${DAILY_LIMITS[what]}). Try again tomorrow.`)
  }
  return key
}

// ── Notifications (outbox: lib/push.ts dispatchPendingPushes sends them) ────────────────────────────────────────
type Recipient = 'recipient_student_id' | 'recipient_parent_id'
/** One unread bell entry per `ref`; with `withinMinutes`, a new one is allowed once the unread one is that old. */
export async function notify(db: Db, to: Recipient, recipientId: number, schoolId: number, type: string, title: string, message: string, ref: string, url: string, withinMinutes?: number) {
  await db.query(`
    INSERT INTO notifications (school_id, ${to}, type, title, message, data)
    SELECT $1::int, $2::int, $3::varchar, $4::varchar, $5::text, jsonb_build_object('ref', $6::text, 'url', $7::text)
    WHERE NOT EXISTS (SELECT 1 FROM notifications n WHERE n.${to} = $2 AND n.type = $3 AND n.is_read = FALSE AND n.data->>'ref' = $6
      ${withinMinutes ? `AND n.created_at > NOW() - make_interval(mins => ${Math.trunc(withinMinutes)})` : ''})
  `, [schoolId, recipientId, type, title, message, ref, url])
}

/** The parents linked to these students, with their school. */
export async function parentsOf(db: Db, studentIds: number[]) {
  return (await db.query<{ parent_id: number; school_id: number }>(
    `SELECT DISTINCT sp.parent_id, p.school_id FROM student_parents sp JOIN parents p ON p.id = sp.parent_id WHERE sp.student_id = ANY($1::int[])`,
    [studentIds])).rows
}

// ── DTOs ─────────────────────────────────────────────────────────────────────
export type AuthorDTO = { id: number; name: string; grade: string; school: string; city: string }
export type PostDTO = {
  id: number; kind: string; subject: string; body: string; audience: string; createdAt: string; author: AuthorDTO
  likes: number; helped: number; mine: { like: boolean; helped: boolean }; commentCount: number; isMine: boolean
  aiAnswer: string | null; bestCommentId: number | null
}
export type CommentDTO = { id: number; body: string; createdAt: string; author: AuthorDTO; isMine: boolean; isBest: boolean }

/** Columns for toAuthor(), from a students row `s` and its schools row `c`. */
export const AUTHOR_COLS = (s: string, c: string) => `${s}.id AS a_id, ${s}.name AS a_name, ${s}.grade AS a_grade, ${c}.name AS a_school, ${c}.city AS a_city`
type AuthorRow = { a_id: number; a_name: string; a_grade: string | null; a_school: string; a_city: string | null }
export const toAuthor = (r: AuthorRow): AuthorDTO => ({ id: r.a_id, name: displayName(r.a_name), grade: r.a_grade ?? '', school: r.a_school, city: r.a_city ?? '' })

// Every viewer query starts with these four parameters: $1 me, $2 my school, $3 my band, $4 enabled schools.
const viewerParams = (v: Viewer): unknown[] => [v.studentId, v.schoolId, v.band, v.schools]
const notBlocked = (other: string) => `NOT EXISTS (SELECT 1 FROM community_friendships bf WHERE bf.status = 'blocked'
  AND LEAST(bf.requester_id, bf.addressee_id) = LEAST($1::int, ${other}) AND GREATEST(bf.requester_id, bf.addressee_id) = GREATEST($1::int, ${other}))`
const VISIBLE_POST = `p.status = 'visible' AND p.band = $3 AND p.school_id = ANY($4::int[])
  AND (p.audience = 'all' OR p.school_id = $2::int) AND ${notBlocked('p.author_student_id')}`

const POST_SELECT = `
  SELECT p.id, p.kind, p.subject, p.body, p.audience, p.created_at, p.ai_answer, p.best_comment_id, p.author_student_id,
         ${AUTHOR_COLS('st', 'sc')},
         (SELECT COUNT(*)::int FROM community_reactions r WHERE r.post_id = p.id AND r.kind = 'like') AS likes,
         (SELECT COUNT(*)::int FROM community_reactions r WHERE r.post_id = p.id AND r.kind = 'helped') AS helped,
         EXISTS (SELECT 1 FROM community_reactions r WHERE r.post_id = p.id AND r.kind = 'like' AND r.student_id = $1) AS my_like,
         EXISTS (SELECT 1 FROM community_reactions r WHERE r.post_id = p.id AND r.kind = 'helped' AND r.student_id = $1) AS my_helped,
         (SELECT COUNT(*)::int FROM community_comments c WHERE c.post_id = p.id AND c.status = 'visible') AS comment_count
  FROM community_posts p JOIN students st ON st.id = p.author_student_id JOIN schools sc ON sc.id = p.school_id`
type PostRow = AuthorRow & {
  id: number; kind: string; subject: string; body: string; audience: string; created_at: Date; ai_answer: string | null
  best_comment_id: number | null; author_student_id: number; likes: number; helped: number; my_like: boolean; my_helped: boolean; comment_count: number
}
const toPost = (r: PostRow, me: Viewer): PostDTO => ({
  id: r.id, kind: r.kind, subject: r.subject, body: r.body, audience: r.audience, createdAt: r.created_at.toISOString(), author: toAuthor(r),
  likes: r.likes, helped: r.helped, mine: { like: r.my_like, helped: r.my_helped }, commentCount: r.comment_count,
  isMine: r.author_student_id === me.studentId, aiAnswer: r.ai_answer, bestCommentId: r.best_comment_id,
})

async function visiblePost(db: Db, me: Viewer, postId: number): Promise<PostRow> {
  const { rows: [r] } = await db.query<PostRow>(`${POST_SELECT} WHERE p.id = $5 AND ${VISIBLE_POST}`, [...viewerParams(me), postId])
  if (!r) throw notFound()
  return r
}

/** A visible comment on a post this student can see. */
async function visibleComment(db: Db, me: Viewer, commentId: number) {
  const { rows: [c] } = await db.query<{ id: number; post_id: number; body: string; author_student_id: number }>(`
    SELECT c.id, c.post_id, c.body, c.author_student_id FROM community_comments c JOIN community_posts p ON p.id = c.post_id
    WHERE c.id = $5 AND c.status = 'visible' AND ${VISIBLE_POST} AND ${notBlocked('c.author_student_id')}`, [...viewerParams(me), commentId])
  if (!c) throw notFound()
  return c
}

// ── Feed and posts ───────────────────────────────────────────────────────────
export async function feed(db: Db, me: Viewer, q: { scope: 'all' | 'school'; kind?: string; cursor?: number }) {
  const params = viewerParams(me)
  const where = [VISIBLE_POST]
  if (q.scope === 'school') where.push('p.school_id = $2::int')
  if (q.kind) { params.push(q.kind); where.push(`p.kind = $${params.length}`) }
  if (q.cursor) { params.push(q.cursor); where.push(`p.id < $${params.length}`) }
  const { rows } = await db.query<PostRow>(`${POST_SELECT} WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ${PAGE_SIZE + 1}`, params)
  const page = rows.slice(0, PAGE_SIZE)
  return { posts: page.map(r => toPost(r, me)), nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null }
}

export type Written<T> = { care: false; item: T } | { care: true; message: string }

/** Runs the safety check. Blocked text throws 422; grooming attempts and distress are kept for moderators via `saveFlagged`. */
export async function screen(text: string, saveFlagged: (flag: 'care' | 'grooming') => Promise<unknown>): Promise<{ care: string } | null> {
  const v = checkCommunityText(text)
  if (v.verdict === 'ok') return null
  if (v.verdict === 'care') { await saveFlagged('care'); return { care: v.message } }
  if (v.code === 'GROOMING') await saveFlagged('grooming')
  throw new CommunityError(422, v.code, v.message)
}

export async function createPost(db: Db, me: Viewer, input: z.infer<typeof postInput>): Promise<Written<PostDTO>> {
  const insert = (status: string, flag: string | null) => db.query<{ id: number }>(`
    INSERT INTO community_posts (author_student_id, school_id, band, kind, subject, body, audience, status, flag)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [me.studentId, me.schoolId, me.band, input.kind, input.subject, input.body, input.audience, status, flag])
  await spendDailyLimit(me.studentId, 'posts')
  const held = await screen(`${input.subject}\n${input.body}`, flag => insert('flagged', flag))
  if (held) return { care: true, message: held.care }
  const { rows: [{ id }] } = await insert('visible', null)
  return { care: false, item: toPost(await visiblePost(db, me, id), me) }
}

/** The AI draft answer for a new doubt; run in after(). Nothing is stored when the model is unavailable or unsafe. */
export async function draftAiAnswer(db: Db, postId: number, band: Band, subject: string, body: string) {
  const classes = band === 1 ? 'Classes 1–5' : band === 2 ? 'Classes 6–8' : 'Classes 9–12'
  const answer = await completeOnce(
    `You help a school student in India (${classes}). Explain the answer to their doubt in a short, kind, age-appropriate way, `
    + `in at most 120 words. Plain text, no links, no personal questions.\nSubject: ${subject}\nDoubt: ${body}`,
    { maxTokens: 300, timeoutMs: 20_000 })
  const text = answer?.trim().slice(0, 1200)
  if (!text || checkCommunityText(text).verdict !== 'ok') return
  await db.query(`UPDATE community_posts SET ai_answer = $2 WHERE id = $1 AND ai_answer IS NULL`, [postId, text])
}

export async function getPost(db: Db, me: Viewer, postId: number) {
  const post = await visiblePost(db, me, postId)
  const { rows } = await db.query<AuthorRow & { id: number; body: string; created_at: Date; author_student_id: number }>(`
    SELECT c.id, c.body, c.created_at, c.author_student_id, ${AUTHOR_COLS('st', 'sc')}
    FROM community_comments c JOIN students st ON st.id = c.author_student_id JOIN schools sc ON sc.id = c.school_id
    WHERE c.post_id = $2 AND c.status = 'visible' AND ${notBlocked('c.author_student_id')}
    ORDER BY c.created_at, c.id LIMIT 500`, [me.studentId, postId])
  const comments: CommentDTO[] = rows.map(c => ({
    id: c.id, body: c.body, createdAt: c.created_at.toISOString(), author: toAuthor(c),
    isMine: c.author_student_id === me.studentId, isBest: c.id === post.best_comment_id,
  }))
  return { post: toPost(post, me), comments }
}

export async function deletePost(db: Db, me: Viewer, postId: number) {
  const { rowCount } = await db.query(`DELETE FROM community_posts WHERE id = $1 AND author_student_id = $2`, [postId, me.studentId])
  if (!rowCount) throw notFound()
}

const postUrl = (postId: number) => `/student/community/posts/${postId}`

export async function addComment(db: Db, me: Viewer, postId: number, body: string): Promise<Written<CommentDTO>> {
  const post = await visiblePost(db, me, postId)
  await spendDailyLimit(me.studentId, 'comments')
  const insert = (status: string, flag: string | null) => db.query<{ id: number; created_at: Date }>(`
    INSERT INTO community_comments (post_id, author_student_id, school_id, body, status, flag) VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id, created_at`, [postId, me.studentId, me.schoolId, body, status, flag])
  const held = await screen(body, flag => insert('flagged', flag))
  if (held) return { care: true, message: held.care }
  const { rows: [c] } = await insert('visible', null)
  if (post.author_student_id !== me.studentId) {
    const { rows: [a] } = await db.query<{ school_id: number }>(`SELECT school_id FROM community_posts WHERE id = $1`, [postId])
    await notify(db, 'recipient_student_id', post.author_student_id, a.school_id, 'community_comment', '💬 New reply on your post',
      'Someone replied to your Community post.', `post:${postId}`, postUrl(postId))
  }
  const { rows: [author] } = await db.query<AuthorRow>(
    `SELECT ${AUTHOR_COLS('st', 'sc')} FROM students st JOIN schools sc ON sc.id = st.school_id WHERE st.id = $1`, [me.studentId])
  return { care: false, item: { id: c.id, body, createdAt: c.created_at.toISOString(), author: toAuthor(author), isMine: true, isBest: false } }
}

/** Pays points once per (kind, target, giver) even if a reaction is taken back and given again. Never for own content. */
async function awardOnce(db: Db, kind: 'helped' | 'best', targetId: number, giverId: number, authorId: number, refType: string) {
  if (giverId === authorId) return
  const { rowCount } = await db.query(
    `INSERT INTO community_awards (kind, target_id, student_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [kind, targetId, giverId])
  if (!rowCount) return
  const { rows: [a] } = await db.query<{ school_id: number }>(`SELECT school_id FROM students WHERE id = $1`, [authorId])
  if (a) await awardPoints(authorId, a.school_id, `community_${kind}`, targetId, refType, POINTS[kind])
}

export async function react(db: Db, me: Viewer, postId: number, kind: 'like' | 'helped', on: boolean) {
  const post = await visiblePost(db, me, postId)
  if (on) {
    const { rowCount } = await db.query(
      `INSERT INTO community_reactions (post_id, student_id, kind) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [postId, me.studentId, kind])
    if (rowCount && kind === 'helped') await awardOnce(db, 'helped', postId, me.studentId, post.author_student_id, 'community_post')
  } else {
    await db.query(`DELETE FROM community_reactions WHERE post_id = $1 AND student_id = $2 AND kind = $3`, [postId, me.studentId, kind])
  }
  const after = await visiblePost(db, me, postId)
  return { likes: after.likes, helped: after.helped, mine: { like: after.my_like, helped: after.my_helped } }
}

export async function chooseBest(db: Db, me: Viewer, postId: number, commentId: number) {
  const post = await visiblePost(db, me, postId)
  if (post.author_student_id !== me.studentId) throw new CommunityError(403, 'NOT_AUTHOR', 'Only the person who asked can choose the best answer.')
  if (post.kind !== 'doubt') throw new CommunityError(400, 'NOT_DOUBT', 'Only a doubt has a best answer.')
  const comment = await visibleComment(db, me, commentId)
  if (comment.post_id !== postId) throw notFound()
  await db.query(`UPDATE community_posts SET best_comment_id = $2 WHERE id = $1`, [postId, commentId])
  if (comment.author_student_id === me.studentId) return
  // The post's author is the only one who can choose, so this pays once per comment.
  await awardOnce(db, 'best', commentId, me.studentId, comment.author_student_id, 'community_comment')
  const { rows: [a] } = await db.query<{ school_id: number }>(`SELECT school_id FROM students WHERE id = $1`, [comment.author_student_id])
  if (a) await notify(db, 'recipient_student_id', comment.author_student_id, a.school_id, 'community_best', '⭐ Your answer was chosen as the best',
    `Your answer helped someone. +${POINTS.best} points!`, `best:${commentId}`, postUrl(postId))
}

// ── Reports ──────────────────────────────────────────────────────────────────
export async function report(db: Db, me: Viewer, input: z.infer<typeof reportInput>) {
  const { targetType, targetId, reason } = input
  let authorId: number
  if (targetType === 'post') authorId = (await visiblePost(db, me, targetId)).author_student_id
  else if (targetType === 'comment') authorId = (await visibleComment(db, me, targetId)).author_student_id
  else {
    const { rows: [m] } = await db.query<{ sender_id: number }>(`
      SELECT m.sender_id FROM community_messages m JOIN community_friendships f ON f.id = m.friendship_id
      WHERE m.id = $1 AND $2 IN (f.requester_id, f.addressee_id)`, [targetId, me.studentId])
    if (!m) throw notFound()
    authorId = m.sender_id
  }
  if (authorId === me.studentId) throw new CommunityError(400, 'OWN_CONTENT', 'You can’t report your own writing.')
  await spendDailyLimit(me.studentId, 'reports')
  const { rowCount } = await db.query(`
    INSERT INTO community_reports (target_type, target_id, reporter_student_id, reason) VALUES ($1, $2, $3, $4)
    ON CONFLICT (target_type, target_id, reporter_student_id) DO NOTHING`, [targetType, targetId, me.studentId, reason])
  if (!rowCount || targetType === 'message') return
  // Every SET expression reads the row as it was, so all three see the old report_count and status.
  await db.query(`
    UPDATE ${targetType === 'post' ? 'community_posts' : 'community_comments'} SET report_count = report_count + 1,
      status = CASE WHEN report_count + 1 >= $2 AND status = 'visible' THEN 'hidden' ELSE status END,
      flag = CASE WHEN report_count + 1 >= $2 AND status = 'visible' THEN 'reported' ELSE flag END
    WHERE id = $1`, [targetId, REPORTS_TO_HIDE])
}

// ── Translate and similar doubts ─────────────────────────────────────────────
const LANG_NAMES = { en: 'English', te: 'Telugu', hi: 'Hindi' } as const

export async function translate(db: Db, me: Viewer, input: z.infer<typeof translateInput>) {
  const { targetType, targetId, lang } = input
  const source = targetType === 'post' ? (await visiblePost(db, me, targetId)).body : (await visibleComment(db, me, targetId)).body
  const { rows: [hit] } = await db.query<{ text: string }>(
    `SELECT text FROM community_translations WHERE target_type = $1 AND target_id = $2 AND lang = $3`, [targetType, targetId, lang])
  if (hit) return { text: hit.text }
  const key = await spendDailyLimit(me.studentId, 'translations')
  const text = (await completeOnce(
    `Translate this message from a school student into ${LANG_NAMES[lang]}. Translate faithfully and simply for a school student; `
    + `keep numbers, formulas and names exactly as they are. Reply with the translation only.\n\n${source}`,
    { maxTokens: 800, timeoutMs: 20_000 }))?.trim()
  if (!text) {
    await releaseCount(key)
    throw new CommunityError(503, 'AI_UNAVAILABLE', 'Translation isn’t available right now. Please try again later.')
  }
  await db.query(`INSERT INTO community_translations (target_type, target_id, lang, text) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
    [targetType, targetId, lang, text])
  return { text }
}

export async function similarDoubts(db: Db, me: Viewer, q: string) {
  const terms = similarTerms(q)
  if (terms.length === 0) return { doubts: [] }
  const { rows } = await db.query<{ id: number; body: string; comments: number }>(`
    SELECT p.id, p.body, (SELECT COUNT(*)::int FROM community_comments c WHERE c.post_id = p.id AND c.status = 'visible') AS comments
    FROM community_posts p
    WHERE ${VISIBLE_POST} AND p.kind = 'doubt' AND p.body ILIKE ANY($5::text[])
      AND EXISTS (SELECT 1 FROM community_comments c WHERE c.post_id = p.id AND c.status = 'visible')
    ORDER BY comments DESC, p.id DESC LIMIT 3`,
  [...viewerParams(me), terms.map(t => `%${t.replace(/[\\%_]/g, '\\$&')}%`)])
  return { doubts: rows }
}

export async function myCommunity(db: Db, me: Viewer) {
  const { rows: [r] } = await db.query<{ until: Date | null; posts: number; helped: number; best: number }>(`
    SELECT (SELECT until FROM community_mutes WHERE student_id = $1 AND until > now()) AS until,
      (SELECT COUNT(*)::int FROM community_posts WHERE author_student_id = $1 AND status = 'visible') AS posts,
      (SELECT COUNT(*)::int FROM community_reactions r JOIN community_posts p ON p.id = r.post_id
        WHERE p.author_student_id = $1 AND r.kind = 'helped' AND r.student_id <> $1) AS helped,
      (SELECT COUNT(*)::int FROM community_posts p JOIN community_comments c ON c.id = p.best_comment_id
        WHERE c.author_student_id = $1 AND p.author_student_id <> $1) AS best`, [me.studentId])
  return { band: me.band, muted: r.until ? { until: r.until.toISOString() } : null, counts: { posts: r.posts, helped: r.helped, best: r.best } }
}

// ── Platform moderation ──────────────────────────────────────────────────────
const REPORTS_OF = (type: string, id: string) => `community_reports r WHERE r.target_type = ${type} AND r.target_id = ${id}`

/** Flagged items and anything reported, that no moderator has acted on since its last report. */
export async function moderationQueue(db: Db) {
  const { rows } = await db.query<AuthorRow & {
    target_type: 'post' | 'comment' | 'message'; target_id: number; flag: string | null; report_count: number; body: string
    created_at: Date; school_id: number; reasons: string[]
  }>(`
    WITH items AS (
      SELECT 'post' AS target_type, id AS target_id, flag, report_count, body, author_student_id AS author_id, created_at
        FROM community_posts WHERE status = 'flagged' OR report_count > 0
      UNION ALL
      SELECT 'comment', id, flag, report_count, body, author_student_id, created_at
        FROM community_comments WHERE status = 'flagged' OR report_count > 0
      UNION ALL
      SELECT 'message', m.id, m.flag, (SELECT COUNT(*)::int FROM ${REPORTS_OF(`'message'`, 'm.id')}), m.body, m.sender_id, m.created_at
        FROM community_messages m WHERE m.flag IS NOT NULL OR EXISTS (SELECT 1 FROM ${REPORTS_OF(`'message'`, 'm.id')})
    )
    SELECT i.*, st.school_id, ${AUTHOR_COLS('st', 'sc')},
      COALESCE((SELECT array_agg(r.reason ORDER BY r.created_at) FROM ${REPORTS_OF('i.target_type', 'i.target_id')}), '{}') AS reasons
    FROM items i JOIN students st ON st.id = i.author_id JOIN schools sc ON sc.id = st.school_id
    WHERE NOT EXISTS (SELECT 1 FROM community_mod_actions a WHERE a.target_type = i.target_type AND a.target_id = i.target_id
      AND a.created_at >= COALESCE((SELECT MAX(r.created_at) FROM ${REPORTS_OF('i.target_type', 'i.target_id')}), i.created_at))
    ORDER BY i.created_at DESC LIMIT 200`)
  return {
    items: rows.map(r => ({
      targetType: r.target_type, targetId: r.target_id, flag: r.flag, reportCount: r.report_count, body: r.body,
      author: { ...toAuthor(r), schoolId: r.school_id }, createdAt: r.created_at.toISOString(), reasons: r.reasons,
    })),
  }
}

const TARGETS = {
  post: { table: 'community_posts', author: 'author_student_id' },
  comment: { table: 'community_comments', author: 'author_student_id' },
  message: { table: 'community_messages', author: 'sender_id' },
} as const

export async function moderate(db: Db, actor: string, input: z.infer<typeof moderationInput>) {
  const { targetType, targetId, action, note } = input
  const t = TARGETS[targetType]
  const { rows: [target] } = await db.query<{ author_id: number; school_id: number }>(
    `SELECT x.${t.author} AS author_id, s.school_id FROM ${t.table} x JOIN students s ON s.id = x.${t.author} WHERE x.id = $1`, [targetId])
  if (!target) throw notFound()
  if (action === 'hide' || action === 'restore') {
    const show = action === 'restore'
    if (targetType === 'message') await db.query(`UPDATE community_messages SET hidden = $2 WHERE id = $1`, [targetId, !show])
    // A restore clears the report count, so the same few reports cannot hide it again at once.
    else await db.query(`UPDATE ${t.table} SET status = $2, report_count = CASE WHEN $3 THEN 0 ELSE report_count END WHERE id = $1`,
      [targetId, show ? 'visible' : 'hidden', show])
  }
  if (action === 'mute') {
    await db.query(`
      INSERT INTO community_mutes (student_id, until, reason, created_by) VALUES ($1, now() + make_interval(days => $2), $3, $4)
      ON CONFLICT (student_id) DO UPDATE SET until = EXCLUDED.until, reason = EXCLUDED.reason, created_by = EXCLUDED.created_by, created_at = now()`,
    [target.author_id, MUTE_DAYS, note ?? null, actor])
  }
  const { rows: [logged] } = await db.query<{ id: number }>(
    `INSERT INTO community_mod_actions (actor, target_type, target_id, action, note) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [actor, targetType, targetId, action, note ?? null])
  if (action === 'warn' || action === 'mute') {
    await notify(db, 'recipient_student_id', target.author_id, target.school_id, 'community_warn',
      action === 'mute' ? '⚠️ Community paused for 7 days' : '⚠️ A reminder from Community moderators',
      'Please keep Community kind and safe: no personal details, no unkind words. Talk to a teacher if anything worries you.',
      `mod:${logged.id}`, '/student/community')
  }
}
