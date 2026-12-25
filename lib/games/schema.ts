import { z } from 'zod'
import { findGame } from './catalog'

const MAX_META_BYTES = 2048
const MAX_DURATION_MS = 3_600_000
const MAX_AGE_MS = 7 * 86_400_000
const CLOCK_SKEW_MS = 5 * 60_000

/** A run played offline in the Student app is synced later with when it was played: at most 7 days ago, not
 * in the future (a few minutes of phone-clock drift allowed). Returns why it's refused, or null. */
export function playedAtProblem(playedAt: string, now = Date.now()): string | null {
  const t = Date.parse(playedAt)
  if (t > now + CLOCK_SKEW_MS) return 'playedAt is in the future'
  if (t < now - MAX_AGE_MS) return 'playedAt is more than 7 days ago'
  return null
}

export const gameResultSchema = z.object({
  gameKey: z.string().max(64),
  mode: z.enum(['classic', 'daily']),
  score: z.number().int().min(0),
  level: z.number().int().min(0),
  durationMs: z.number().int().positive().max(MAX_DURATION_MS),
  meta: z.record(z.string(), z.unknown())
    .refine(m => new TextEncoder().encode(JSON.stringify(m)).length <= MAX_META_BYTES, 'meta is too large')
    .optional(),
  playedAt: z.iso.datetime({ offset: true }).optional(),
}).superRefine((body, ctx) => {
  const game = findGame(body.gameKey)
  const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
  if (!game || game.status !== 'live') return fail('gameKey', 'unknown game')
  if (!game.modes.includes(body.mode)) fail('mode', 'mode not available for this game')
  if (body.score > game.maxScore) fail('score', 'score too high')
  if (body.level > game.maxLevel) fail('level', 'level too high')
  const late = body.playedAt && playedAtProblem(body.playedAt)
  if (late) fail('playedAt', late)
})

export type GameResultInput = z.infer<typeof gameResultSchema>
