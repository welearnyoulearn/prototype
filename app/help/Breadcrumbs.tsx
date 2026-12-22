import Link from 'next/link'
import { ChevronRight } from 'lucide-react'

export default function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5 text-sm">
      <ol className="flex flex-wrap items-center gap-1 text-[#6b7a71]">
        <li><Link href="/help" className="hover:text-[#245b46]" data-testid="help-back">Help Centre</Link></li>
        {items.map(i => (
          <li key={i.label} className="flex items-center gap-1">
            <ChevronRight className="size-3.5" aria-hidden />
            {i.href ? <Link href={i.href} className="hover:text-[#245b46]">{i.label}</Link> : <span aria-current="page" className="text-[#33413a]">{i.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}
