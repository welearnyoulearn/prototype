import { z } from 'zod'
import { findGame } from './catalog'

const MAX_META_BYTES = 2048
const MAX_DURATION_MS = 3_600_000

export const gameResultSchema = z.object({
  gameKey: z.string().max(64),
  mode: z.enum(['classic', 'daily']),
  score: z.number().int().min(0),
  level: z.number().int().min(0),
  durationMs: z.number().int().positive().max(MAX_DURATION_MS),
  meta: z.record(z.string(), z.unknown())
    .refine(m => new TextEncoder().encode(JSON.stringify(m)).length <= MAX_META_BYTES, 'meta is too large')
    .optional(),
}).superRefine((body, ctx) => {
  const game = findGame(body.gameKey)
  const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
  if (!game || game.status !== 'live') return fail('gameKey', 'unknown game')
  if (!game.modes.includes(body.mode)) fail('mode', 'mode not available for this game')
  if (body.score > game.maxScore) fail('score', 'score too high')
  if (body.level > game.maxLevel) fail('level', 'level too high')
})

export type GameResultInput = z.infer<typeof gameResultSchema>
