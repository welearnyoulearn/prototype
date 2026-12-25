// The sales kit (#597): what sales shows and hands out. Pure — shared by the kit page and its API.
import { z } from 'zod'

export const KIT_KINDS = ['deck', 'leaflet', 'poster', 'video', 'playbook', 'price_sheet', 'other'] as const
export type KitKind = (typeof KIT_KINDS)[number]
export const KIT_LABEL: Record<KitKind, string> = {
  deck: 'Pitch deck', leaflet: 'Leaflet', poster: 'Posters', video: 'Videos', playbook: 'Sales playbook', price_sheet: 'Price sheet', other: 'Other',
}

export const kitItemSchema = z.object({
  kind: z.enum(KIT_KINDS),
  title: z.string().trim().min(2, 'Give it a title').max(120, 'Keep the title to 120 characters'),
  description: z.string().trim().max(500, 'Keep it to 500 characters').default(''),
  url: z.string().trim().max(2000).refine(v => { try { return new URL(v).protocol === 'https:' } catch { return false } }, 'Enter a link that starts with https://'),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
})
export type KitItemBody = z.infer<typeof kitItemSchema>
export type KitItem = KitItemBody & { id: number; updatedAt: string }
