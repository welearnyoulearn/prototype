import Link from 'next/link'
import { ChevronRight } from 'lucide-react'

export default function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5 text-sm">
      <ol className="flex flex-wrap items-center gap-1 text-muted-foreground">
        <li><Link href="/help" className="hover:text-primary" data-testid="help-back">Help Centre</Link></li>
        {items.map(i => (
          <li key={i.label} className="flex items-center gap-1">
            <ChevronRight className="size-3.5" aria-hidden />
            {i.href ? <Link href={i.href} className="hover:text-primary">{i.label}</Link> : <span aria-current="page" className="text-foreground">{i.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}
