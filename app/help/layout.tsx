import type { ReactNode } from 'react'
import Link from 'next/link'
import { LifeBuoy, Mail, Phone } from 'lucide-react'
import { legalInfo } from '@/lib/legalInfo'
import { loadGuides } from '@/lib/help/load'
import HelpSidebar from './HelpSidebar'
import HeaderSearch from './HeaderSearch'

// Help Centre (#590): public wiki, no login. Guides are read from the database on every request.
export const dynamic = 'force-dynamic'

export default async function HelpLayout({ children }: { children: ReactNode }) {
  const info = legalInfo()
  const guides = (await loadGuides()) ?? []
  return (
    <div className="min-h-screen bg-[#fbfaf7] text-[#1b2620]">
      <header className="sticky top-0 z-20 h-16 border-b border-[#e3e8e3] bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-full max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Link href="/help" className="flex shrink-0 items-center gap-2.5" data-testid="help-centre-link">
            <span className="grid size-8 place-items-center rounded-lg bg-[#245b46] text-white shadow-sm"><LifeBuoy className="size-4.5" aria-hidden /></span>
            <span className="leading-tight"><b className="block text-sm font-semibold tracking-tight">{info.brand}</b><span className="block text-xs text-[#6b7a71]">Help Centre</span></span>
          </Link>
          <HeaderSearch />
          <Link href="/" className="hidden shrink-0 text-sm font-medium text-[#245b46] hover:underline sm:block" data-testid="help-home-link">Go to {info.brand} →</Link>
        </div>
      </header>
      <div className="mx-auto flex max-w-7xl gap-8 px-4 sm:px-6">
        <HelpSidebar guides={guides.map(({ slug, title, category, audience }) => ({ slug, title, category, audience }))} />
        <main className="min-w-0 flex-1 py-8 pb-24 lg:py-10">{children}</main>
      </div>
      <footer className="border-t border-[#e3e8e3] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-[#5d6b63] sm:px-6">
          <p><b className="font-semibold text-[#1b2620]">Still stuck?</b> Our team replies within one working day.</p>
          <p className="flex flex-wrap gap-4">
            <a className="inline-flex items-center gap-1.5 hover:text-[#245b46]" href={`mailto:${info.email}`} data-testid="help-contact-email"><Mail className="size-4" aria-hidden />{info.email}</a>
            <span className="inline-flex items-center gap-1.5"><Phone className="size-4" aria-hidden />{info.phone}</span>
          </p>
        </div>
      </footer>
    </div>
  )
}
