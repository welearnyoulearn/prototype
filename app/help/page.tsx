import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { AUDIENCE_LABEL, CATEGORY_BLURB, CATEGORY_LABEL, HELP_CATEGORIES } from '@/lib/help/guides'
import { loadGuides } from '@/lib/help/load'
import HelpSearch from './HelpSearch'
import GuideCard from './GuideCard'
import { AUDIENCE_ICON, CATEGORY_ICON, PUBLIC_ROLES, ROLE_BLURB } from './icons'

export const metadata: Metadata = { title: 'Help Centre · WeLearnYouLearn', description: 'Step-by-step guides for school admins, teachers, parents and students.' }

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const guides = await loadGuides()
  const q = (await searchParams).q
  if (!guides) return <p className="rounded-2xl border border-destructive/30 bg-white p-5 shadow-xs" role="alert">The Help Centre could not load right now. Please refresh in a minute.</p>
  const pub = guides.filter(g => g.audience !== 'platform-admin')
  const popular = [...pub].sort((a, b) => b.views - a.views).slice(0, 6)

  return (
    <HelpSearch guides={guides} initialQ={typeof q === 'string' ? q.slice(0, 120) : ''}>
      <section className="mt-10" aria-labelledby="roles">
        <h2 id="roles" className="text-xl font-semibold tracking-tight">Find guides for your role</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {PUBLIC_ROLES.map(r => {
            const Icon = AUDIENCE_ICON[r]
            const n = pub.filter(g => g.audience === r).length
            return (
              <Link key={r} href={`/help/for/${r}`} data-testid={`help-role-${r}`}
                className="group rounded-2xl border border-border bg-white p-5 transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_8px_24px_-12px_rgb(29_74_57/0.35)]">
                <span className="grid size-11 place-items-center rounded-xl bg-primary text-white"><Icon className="size-5" aria-hidden /></span>
                <span className="mt-4 block font-semibold">{AUDIENCE_LABEL[r]}</span>
                <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{ROLE_BLURB[r]}</span>
                <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">{n} guide{n === 1 ? '' : 's'}<ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" aria-hidden /></span>
              </Link>
            )
          })}
        </div>
      </section>

      <section className="mt-12" aria-labelledby="popular">
        <h2 id="popular" className="text-xl font-semibold tracking-tight">Popular guides</h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-2" data-testid="help-popular">{popular.map(g => <li key={g.slug}><GuideCard g={g} /></li>)}</ul>
      </section>

      <section className="mt-12" aria-labelledby="topics">
        <h2 id="topics" className="text-xl font-semibold tracking-tight">Browse by topic</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {HELP_CATEGORIES.map(c => {
            const list = pub.filter(g => g.category === c)
            if (!list.length) return null
            const Icon = CATEGORY_ICON[c]
            return (
              <div key={c} className="rounded-2xl border border-border bg-white p-5" data-testid={`help-topic-${c}`}>
                <div className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-lg bg-muted text-primary"><Icon className="size-4.5" aria-hidden /></span>
                  <div><h3 className="font-semibold leading-tight">{CATEGORY_LABEL[c]}</h3><p className="text-xs text-muted-foreground">{CATEGORY_BLURB[c]}</p></div>
                </div>
                <ul className="mt-4 space-y-1.5 text-sm">
                  {list.slice(0, 5).map(g => <li key={g.slug}><Link href={`/help/${g.slug}`} className="text-foreground hover:text-primary hover:underline">{g.title}</Link></li>)}
                  {list.length > 5 && <li className="text-xs text-muted-foreground">+ {list.length - 5} more in the sidebar</li>}
                </ul>
              </div>
            )
          })}
        </div>
      </section>
    </HelpSearch>
  )
}
