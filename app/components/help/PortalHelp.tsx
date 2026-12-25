'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ArrowRight, BookOpen, ExternalLink, LifeBuoy, Mail, MessageCircle, Phone, Search, Sparkles, Ticket } from 'lucide-react'
import { CATEGORY_LABEL, HELP_CATEGORIES, searchGuides } from '@/lib/help/guides'
import type { HelpGuide, HelpListGuide } from '@/lib/help/load'
import { CATEGORY_ICON, type PUBLIC_ROLES } from '@/app/help/icons'
import GuideBody from '@/app/help/GuideBody'
import HelpFeedback from '@/app/help/[slug]/HelpFeedback'
import HelpChat, { type ChatTurn } from './HelpChat'
import HelpTickets from './HelpTickets'
import Infi from '@/app/student/components/Infi'
import { Sticker, type StickerName } from '@/app/student/components/stickers'

type Role = (typeof PUBLIC_ROLES)[number]
type Home = { guides: HelpListGuide[]; contact: { email: string; phone: string } }
type View = 'guides' | 'chat' | 'tickets'
const VIEWS: { key: View; label: string; icon: typeof BookOpen }[] = [
  { key: 'guides', label: 'Guides', icon: BookOpen }, { key: 'chat', label: 'Ask WLYL', icon: MessageCircle }, { key: 'tickets', label: 'My tickets', icon: Ticket },
]

const SUGGESTIONS: Record<Role, string[]> = {
  'school-admin': ['add students from Excel', 'set up fees', 'release exam results'],
  teacher: ['mark attendance', 'enter exam marks', 'forgot password'],
  parent: ['pay fees', 'see attendance', 'parent app setup'],
  student: ['daily quiz', 'ask my teacher', 'play games'],
}

// Students see a sticker where the other portals show the category's line icon.
const CATEGORY_STICKER: Record<HelpListGuide['category'], StickerName> = {
  'getting-started': 'rocket', 'people-classes': 'bust-in-silhouette', attendance: 'calendar', fees: 'memo',
  exams: 'sports-medal', communication: 'megaphone', learning: 'light-bulb',
}

const card = 'rounded-xl border border-[var(--look-line,#e3e8e3)] bg-white'

/** The "WLYL Help" tab in each portal (#590): that role's guides, a help chat that answers from them, and
 *  support tickets to the WLYL team. The view and open guide live in the URL (`view`, `guide`), so Back works. */
export default function PortalHelp({ role }: { role: Role }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const slug = params.get('tab') === 'help' ? params.get('guide') : null
  const view = VIEWS.find(v => v.key === params.get('view'))?.key ?? 'guides'

  const [home, setHome] = useState<Home | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  // The chat lives here so it survives a look at a guide, and goes with the ticket when it did not help.
  const [chat, setChat] = useState<ChatTurn[]>([])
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

  // Same report as /help: a search the person paused on, so the team sees what is missing.
  useEffect(() => {
    if (query.length < 2 || !home) return
    const t = setTimeout(() => {
      fetch('/api/help/search-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: query, results: results.length }) }).catch(() => {})
    }, 1500)
    return () => clearTimeout(t)
  }, [query, results.length, home])

  useEffect(() => { if (slug) top.current?.scrollIntoView({ block: 'start' }) }, [slug])

  function nav(to: { guide?: string; view?: View; ticket?: string }) {
    const p = new URLSearchParams(Array.from(params.entries()))
    p.set('tab', 'help')
    for (const k of ['guide', 'view', 'ticket'] as const) {
      const v = to[k]
      if (v) p.set(k, v)
      else p.delete(k)
    }
    router.push(`${pathname}?${p.toString()}`, { scroll: false })
  }
  // Back from a guide returns to where it was opened, the list or the chat.
  const go = (next: string | null) => nav({ guide: next ?? undefined, view: view === 'guides' ? undefined : view })

  const ask = useCallback(async (question: string) => {
    const id = Date.now()
    const previous = chat.at(-1)?.q
    setChat(c => [...c, { id, q: question, loading: true, answer: null, steps: null, support: null, guides: [], failed: false }])
    const d = await fetch('/api/help/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: question, role, previous }) })
      .then(r => (r.ok ? r.json() as Promise<Partial<ChatTurn>> : null)).catch(() => null)
    setChat(c => c.map(t => t.id === id ? { ...t, loading: false, failed: !d, answer: d?.answer ?? null, steps: d?.steps ?? null, support: d?.support ?? null, guides: d?.guides ?? [] } : t))
  }, [chat, role])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (query.length < 3) return
    void ask(query)
    nav({ view: 'chat' })
  }

  return (
    <div ref={top} className={`mx-auto w-full max-w-4xl scroll-mt-24 text-[var(--look-ink,#1b2620)] ${role === 'student' ? 'sb-skin' : ''}`} data-testid={`portal-help-${role}`}>
      {!slug && (
        <div role="tablist" aria-label="Help" className="mb-5 grid grid-cols-3 gap-1 rounded-xl border border-[var(--look-line,#e3e8e3)] bg-white p-1">
          {VIEWS.map(v => (
            <button key={v.key} type="button" role="tab" aria-selected={view === v.key} onClick={() => nav({ view: v.key === 'guides' ? undefined : v.key })} data-testid={`portal-help-view-${v.key}`}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold ${view === v.key ? 'bg-[var(--look-action,#245b46)] text-white' : 'text-[var(--look-ink,#34443b)] hover:bg-[var(--look-wash,#eef4f0)]'}`}>
              <v.icon className="size-4 shrink-0" aria-hidden />{v.label}
            </button>
          ))}
        </div>
      )}
      {slug ? <Guide key={slug} slug={slug} onBack={() => go(null)} />
        : view === 'chat' ? <HelpChat role={role} turns={chat} onAsk={ask} onOpenGuide={go} onTicket={() => nav({ view: 'tickets', ticket: 'new' })} suggestions={SUGGESTIONS[role]} />
        : view === 'tickets' ? <HelpTickets role={role} open={params.get('ticket')} onOpen={t => nav({ view: 'tickets', ticket: t ?? undefined })} chat={chat} />
        : (
        <>
          <section className="relative rounded-2xl bg-[var(--look-action-strong,#1d4a39)] px-5 py-7 text-white sm:px-8">
            {role === 'student' && <Infi mood="wave" className="absolute -top-11 right-3 size-20 sm:-top-3 sm:right-10 sm:size-27" />}
            <p className="flex items-center gap-2 text-sm font-semibold text-[var(--look-on-action,#a9d8c0)]"><LifeBuoy className="size-4" aria-hidden />WLYL Help</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight !text-white sm:text-3xl">How can we help you?</h1>
            <form onSubmit={submit} role="search" className="mt-5 flex gap-2 rounded-xl bg-white p-1.5">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">Search help</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-[var(--look-text,#6b7a71)]" aria-hidden />
                <input type="search" value={q} onChange={e => setQ(e.target.value)} maxLength={120} placeholder="What do you want to do?" data-testid="portal-help-search"
                  className="h-11 w-full rounded-lg !border-0 !bg-transparent !shadow-none pl-10 pr-2 text-base text-[var(--look-ink,#1b2620)] outline-none placeholder:text-[var(--look-text,#6b7a71)]" />
              </label>
              <button type="submit" disabled={query.length < 3} data-testid="portal-help-ask"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--look-action,#245b46)] px-4 text-sm font-semibold text-white hover:bg-[var(--look-action-strong,#1d4a39)] disabled:opacity-60">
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

          {failed ? (
            <div className={`${card} mt-6 p-5`} role="alert">
              <p>Help could not load right now.</p>
              <button type="button" onClick={load} data-testid="portal-help-retry" className="mt-2 font-semibold text-[var(--look-action,#245b46)] underline">Try again</button>
            </div>
          ) : !home ? (
            <div className="mt-6 grid gap-3 sm:grid-cols-2" role="status" aria-label="Loading help">{[1, 2, 3, 4].map(i => <div key={i} className="h-24 animate-pulse rounded-xl bg-[var(--look-wash,#e9eeea)]" />)}</div>
          ) : query ? (
            <section className="mt-6" aria-live="polite">
              <h2 className="text-lg font-semibold">{results.length ? `${results.length} guide${results.length > 1 ? 's' : ''} found` : 'No guides found'}</h2>
              {results.length ? <Cards guides={results} stickers={role === 'student'} onOpen={go} testId="portal-help-results" />
                : <p className={`${card} mt-3 p-5`} data-testid="portal-help-no-results">No guide matches that yet. Try other words, press Ask AI, or raise a ticket.</p>}
            </section>
          ) : HELP_CATEGORIES.map(c => {
            const list = guides.filter(g => g.category === c)
            return list.length > 0 && (
              <section key={c} className="mt-7">
                <h2 className="text-lg font-semibold">{CATEGORY_LABEL[c]}</h2>
                <Cards guides={list} stickers={role === 'student'} onOpen={go} />
              </section>
            )
          })}
        </>
      )}

      {home && (
        <footer className={`${card} mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 p-5 text-sm`} data-testid="portal-help-contact">
          <p className="mr-auto"><b className="block text-base">Still stuck?</b>Raise a ticket and the WLYL team will help you.</p>
          <button type="button" onClick={() => nav({ view: 'tickets', ticket: 'new' })} data-testid="portal-help-raise-ticket" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--look-action,#245b46)] px-4 font-semibold text-white hover:bg-[var(--look-action-strong,#1d4a39)]"><Ticket className="size-4" aria-hidden />Raise a ticket</button>
          <a href={`mailto:${home.contact.email}`} className="inline-flex items-center gap-1.5 text-[var(--look-action,#245b46)] hover:underline" data-testid="portal-help-email"><Mail className="size-4" aria-hidden />{home.contact.email}</a>
          <a href={`tel:${home.contact.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1.5 text-[var(--look-action,#245b46)] hover:underline" data-testid="portal-help-phone"><Phone className="size-4" aria-hidden />{home.contact.phone}</a>
          <a href="/help" target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-[var(--look-action,#245b46)] hover:underline" data-testid="portal-help-full"><ExternalLink className="size-4" aria-hidden />All WLYL guides</a>
        </footer>
      )}
    </div>
  )
}

function Cards({ guides, stickers, onOpen, testId }: { guides: HelpListGuide[]; stickers: boolean; onOpen: (slug: string) => void; testId?: string }) {
  return (
    <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid={testId}>
      {guides.map(g => {
        const Icon = CATEGORY_ICON[g.category]
        return (
          <li key={g.slug}>
            <button type="button" onClick={() => onOpen(g.slug)} data-testid={`portal-help-guide-${g.slug}`}
              className={`${card} flex h-full w-full gap-3 p-4 text-left hover:border-[var(--look-line-active,#9fbcad)] hover:bg-[var(--look-wash,#f7faf8)]`}>
              {stickers ? <Sticker name={CATEGORY_STICKER[g.category]} size="md" tilt={-6} /> : <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--look-wash,#eef4f0)] text-[var(--look-action,#245b46)]"><Icon className="size-4.5" aria-hidden /></span>}
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{g.title}</span>
                <span className="mt-1 line-clamp-2 block text-sm leading-relaxed text-[var(--look-text,#5d6b63)]">{g.summary}</span>
              </span>
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-[var(--look-text,#6b7a71)]" aria-hidden />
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
      <button type="button" onClick={onBack} data-testid="portal-help-back" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[var(--look-action,#245b46)] hover:underline"><ArrowLeft className="size-4" aria-hidden />All guides</button>
      {guide === null ? <div className="h-64 animate-pulse rounded-xl bg-[var(--look-wash,#e9eeea)]" role="status" aria-label="Loading guide" />
        : guide === 'missing' ? <p role="alert">This guide could not be opened. Go back and choose another one.</p>
        : <><h1 className="text-2xl font-semibold tracking-tight">{guide.title}</h1><GuideBody guide={guide} /><HelpFeedback slug={guide.slug} /></>}
    </article>
  )
}
