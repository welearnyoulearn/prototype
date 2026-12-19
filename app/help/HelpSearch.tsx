'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, Sparkles } from 'lucide-react'
import { APP_LABEL, AUDIENCE_LABEL, HELP_AUDIENCES, searchGuides, type HelpAudience, type HelpSearchDoc } from '@/lib/help/guides'

type Guide = HelpSearchDoc & { views: number }
// Platform Admin guides are for the WLYL team; they are searchable but not offered as a public category.
const ROLES = HELP_AUDIENCES.filter(a => a !== 'platform-admin')

function GuideLink({ g }: { g: Guide }) {
  return (
    <li>
      <Link href={`/help/${g.slug}`} data-testid={`help-guide-${g.slug}`} className="block rounded-lg border border-[#dce2db] bg-white p-4 hover:border-[#245b46]">
        <span className="font-medium">{g.title}</span>
        <span className="mt-1 block text-sm text-[#626e66]">{g.summary}</span>
        <span className="mt-2 block text-xs text-[#626e66]">{AUDIENCE_LABEL[g.audience]} · {APP_LABEL[g.app]}</span>
      </Link>
    </li>
  )
}

export default function HelpSearch({ guides }: { guides: Guide[] }) {
  const [q, setQ] = useState('')
  const [role, setRole] = useState<HelpAudience | null>(null)
  const pool = useMemo(() => role ? guides.filter(g => g.audience === role) : guides, [guides, role])
  const results = useMemo(() => searchGuides(pool, q), [pool, q])
  const searching = q.trim().length > 0
  // The AI answer for the question last asked; it is cleared as soon as the question changes.
  const [ask, setAsk] = useState<{ q: string; state: 'loading' | 'done'; answer: string | null; guides: { slug: string; title: string }[] } | null>(null)
  const shownAsk = ask && ask.q === q.trim() ? ask : null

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

  // Report a search once the person stops typing, for the "top searches / no result" report.
  useEffect(() => {
    const query = q.trim()
    if (query.length < 2) return
    const t = setTimeout(() => {
      fetch('/api/help/search-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: query.slice(0, 120), results: results.length }) }).catch(() => {})
    }, 1500)
    return () => clearTimeout(t)
  }, [q, results.length])

  const popular = [...pool].sort((a, b) => b.views - a.views).slice(0, 6)

  return (
    <div className="mt-6">
      <form onSubmit={askAi} className="flex gap-2" role="search">
      <label className="relative block flex-1">
        <span className="sr-only">Search the Help Centre</span>
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-[#626e66]" aria-hidden />
        <input
          type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus maxLength={120}
          placeholder="e.g. fees not showing, add students from Excel, reset password"
          data-testid="help-search-input"
          className="w-full rounded-xl border border-[#cfd8cf] bg-white py-4 pl-12 pr-4 text-base shadow-sm outline-none focus:border-[#245b46] focus:ring-2 focus:ring-[#245b46]/20"
        />
      </label>
      <button type="submit" disabled={q.trim().length < 3 || shownAsk?.state === 'loading'} data-testid="help-ask-button"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#245b46] px-4 text-sm font-medium text-white disabled:opacity-50">
        <Sparkles className="size-4" aria-hidden />Ask
      </button>
      </form>
      <p className="mt-2 text-xs text-[#626e66]">Results appear as you type. Press Ask (or Enter) for a short answer written from our guides.</p>

      {shownAsk && (
        <section className="mt-6 rounded-xl border border-[#245b46]/30 bg-white p-4 sm:p-5" aria-live="polite" data-testid="help-ask-answer">
          {shownAsk.state === 'loading' ? <p className="text-[#626e66]">Finding the answer in our guides…</p>
            : shownAsk.answer ? (
              <>
                <p className="leading-7 whitespace-pre-line" data-testid="help-ask-text">{shownAsk.answer}</p>
                <p className="mt-3 text-sm text-[#626e66]">From: {shownAsk.guides.map((g, i) => <span key={g.slug}>{i > 0 && ', '}<a href={`/help/${g.slug}`} className="text-[#245b46] underline">{g.title}</a></span>)}. AI answers can be wrong — the guide has the exact steps.</p>
              </>
            ) : <p data-testid="help-ask-fallback">We could not write a short answer for that. {results.length ? 'These guides are the closest match:' : 'Try other words, or email us from the link below.'}</p>}
        </section>
      )}

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show guides for">
        {[null, ...ROLES].map(r => (
          <button key={r ?? 'all'} type="button" onClick={() => setRole(r)} aria-pressed={role === r} data-testid={`help-role-${r ?? 'all'}`}
            className={`rounded-full border px-3 py-1.5 text-sm ${role === r ? 'border-[#245b46] bg-[#245b46] text-white' : 'border-[#cfd8cf] bg-white text-[#202a25] hover:border-[#245b46]'}`}>
            {r ? AUDIENCE_LABEL[r] : 'Everyone'}
          </button>
        ))}
      </div>

      {searching ? (
        <section className="mt-8" aria-live="polite">
          {results.length ? (
            <ul className="space-y-3" data-testid="help-results">{results.map(g => <GuideLink key={g.slug} g={g} />)}</ul>
          ) : (
            <p className="rounded-lg border border-[#dce2db] bg-white p-4" data-testid="help-no-results">
              No guide matches that yet. Try other words, or email us from the link below — we read every search with no answer and write the missing guide.
            </p>
          )}
        </section>
      ) : (
        <>
          <section className="mt-8">
            <h2 className="text-lg font-semibold">Popular guides</h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="help-popular">{popular.map(g => <GuideLink key={g.slug} g={g} />)}</ul>
          </section>
          {(role ? [role] : ROLES).map(r => {
            const list = pool.filter(g => g.audience === r)
            return list.length ? (
              <section key={r} className="mt-10" data-testid={`help-section-${r}`}>
                <h2 className="text-lg font-semibold">For {AUDIENCE_LABEL[r]}s</h2>
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">{list.map(g => <GuideLink key={g.slug} g={g} />)}</ul>
              </section>
            ) : null
          })}
        </>
      )}
    </div>
  )
}
