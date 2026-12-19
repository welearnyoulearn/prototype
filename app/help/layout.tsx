import type { ReactNode } from 'react'
import Link from 'next/link'
import { legalInfo } from '@/lib/legalInfo'

// Help Centre (#590): public, no login. Guides are read from the database on every request.
export const dynamic = 'force-dynamic'

export default function HelpLayout({ children }: { children: ReactNode }) {
  const info = legalInfo()
  return (
    <div className="min-h-screen bg-[#f7f5f0] text-[#202a25]">
      <header className="border-b border-[#dce2db] bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4">
          <Link href="/" className="text-base font-semibold tracking-tight" data-testid="help-home-link">{info.brand}</Link>
          <Link href="/help" className="text-sm font-medium text-[#245b46]" data-testid="help-centre-link">Help Centre</Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8 sm:py-10">{children}</main>
      <footer className="border-t border-[#dce2db] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-6 text-sm text-[#626e66]">
          Still stuck? Email <a className="underline" href={`mailto:${info.email}`}>{info.email}</a> · {info.phone}
        </div>
      </footer>
    </div>
  )
}
