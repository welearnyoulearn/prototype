'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ArrowRight, ExternalLink, LifeBuoy, Mail, Phone, Search, Sparkles } from 'lucide-react'
import { CATEGORY_LABEL, HELP_CATEGORIES, searchGuides } from '@/lib/help/guides'
import type { HelpGuide, HelpListGuide } from '@/lib/help/load'
import { CATEGORY_ICON, type PUBLIC_ROLES } from '@/app/help/icons'
import GuideBody from '@/app/help/GuideBody'
import HelpFeedback from '@/app/help/[slug]/HelpFeedback'

type Role = (typeof PUBLIC_ROLES)[number]
type Home = { guides: HelpListGuide[]; contact: { email: string; phone: string } }
type Answer = { q: string; text: string | null; loading: boolean }

const SUGGESTIONS: Record<Role, string[]> = {
  'school-admin': ['add students from Excel', 'set up fees', 'release exam results'],
  teacher: ['mark attendance', 'enter exam marks', 'forgot password'],
  parent: ['pay fees', 'see attendance', 'parent app setup'],
  student: ['daily quiz', 'ask my teacher', 'play games'],
}

const card = 'rounded-xl border border-[#e3e8e3] bg-white'

/** The "WLYL Help" tab in each portal (#590): that role's guides, search and Ask, without leaving the portal.
 *  The open guide lives in the URL (`guide`), so the browser/phone Back button returns to the list. */
export default function PortalHelp({ role }: { role: Role }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const slug = params.get('tab') === 'help' ? params.get('guide') : null

  const [home, setHome] = useState<Home | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const top = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    fetch(`/api/help/guides?role=${role}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((d: Home) => { setHome(d); setFailed(false) })
      .catch(() => setFailed(true))
  }, [role])
  useEffect(load, [load])

  const guides = useMemo(() => home?.guides ?? [], [home])
  const query = q.trim()
  const results = useMemo(() => searchGuides(guides, query, 12), [guides, query])
  const shownAnswer = answer && answer.q === query ? answer : null

  // Same report as /help: a search the person paused on, so the team sees what is missing.
  useEffect(() => {
    if (query.length < 2 || !home) return
    const t = setTimeout(() => {
      fetch('/api/help/search-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: query, results: results.length }) }).catch(() => {})
    }, 1500)
    return () => clearTimeout(t)
  }, [query, results.length, home])

  useEffect(() => { if (slug) top.current?.scrollIntoView({ block: 'start' }) }, [slug])

  function go(next: string | null) {
    const p = new URLSearchParams(Array.from(params.entries()))
    p.set('tab', 'help')
    if (next) p.set('guide', next)
    else p.delete('guide')
    router.push(`${pathname}?${p.toString()}`, { scroll: false })
  }

  async function ask(e: React.FormEvent) {
    e.preventDefault()
    if (query.length < 3) return
    setAnswer({ q: query, text: null, loading: true })
    const text = await fetch('/api/help/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: query, role }) })
      .then(r => (r.ok ? r.json() : null))
      .then((d: { answer?: string | null } | null) => d?.answer ?? null)
      .catch(() => null)
    setAnswer({ q: query, text, loading: false })
  }

  return (
    <div ref={top} className="mx-auto w-full max-w-4xl scroll-mt-24 text-[#1b2620]" data-testid={`portal-help-${role}`}>
      {slug ? <Guide key={slug} slug={slug} onBack={() => go(null)} /> : (
        <>
          <section className="rounded-2xl bg-[#1d4a39] px-5 py-7 text-white sm:px-8">
            <p className="flex items-center gap-2 text-sm font-semibold text-[#a9d8c0]"><LifeBuoy className="size-4" aria-hidden />WLYL Help</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight !text-white sm:text-3xl">How can we help you?</h1>
            <form onSubmit={ask} role="search" className="mt-5 flex gap-2 rounded-xl bg-white p-1.5">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">Search help</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-[#6b7a71]" aria-hidden />
                <input type="search" value={q} onChange={e => setQ(e.target.value)} maxLength={120} placeholder="What do you want to do?" data-testid="portal-help-search"
                  className="h-11 w-full rounded-lg !border-0 !bg-transparent !shadow-none pl-10 pr-2 text-base text-[#1b2620] outline-none placeholder:text-[#6b7a71]" />
              </label>
              <button type="submit" disabled={query.length < 3 || shownAnswer?.loading} data-testid="portal-help-ask"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#245b46] px-4 text-sm font-semibold text-white hover:bg-[#1d4a39] disabled:opacity-60">
                <Sparkles className="size-4" aria-hidden />Ask AI
              </button>
            </form>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-white/75">Try:</span>
              {SUGGESTIONS[role].map(s => (
                <button key={s} type="button" onClick={() => setQ(s)} data-testid={`portal-help-try-${s.replace(/\s+/g, '-')}`}
                  className="min-h-8 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-white hover:bg-white/20">{s}</button>
              ))}
            </div>
          </section>

          {shownAnswer && (
            <section className={`${card} mt-5 p-5`} aria-live="polite" data-testid="portal-help-answer">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[#245b46]"><Sparkles className="size-4" aria-hidden />AI answer from our guides</p>
              {shownAnswer.loading ? <p className="animate-pulse text-[#5d6b63]">Looking in our guides…</p>
                : shownAnswer.text ? <><p className="whitespace-pre-line leading-7">{shownAnswer.text}</p><p className="mt-3 text-sm text-[#5d6b63]">AI answers can be wrong. The guides below have the exact steps.</p></>
                : <p>We could not write a short answer for that. {results.length ? 'These guides are the closest match.' : 'Try other words, or contact us below.'}</p>}
            </section>
          )}

          {failed ? (
            <div className={`${card} mt-6 p-5`} role="alert">
              <p>Help could not load right now.</p>
              <button type="button" onClick={load} data-testid="portal-help-retry" className="mt-2 font-semibold text-[#245b46] underline">Try again</button>
            </div>
          ) : !home ? (
            <div className="mt-6 grid gap-3 sm:grid-cols-2" role="status" aria-label="Loading help">{[1, 2, 3, 4].map(i => <div key={i} className="h-24 animate-pulse rounded-xl bg-[#e9eeea]" />)}</div>
          ) : query ? (
            <section className="mt-6" aria-live="polite">
              <h2 className="text-lg font-semibold">{results.length ? `${results.length} guide${results.length > 1 ? 's' : ''} found` : 'No guides found'}</h2>
              {results.length ? <Cards guides={results} onOpen={go} testId="portal-help-results" />
                : <p className={`${card} mt-3 p-5`} data-testid="portal-help-no-results">No guide matches that yet. Try other words, or contact us below.</p>}
            </section>
          ) : HELP_CATEGORIES.map(c => {
            const list = guides.filter(g => g.category === c)
            return list.length > 0 && (
              <section key={c} className="mt-7">
                <h2 className="text-lg font-semibold">{CATEGORY_LABEL[c]}</h2>
                <Cards guides={list} onOpen={go} />
              </section>
            )
          })}
        </>
      )}

      {home && (
        <footer className={`${card} mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 p-5 text-sm`} data-testid="portal-help-contact">
          <p className="mr-auto"><b className="block text-base">Still stuck?</b>Contact the WLYL team.</p>
          <a href={`mailto:${home.contact.email}`} className="inline-flex items-center gap-1.5 text-[#245b46] hover:underline" data-testid="portal-help-email"><Mail className="size-4" aria-hidden />{home.contact.email}</a>
          <a href={`tel:${home.contact.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1.5 text-[#245b46] hover:underline" data-testid="portal-help-phone"><Phone className="size-4" aria-hidden />{home.contact.phone}</a>
          <a href="/help" target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-[#245b46] hover:underline" data-testid="portal-help-full"><ExternalLink className="size-4" aria-hidden />All WLYL guides</a>
        </footer>
      )}
    </div>
  )
}

function Cards({ guides, onOpen, testId }: { guides: HelpListGuide[]; onOpen: (slug: string) => void; testId?: string }) {
  return (
    <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid={testId}>
      {guides.map(g => {
        const Icon = CATEGORY_ICON[g.category]
        return (
          <li key={g.slug}>
            <button type="button" onClick={() => onOpen(g.slug)} data-testid={`portal-help-guide-${g.slug}`}
              className={`${card} flex h-full w-full gap-3 p-4 text-left hover:border-[#9fbcad] hover:bg-[#f7faf8]`}>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#eef4f0] text-[#245b46]"><Icon className="size-4.5" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{g.title}</span>
                <span className="mt-1 line-clamp-2 block text-sm leading-relaxed text-[#5d6b63]">{g.summary}</span>
              </span>
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-[#6b7a71]" aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Guide({ slug, onBack }: { slug: string; onBack: () => void }) {
  const [guide, setGuide] = useState<HelpGuide | 'missing' | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/api/help/guides/${encodeURIComponent(slug)}`)
      .then(r => (r.ok ? r.json() : null))
      .then((d: { guide: HelpGuide } | null) => { if (live) setGuide(d?.guide ?? 'missing') })
      .catch(() => { if (live) setGuide('missing') })
    return () => { live = false }
  }, [slug])

  return (
    <article className={`${card} p-5 sm:p-8`} data-testid="portal-help-guide">
      <button type="button" onClick={onBack} data-testid="portal-help-back" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[#245b46] hover:underline"><ArrowLeft className="size-4" aria-hidden />All guides</button>
      {guide === null ? <div className="h-64 animate-pulse rounded-xl bg-[#e9eeea]" role="status" aria-label="Loading guide" />
        : guide === 'missing' ? <p role="alert">This guide could not be opened. Go back and choose another one.</p>
        : <><h1 className="text-2xl font-semibold tracking-tight">{guide.title}</h1><GuideBody guide={guide} /><HelpFeedback slug={guide.slug} /></>}
    </article>
  )
}
