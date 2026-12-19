import type { Metadata } from 'next'
import { cache } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import pool, { ensureDB } from '@/lib/db'
import { APP_LABEL, AUDIENCE_LABEL, youtubeEmbedUrl, type HelpApp, type HelpAudience, type HelpStep } from '@/lib/help/guides'
import HelpFeedback from './HelpFeedback'

type Guide = { slug: string; title: string; summary: string; audience: HelpAudience; app: HelpApp; steps: HelpStep[]; video_url: string | null; updated_at: Date }

// One read per request (metadata and page share it), and that read counts the view.
const loadGuide = cache(async (slug: string): Promise<Guide | null> => {
  await ensureDB()
  const { rows } = await pool.query<Guide>(
    `UPDATE help_guides SET views = views + 1 WHERE slug = $1 AND published
     RETURNING slug, title, summary, audience, app, steps, video_url, updated_at`, [slug])
  return rows[0] ?? null
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = await loadGuide((await params).slug)
  return g ? { title: `${g.title} · WLYL Help Centre`, description: g.summary } : { title: 'Guide not found · WLYL Help Centre' }
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const g = await loadGuide((await params).slug)
  if (!g) notFound()
  const video = g.video_url ? youtubeEmbedUrl(g.video_url) : null
  return (
    <article data-testid="help-guide">
      <Link href="/help" className="text-sm text-[#245b46] underline" data-testid="help-back">← All guides</Link>
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-[#626e66]">{AUDIENCE_LABEL[g.audience]} · {APP_LABEL[g.app]}</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight">{g.title}</h1>
      <p className="mt-2 text-[#52514e]">{g.summary}</p>

      {video && (
        <div className="mt-6 aspect-video overflow-hidden rounded-xl border border-[#dce2db] bg-black">
          <iframe src={video} title={`Video: ${g.title}`} className="size-full" loading="lazy" allow="encrypted-media; picture-in-picture" allowFullScreen data-testid="help-video" />
        </div>
      )}

      <ol className="mt-8 space-y-6" data-testid="help-steps">
        {g.steps.map((s, i) => (
          <li key={i} className="rounded-xl border border-[#dce2db] bg-white p-4 sm:p-5">
            <div className="flex gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#245b46] text-sm font-semibold text-white" aria-hidden>{i + 1}</span>
              <p className="pt-0.5 leading-7 whitespace-pre-line"><span className="sr-only">Step {i + 1}: </span>{s.text}</p>
            </div>
            {s.image_url && (
              // eslint-disable-next-line @next/next/no-img-element -- screenshots are on Cloudinary, already sized there
              <img src={s.image_url} alt={`Screenshot for step ${i + 1}`} loading="lazy" className="mt-4 w-full rounded-lg border border-[#e1e0d9]" />
            )}
          </li>
        ))}
      </ol>

      <HelpFeedback slug={g.slug} />
      <p className="mt-6 text-xs text-[#626e66]">Last updated {new Date(g.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
    </article>
  )
}
