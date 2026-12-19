import type { Metadata } from 'next'
import { cache } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight, Clock, Globe, ListOrdered, PlayCircle, Smartphone } from 'lucide-react'
import pool, { ensureDB } from '@/lib/db'
import { APP_LABEL, AUDIENCE_LABEL, CATEGORY_LABEL, youtubeEmbedUrl, type HelpApp, type HelpAudience, type HelpCategory, type HelpStep } from '@/lib/help/guides'
import { loadGuides } from '@/lib/help/load'
import Breadcrumbs from '../Breadcrumbs'
import GuideCard from '../GuideCard'
import { AUDIENCE_ICON } from '../icons'
import HelpFeedback from './HelpFeedback'

type Guide = { slug: string; title: string; summary: string; audience: HelpAudience; app: HelpApp; category: HelpCategory; steps: HelpStep[]; video_url: string | null; updated_at: Date }

// One read per request (metadata and page share it), and that read counts the view.
const loadGuide = cache(async (slug: string): Promise<Guide | null> => {
  await ensureDB()
  const { rows } = await pool.query<Guide>(
    `UPDATE help_guides SET views = views + 1 WHERE slug = $1 AND published
     RETURNING slug, title, summary, audience, app, category, steps, video_url, updated_at`, [slug])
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
  const all = (await loadGuides()) ?? []
  const sameTopic = all.filter(x => x.category === g.category && x.audience !== 'platform-admin')
  const i = sameTopic.findIndex(x => x.slug === g.slug)
  const prev = i > 0 ? sameTopic[i - 1] : null
  const next = i >= 0 && i < sameTopic.length - 1 ? sameTopic[i + 1] : null
  const related = sameTopic.filter(x => x.slug !== g.slug).slice(0, 4)
  const minutes = Math.max(1, Math.round(g.steps.length * 0.5))
  const RoleIcon = AUDIENCE_ICON[g.audience]
  const AppIcon = g.app === 'web' ? Globe : Smartphone

  return (
    <div className="flex gap-10">
      <article className="min-w-0 max-w-3xl flex-1" data-testid="help-guide">
        <Breadcrumbs items={[{ label: CATEGORY_LABEL[g.category] }, { label: g.title }]} />
        <h1 className="text-3xl font-semibold tracking-tight sm:text-[2.1rem] sm:leading-tight">{g.title}</h1>
        <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium text-[#33413a]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e8e3] bg-white px-2.5 py-1"><RoleIcon className="size-3.5 text-[#245b46]" aria-hidden />{AUDIENCE_LABEL[g.audience]}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e8e3] bg-white px-2.5 py-1"><AppIcon className="size-3.5 text-[#245b46]" aria-hidden />{APP_LABEL[g.app]}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e8e3] bg-white px-2.5 py-1"><ListOrdered className="size-3.5 text-[#245b46]" aria-hidden />{g.steps.length} steps</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e8e3] bg-white px-2.5 py-1"><Clock className="size-3.5 text-[#245b46]" aria-hidden />About {minutes} min</span>
        </div>

        <div className="mt-6 rounded-xl border-l-4 border-[#245b46] bg-[#eef4f0] px-5 py-4" data-testid="help-summary">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#245b46]">In short</p>
          <p className="mt-1 leading-7 text-[#1b2620]">{g.summary}</p>
        </div>

        {video && (
          <section id="video" className="mt-8 scroll-mt-24">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><PlayCircle className="size-5 text-[#245b46]" aria-hidden />Watch the video</h2>
            <div className="aspect-video overflow-hidden rounded-2xl border border-[#e3e8e3] bg-black shadow-sm">
              <iframe src={video} title={`Video: ${g.title}`} className="size-full" loading="lazy" allow="encrypted-media; picture-in-picture" allowFullScreen data-testid="help-video" />
            </div>
          </section>
        )}

        <h2 className="mt-10 text-lg font-semibold">Step by step</h2>
        <ol className="relative mt-5" data-testid="help-steps">
          {g.steps.map((s, n) => (
            <li key={n} id={`step-${n + 1}`} className="relative scroll-mt-24 pb-8 pl-12 last:pb-0">
              {n < g.steps.length - 1 && <span aria-hidden className="absolute left-[15px] top-9 bottom-0 w-0.5 bg-[#dbe6df]" />}
              <span aria-hidden className="absolute left-0 top-0 grid size-8 place-items-center rounded-full bg-[#245b46] text-sm font-semibold text-white ring-4 ring-[#fbfaf7]">{n + 1}</span>
              <p className="pt-1 leading-7 whitespace-pre-line text-[#1b2620]"><span className="sr-only">Step {n + 1}: </span>{s.text}</p>
              {s.image_url && (
                // eslint-disable-next-line @next/next/no-img-element -- screenshots are on Cloudinary, already sized there
                <img src={s.image_url} alt={`Screenshot for step ${n + 1}`} loading="lazy" className="mt-4 w-full rounded-xl border border-[#e3e8e3] shadow-sm" />
              )}
            </li>
          ))}
        </ol>

        <HelpFeedback slug={g.slug} />

        {(prev || next) && (
          <nav aria-label="More in this topic" className="mt-8 grid gap-3 sm:grid-cols-2">
            {prev ? <Link href={`/help/${prev.slug}`} data-testid="help-prev" className="group rounded-xl border border-[#e3e8e3] bg-white p-4 hover:border-[#9fbcad]">
              <span className="flex items-center gap-1 text-xs text-[#6b7a71]"><ArrowLeft className="size-3.5" aria-hidden />Previous</span><span className="mt-1 block font-medium group-hover:text-[#245b46]">{prev.title}</span></Link> : <span />}
            {next && <Link href={`/help/${next.slug}`} data-testid="help-next" className="group rounded-xl border border-[#e3e8e3] bg-white p-4 text-right hover:border-[#9fbcad]">
              <span className="flex items-center justify-end gap-1 text-xs text-[#6b7a71]">Next<ArrowRight className="size-3.5" aria-hidden /></span><span className="mt-1 block font-medium group-hover:text-[#245b46]">{next.title}</span></Link>}
          </nav>
        )}

        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="text-lg font-semibold">Related guides</h2>
            <ul className="mt-4 grid gap-3 md:grid-cols-2">{related.map(r => <li key={r.slug}><GuideCard g={r} /></li>)}</ul>
          </section>
        )}
        <p className="mt-8 text-xs text-[#6b7a71]">Last updated {new Date(g.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
      </article>

      <aside className="sticky top-24 hidden h-fit w-52 shrink-0 xl:block" aria-label="On this page">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7a71]">On this page</p>
        <ul className="mt-3 space-y-1 border-l border-[#e3e8e3] text-sm" data-testid="help-toc">
          {video && <li><a href="#video" className="-ml-px block border-l-2 border-transparent py-1 pl-3 text-[#4c5a52] hover:border-[#9fbcad] hover:text-[#245b46]">Video</a></li>}
          {g.steps.map((s, n) => (
            <li key={n}><a href={`#step-${n + 1}`} className="-ml-px line-clamp-2 border-l-2 border-transparent py-1 pl-3 text-[#4c5a52] hover:border-[#9fbcad] hover:text-[#245b46]">{n + 1}. {s.text}</a></li>
          ))}
          <li><a href="#feedback" className="-ml-px block border-l-2 border-transparent py-1 pl-3 text-[#4c5a52] hover:border-[#9fbcad] hover:text-[#245b46]">Was this helpful?</a></li>
        </ul>
      </aside>
    </div>
  )
}
