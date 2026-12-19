import type { Metadata } from 'next'
import pool, { ensureDB } from '@/lib/db'
import type { HelpApp, HelpAudience, HelpSearchDoc, HelpStep } from '@/lib/help/guides'
import HelpSearch from './HelpSearch'

export const metadata: Metadata = { title: 'Help Centre · WeLearnYouLearn', description: 'Step-by-step guides for school admins, teachers, parents and students.' }

type Row = { slug: string; title: string; summary: string; audience: HelpAudience; app: HelpApp; keywords: string; steps: HelpStep[]; views: number }

async function load(): Promise<(HelpSearchDoc & { views: number })[] | null> {
  try {
    await ensureDB()
    const { rows } = await pool.query<Row>(`SELECT slug, title, summary, audience, app, keywords, steps, views FROM help_guides WHERE published ORDER BY title`)
    return rows.map(({ steps, ...r }) => ({ ...r, body: steps.map(s => s.text).join(' ') }))
  } catch (err) {
    console.error('[help] load failed', err)
    return null
  }
}

export default async function HelpPage() {
  const guides = await load()
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">How can we help?</h1>
      <p className="mt-2 text-[#626e66]">Type what you want to do or what is going wrong, in your own words.</p>
      {guides
        ? <HelpSearch guides={guides} />
        : <p className="mt-8 rounded-lg border border-[#e6c9c9] bg-white p-4" role="alert">The Help Centre could not load right now. Please refresh in a minute.</p>}
    </>
  )
}
