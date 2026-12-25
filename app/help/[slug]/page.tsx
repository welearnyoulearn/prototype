import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight, Clock, Globe, ListOrdered, Smartphone } from 'lucide-react'
import { APP_LABEL, AUDIENCE_LABEL, CATEGORY_LABEL, youtubeEmbedUrl } from '@/lib/help/guides'
import { loadGuide, loadGuides } from '@/lib/help/load'
import Breadcrumbs from '../Breadcrumbs'
import GuideBody from '../GuideBody'
import GuideCard from '../GuideCard'
import { AUDIENCE_ICON } from '../icons'
import HelpFeedback from './HelpFeedback'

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
        <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium text-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1"><RoleIcon className="size-3.5 text-primary" aria-hidden />{AUDIENCE_LABEL[g.audience]}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1"><AppIcon className="size-3.5 text-primary" aria-hidden />{APP_LABEL[g.app]}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1"><ListOrdered className="size-3.5 text-primary" aria-hidden />{g.steps.length} steps</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1"><Clock className="size-3.5 text-primary" aria-hidden />About {minutes} min</span>
        </div>

        <GuideBody guide={g} />

        <HelpFeedback slug={g.slug} />

        {(prev || next) && (
          <nav aria-label="More in this topic" className="mt-8 grid gap-3 sm:grid-cols-2">
            {prev ? <Link href={`/help/${prev.slug}`} data-testid="help-prev" className="group rounded-2xl border border-border bg-white p-4 hover:border-primary/40 shadow-xs">
              <span className="flex items-center gap-1 text-xs text-muted-foreground"><ArrowLeft className="size-3.5" aria-hidden />Previous</span><span className="mt-1 block font-medium group-hover:text-primary">{prev.title}</span></Link> : <span />}
            {next && <Link href={`/help/${next.slug}`} data-testid="help-next" className="group rounded-2xl border border-border bg-white p-4 text-right hover:border-primary/40 shadow-xs">
              <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">Next<ArrowRight className="size-3.5" aria-hidden /></span><span className="mt-1 block font-medium group-hover:text-primary">{next.title}</span></Link>}
          </nav>
        )}

        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="text-lg font-semibold">Related guides</h2>
            <ul className="mt-4 grid gap-3 md:grid-cols-2">{related.map(r => <li key={r.slug}><GuideCard g={r} /></li>)}</ul>
          </section>
        )}
        <p className="mt-8 text-xs text-muted-foreground">Last updated {new Date(g.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
      </article>

      <aside className="sticky top-24 hidden h-fit w-52 shrink-0 xl:block" aria-label="On this page">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">On this page</p>
        <ul className="mt-3 space-y-1 border-l border-border text-sm" data-testid="help-toc">
          {video && <li><a href="#video" className="-ml-px block border-l-2 border-transparent py-1 pl-3 text-muted-foreground hover:border-primary/40 hover:text-primary">Video</a></li>}
          {g.steps.map((s, n) => (
            <li key={n}><a href={`#step-${n + 1}`} className="-ml-px line-clamp-2 border-l-2 border-transparent py-1 pl-3 text-muted-foreground hover:border-primary/40 hover:text-primary">{n + 1}. {s.text}</a></li>
          ))}
          <li><a href="#feedback" className="-ml-px block border-l-2 border-transparent py-1 pl-3 text-muted-foreground hover:border-primary/40 hover:text-primary">Was this helpful?</a></li>
        </ul>
      </aside>
    </div>
  )
}
