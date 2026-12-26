import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AUDIENCE_LABEL, CATEGORY_LABEL, HELP_CATEGORIES } from '@/lib/help/guides'
import { loadGuides } from '@/lib/help/load'
import GuideCard from '../../GuideCard'
import Breadcrumbs from '../../Breadcrumbs'
import { AUDIENCE_ICON, PUBLIC_ROLES, ROLE_BLURB } from '../../icons'

type Role = (typeof PUBLIC_ROLES)[number]
const isRole = (r: string): r is Role => (PUBLIC_ROLES as readonly string[]).includes(r)

export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const { role } = await params
  return { title: isRole(role) ? `Guides for ${AUDIENCE_LABEL[role]}s · WLYL Help Centre` : 'WLYL Help Centre' }
}

export default async function RolePage({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params
  if (!isRole(role)) notFound()
  const guides = (await loadGuides() ?? []).filter(g => g.audience === role)
  const Icon = AUDIENCE_ICON[role]
  return (
    <div data-testid={`help-role-page-${role}`}>
      <Breadcrumbs items={[{ label: `For ${AUDIENCE_LABEL[role]}s` }]} />
      <header className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary text-white"><Icon className="size-6" aria-hidden /></span>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Guides for {AUDIENCE_LABEL[role]}s</h1>
          <p className="mt-1.5 text-muted-foreground">{ROLE_BLURB[role]}</p>
        </div>
      </header>
      {HELP_CATEGORIES.map(c => {
        const list = guides.filter(g => g.category === c)
        return list.length ? (
          <section key={c} className="mt-10">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{CATEGORY_LABEL[c]}</h2>
            <ul className="mt-3 grid gap-3 md:grid-cols-2">{list.map(g => <li key={g.slug}><GuideCard g={g} /></li>)}</ul>
          </section>
        ) : null
      })}
      {!guides.length && <p className="mt-10 rounded-2xl border border-dashed border-border bg-white p-6 text-muted-foreground">No guides here yet.</p>}
    </div>
  )
}
