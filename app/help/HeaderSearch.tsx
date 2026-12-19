'use client'

import { usePathname, useRouter } from 'next/navigation'
import { Search } from 'lucide-react'

// The compact search in the header of every guide page; it opens the Help Centre home with the words typed.
// On the home page itself the big search box is used, so this one is hidden there.
export default function HeaderSearch() {
  const router = useRouter()
  if (usePathname() === '/help') return <div className="flex-1" />
  return (
    <form role="search" className="relative mx-auto w-full max-w-md flex-1" onSubmit={e => {
      e.preventDefault()
      const q = String(new FormData(e.currentTarget).get('q') ?? '').trim()
      router.push(q ? `/help?q=${encodeURIComponent(q)}` : '/help')
    }}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6b7a71]" aria-hidden />
      <input name="q" type="search" maxLength={120} placeholder="Search guides…" aria-label="Search guides" data-testid="help-header-search"
        className="h-9 w-full rounded-lg border border-[#dfe5df] bg-[#f6f7f4] pl-9 pr-3 text-sm outline-none focus:border-[#245b46] focus:bg-white focus:ring-2 focus:ring-[#245b46]/15" />
    </form>
  )
}
