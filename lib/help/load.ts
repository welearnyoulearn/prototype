// Help Centre (#590): published guides for the wiki pages. One read per request (layout and page share it).
import { cache } from 'react'
import pool, { ensureDB } from '@/lib/db'
import type { HelpApp, HelpAudience, HelpCategory, HelpSearchDoc, HelpStep } from './guides'

export type HelpListGuide = HelpSearchDoc & { views: number; stepCount: number }

export const loadGuides = cache(async (): Promise<HelpListGuide[] | null> => {
  try {
    await ensureDB()
    const { rows } = await pool.query<Omit<HelpSearchDoc, 'body'> & { steps: HelpStep[]; views: number }>(
      `SELECT slug, title, summary, audience, app, category, keywords, steps, views FROM help_guides WHERE published ORDER BY title`)
    return rows.map(({ steps, ...r }) => ({ ...r, body: steps.map(s => s.text).join(' '), stepCount: steps.length }))
  } catch (err) {
    console.error('[help] load failed', err)
    return null
  }
})

export type HelpGuide = { slug: string; title: string; summary: string; audience: HelpAudience; app: HelpApp; category: HelpCategory; steps: HelpStep[]; video_url: string | null; updated_at: Date }

// One read per request (metadata and page share it), and that read counts the view.
export const loadGuide = cache(async (slug: string): Promise<HelpGuide | null> => {
  await ensureDB()
  const { rows } = await pool.query<HelpGuide>(
    `UPDATE help_guides SET views = views + 1 WHERE slug = $1 AND published
     RETURNING slug, title, summary, audience, app, category, steps, video_url, updated_at`, [slug])
  return rows[0] ?? null
})
