import { z } from 'zod'

// Body shared by preview and send.
export const composeSchema = z.object({
  templateKey: z.string().min(1).max(40),
  inputs: z.record(z.string().max(40), z.string().max(1000)).default({}),
  audience: z.string().regex(/^(all|(teachers|students|parents)(,(teachers|students|parents)){0,2})$/),
  classes: z.array(z.object({ grade: z.string().min(1).max(20), section: z.string().min(1).max(10).nullable() })).max(300).nullable().default(null),
  mediaId: z.string().min(1).max(200).nullable().optional(),
  mediaName: z.string().max(200).nullable().optional(),
}).strict()
