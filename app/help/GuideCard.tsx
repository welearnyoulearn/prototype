import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { APP_LABEL, AUDIENCE_LABEL } from '@/lib/help/guides'
import type { HelpListGuide } from '@/lib/help/load'
import { CATEGORY_ICON } from './icons'

export default function GuideCard({ g }: { g: Pick<HelpListGuide, 'slug' | 'title' | 'summary' | 'audience' | 'app' | 'category' | 'stepCount'> }) {
  const Icon = CATEGORY_ICON[g.category]
  return (
    <Link href={`/help/${g.slug}`} data-testid={`help-guide-${g.slug}`}
      className="group flex h-full gap-3.5 rounded-2xl border border-border bg-white p-4 transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_8px_24px_-12px_rgb(29_74_57/0.35)]">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-primary"><Icon className="size-4.5" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2 font-semibold leading-snug text-foreground">{g.title}<ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden /></span>
        <span className="mt-1 line-clamp-2 block text-sm leading-relaxed text-muted-foreground">{g.summary}</span>
        <span className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-medium">
          <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{AUDIENCE_LABEL[g.audience]}</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{APP_LABEL[g.app]}</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{g.stepCount} steps</span>
        </span>
      </span>
    </Link>
  )
}
