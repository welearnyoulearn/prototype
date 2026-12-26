'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Search, Sparkles } from 'lucide-react'
import { searchGuides } from '@/lib/help/guides'
import type { HelpListGuide } from '@/lib/help/load'
import GuideCard from './GuideCard'

type AskState = { q: string; state: 'loading' | 'done'; answer: string | null; guides: { slug: string; title: string }[] }
const SUGGESTIONS = ['fees not showing', 'forgot password', 'add students from Excel', 'parent app setup', 'enter exam marks']

/** The hero search box. Results replace the home sections (children) while something is typed. */
export default function HelpSearch({ guides, initialQ, children }: { guides: HelpListGuide[]; initialQ: string; children: ReactNode }) {
  const [q, setQ] = useState(initialQ)
  const results = useMemo(() => searchGuides(guides, q, 12), [guides, q])
  const searching = q.trim().length > 0
  const [ask, setAsk] = useState<AskState | null>(null)
  const shownAsk = ask && ask.q === q.trim() ? ask : null

  // Report a search once the person stops typing, for the "top searches / no result" report.
  useEffect(() => {
    const query = q.trim()
    if (query.length < 2) return
    const t = setTimeout(() => {
      fetch('/api/help/search-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: query.slice(0, 120), results: results.length }) }).catch(() => {})
    }, 1500)
    return () => clearTimeout(t)
  }, [q, results.length])

  async function askAi(e: React.FormEvent) {
    e.preventDefault()
    const question = q.trim()
    if (question.length < 3) return
    setAsk({ q: question, state: 'loading', answer: null, guides: [] })
    try {
      const res = await fetch('/api/help/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: question }) })
      const data = await res.json() as { answer?: string | null; guides?: { slug: string; title: string }[] }
      setAsk({ q: question, state: 'done', answer: res.ok ? data.answer ?? null : null, guides: data.guides ?? [] })
    } catch {
      setAsk({ q: question, state: 'done', answer: null, guides: [] })
    }
  }

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-primary-strong px-5 py-10 text-white sm:px-10 sm:py-14">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgb(120_200_160/0.35),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgb(255_255_255/0.08),transparent_50%)]" />
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full border-[28px] border-white/5" />
        <div className="relative max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-200">WLYL Help Centre</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-[1.1]">How can we help you today?</h1>
          <p className="mt-3 text-[15px] text-white/75">Step-by-step guides for school admins, teachers, parents and students — on the website and the WLYL apps.</p>
          <form onSubmit={askAi} role="search" className="mt-7 flex gap-2 rounded-2xl bg-white p-1.5 shadow-[0_20px_40px_-20px_rgb(0_0_0/0.5)]">
            <label className="relative flex-1">
              <span className="sr-only">Search the Help Centre</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus maxLength={120}
                placeholder="Describe what you want to do…" data-testid="help-search-input"
                className="h-12 w-full rounded-xl bg-transparent pl-11 pr-3 text-base text-foreground outline-none placeholder:text-muted-foreground" />
            </label>
            <button type="submit" disabled={q.trim().length < 3 || shownAsk?.state === 'loading'} data-testid="help-ask-button"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition hover:bg-primary-strong disabled:opacity-50">
              <Sparkles className="size-4" aria-hidden /><span>Ask<span className="hidden sm:inline"> AI</span></span>
            </button>
          </form>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-white/60">Try:</span>
            {SUGGESTIONS.map(s => (
              <button key={s} type="button" onClick={() => setQ(s)} data-testid={`help-suggestion-${s.replace(/\s+/g, '-')}`}
                className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-white/90 transition hover:bg-white/20">{s}</button>
            ))}
          </div>
        </div>
      </section>

      {shownAsk && (
        <section className="mt-6 rounded-2xl border border-border bg-gradient-to-br from-white to-muted p-5 sm:p-6" aria-live="polite" data-testid="help-ask-answer">
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary"><Sparkles className="size-3.5" aria-hidden />AI answer from our guides</p>
          {shownAsk.state === 'loading' ? (
            <div className="space-y-2" aria-label="Finding the answer in our guides"><div className="h-3 w-3/4 animate-pulse rounded bg-primary-soft" /><div className="h-3 w-2/3 animate-pulse rounded bg-primary-soft" /><div className="h-3 w-1/2 animate-pulse rounded bg-primary-soft" /></div>
          ) : shownAsk.answer ? (
            <>
              <p className="whitespace-pre-line leading-7 text-foreground" data-testid="help-ask-text">{shownAsk.answer}</p>
              <p className="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">Based on {shownAsk.guides.map((g, i) => <span key={g.slug}>{i > 0 && ', '}<a href={`/help/${g.slug}`} className="font-medium text-primary underline underline-offset-2">{g.title}</a></span>)}. AI answers can be wrong — the guide has the exact steps.</p>
            </>
          ) : <p data-testid="help-ask-fallback" className="text-foreground">We could not write a short answer for that. {results.length ? 'These guides are the closest match.' : 'Try other words, or contact us below.'}</p>}
        </section>
      )}

      {searching ? (
        <section className="mt-8" aria-live="polite">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{results.length ? `${results.length} guide${results.length > 1 ? 's' : ''} found` : 'No guides found'}</h2>
          {results.length ? (
            <ul className="mt-3 grid gap-3 md:grid-cols-2" data-testid="help-results">{results.map(g => <li key={g.slug}><GuideCard g={g} /></li>)}</ul>
          ) : (
            <p className="mt-3 rounded-2xl border border-dashed border-border bg-white p-6 text-muted-foreground" data-testid="help-no-results">
              No guide matches that yet. Try other words, or contact us below — we read every search with no answer and write the missing guide.
            </p>
          )}
        </section>
      ) : children}
    </>
  )
}
