'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BookOpen, Menu, X } from 'lucide-react'
import { CATEGORY_LABEL, HELP_CATEGORIES } from '@/lib/help/guides'
import type { HelpListGuide } from '@/lib/help/load'
import { CATEGORY_ICON } from './icons'

type NavGuide = Pick<HelpListGuide, 'slug' | 'title' | 'category' | 'audience'>

function Nav({ guides, path }: { guides: NavGuide[]; path: string }) {
  return (
    <nav aria-label="Help topics" className="space-y-6 text-sm">
      <Link href="/help" data-testid="help-nav-home" aria-current={path === '/help' ? 'page' : undefined}
        className={`flex items-center gap-2 rounded-lg px-2.5 py-2 font-medium ${path === '/help' ? 'bg-[#e6efe9] text-[#1d4a39]' : 'text-[#33413a] hover:bg-[#eef2ee]'}`}>
        <BookOpen className="size-4" aria-hidden />Help Centre home
      </Link>
      {HELP_CATEGORIES.map(c => {
        const list = guides.filter(g => g.category === c && g.audience !== 'platform-admin')
        if (!list.length) return null
        const Icon = CATEGORY_ICON[c]
        return (
          <div key={c}>
            <p className="mb-1.5 flex items-center gap-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#6b7a71]"><Icon className="size-3.5" aria-hidden />{CATEGORY_LABEL[c]}</p>
            <ul className="space-y-0.5 border-l border-[#dfe5df] ml-4">
              {list.map(g => {
                const active = path === `/help/${g.slug}`
                return (
                  <li key={g.slug}>
                    <Link href={`/help/${g.slug}`} aria-current={active ? 'page' : undefined} data-testid={`help-nav-${g.slug}`}
                      className={`-ml-px block border-l-2 py-1.5 pl-3 pr-2 leading-snug ${active ? 'border-[#245b46] font-medium text-[#1d4a39]' : 'border-transparent text-[#4c5a52] hover:border-[#b9c8bd] hover:text-[#1d4a39]'}`}>
                      {g.title}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

export default function HelpSidebar({ guides }: { guides: NavGuide[] }) {
  const path = usePathname() ?? '/help'
  const [open, setOpen] = useState(false)
  const aside = useRef<HTMLElement>(null)
  // Keep the open guide in view in a long sidebar.
  useEffect(() => { aside.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }) }, [path])

  return (
    <>
      <aside ref={aside} className="sticky top-16 hidden h-[calc(100vh-4rem)] w-64 shrink-0 overflow-y-auto border-r border-[#e3e8e3] py-8 pr-4 lg:block">
        <Nav guides={guides} path={path} />
      </aside>
      <button type="button" onClick={() => setOpen(true)} data-testid="help-nav-open"
        className="fixed bottom-5 left-5 z-30 inline-flex items-center gap-2 rounded-full bg-[#1d4a39] px-4 py-2.5 text-sm font-medium text-white shadow-lg lg:hidden">
        <Menu className="size-4" aria-hidden />Browse topics
      </button>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Help topics">
          <button type="button" className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} aria-label="Close topics" data-testid="help-nav-backdrop" />
          <div className="absolute inset-y-0 left-0 w-[85%] max-w-sm overflow-y-auto bg-[#fbfaf7] p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-semibold">Browse topics</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close topics" data-testid="help-nav-close" className="rounded-md p-1.5 hover:bg-[#eef2ee]"><X className="size-5" aria-hidden /></button>
            </div>
            {/* A tap on any link inside closes the drawer. */}
            <div onClick={e => { if ((e.target as HTMLElement).closest('a')) setOpen(false) }}><Nav guides={guides} path={path} /></div>
          </div>
        </div>
      )}
    </>
  )
}
