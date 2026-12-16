// Student Community (#584): rules and input shapes that need no database. Used by the server and the browser.
import { z } from 'zod'

export const DAILY_LIMITS = { posts: 10, comments: 60, messages: 150, friendRequests: 20, translations: 30, reports: 20 } as const
export const REPORTS_TO_HIDE = 3
export const MUTE_DAYS = 7
export const PAGE_SIZE = 20
export const POINTS = { helped: 2, best: 10 } as const

export type Band = 1 | 2 | 3
/** Classes 1–5 → 1, 6–8 → 2, 9–12 → 3; anything else (Nursery, "", 13) → 2. `grade` is free text ("Class 6", "6th"). */
export function bandFromGrade(grade: string | null | undefined): Band {
  const n = Number(/\d+/.exec(grade ?? '')?.[0])
  if (n >= 1 && n <= 5) return 1
  if (n >= 9 && n <= 12) return 3
  return 2
}
/** The same rule in SQL, for a students row aliased `alias`. */
export const BAND_SQL = (alias: string) => `(CASE WHEN substring(${alias}.grade from '\\d+')::numeric BETWEEN 1 AND 5 THEN 1
  WHEN substring(${alias}.grade from '\\d+')::numeric BETWEEN 9 AND 12 THEN 3 ELSE 2 END)`

/** Chat is open 06:00–21:00 IST (India has no daylight saving, so UTC+5:30 always). */
export function chatOpen(now: Date): boolean {
  const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440
  return minutes >= 6 * 60 && minutes < 21 * 60
}

/** "Anaya Reddy Kumar" → "Anaya K." Never the full name. */
export function displayName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'Student'
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
}

/** Up to three longest distinct words of 4+ letters, for the similar-doubts search. */
export function similarTerms(q: string): string[] {
  const words = [...new Set(q.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(w => [...w].length >= 4))]
  return words.sort((a, b) => [...b].length - [...a].length).slice(0, 3)
}

// ── Friendships ──────────────────────────────────────────────────────────────
export type FriendStatus = 'pending' | 'awaiting_parents' | 'approved' | 'declined' | 'blocked'
export type FriendAction = 'accept' | 'decline' | 'cancel' | 'unfriend' | 'block'
export type Friendship = { status: FriendStatus; requesterId: number; addresseeId: number }

/** The status after a student's action, or null when that student may not do it now. */
export function friendAction(f: Friendship, actorId: number, action: FriendAction): FriendStatus | null {
  const isRequester = actorId === f.requesterId
  if (!isRequester && actorId !== f.addresseeId) return null
  if (f.status === 'blocked') return null
  switch (action) {
    case 'accept': return f.status === 'pending' && !isRequester ? 'awaiting_parents' : null
    case 'decline': return (f.status === 'pending' && !isRequester) || f.status === 'awaiting_parents' ? 'declined' : null
    case 'cancel': return f.status === 'pending' && isRequester ? 'declined' : null
    case 'unfriend': return f.status === 'approved' ? 'declined' : null
    case 'block': return 'blocked'
  }
}

/** One parent's vote for their own child's side. Null when the friendship is not waiting for parents. */
export function parentVote(
  f: { status: FriendStatus; requesterOk: boolean; addresseeOk: boolean },
  side: { requester: boolean; addressee: boolean },
  approve: boolean,
): { status: FriendStatus; requesterOk: boolean; addresseeOk: boolean } | null {
  if (f.status !== 'awaiting_parents' || (!side.requester && !side.addressee)) return null
  if (!approve) return { ...f, status: 'declined' }
  const requesterOk = f.requesterOk || side.requester
  const addresseeOk = f.addresseeOk || side.addressee
  return { status: requesterOk && addresseeOk ? 'approved' : 'awaiting_parents', requesterOk, addresseeOk }
}

// ── Input shapes ─────────────────────────────────────────────────────────────
const text = (max: number) => z.string().trim().min(1).max(max)
const id = z.number().int().positive().max(2147483647)
export const KINDS = ['learning', 'doubt', 'discussion'] as const
export const postInput = z.object({ kind: z.enum(KINDS), subject: text(40), body: text(1000), audience: z.enum(['all', 'school']).default('all') })
export const commentInput = z.object({ body: text(600) })
export const messageInput = z.object({ body: text(500) })
export const reactInput = z.object({ kind: z.enum(['like', 'helped']), on: z.boolean() })
export const bestInput = z.object({ commentId: id })
export const reportInput = z.object({ targetType: z.enum(['post', 'comment', 'message']), targetId: id, reason: text(200) })
export const translateInput = z.object({ targetType: z.enum(['post', 'comment']), targetId: id, lang: z.enum(['en', 'te', 'hi']) })
export const friendRequestInput = z.object({ studentId: id })
export const friendActionInput = z.object({ action: z.enum(['accept', 'decline', 'cancel', 'unfriend', 'block']) })
export const parentVoteInput = z.object({ approve: z.boolean() })
export const moderationInput = z.object({
  targetType: z.enum(['post', 'comment', 'message']), targetId: id,
  action: z.enum(['hide', 'restore', 'mute', 'warn']), note: z.string().trim().max(500).optional(),
})
export const feedQuery = z.object({
  scope: z.enum(['all', 'school']).default('all'),
  kind: z.enum(KINDS).optional(),
  cursor: z.coerce.number().int().positive().max(2147483647).optional(),
})
/** A database id from a path or query string, or null. */
export const parseId = (raw: string | null | undefined): number | null => {
  const n = z.coerce.number().int().positive().max(2147483647).safeParse(raw)
  return n.success ? n.data : null
}
