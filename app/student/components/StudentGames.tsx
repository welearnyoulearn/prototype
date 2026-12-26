'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowUpRight } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import type { StudentGame, StudentGamesView } from '@/lib/games/service'
import { StudentAlert, StudentEmptyState, StudentPageIntro, studentReveal } from './StudentExperience'
import { Sticker, type Tone } from './stickers'
import InfiSays from './InfiSays'

type Screen = { kind: 'loading' } | { kind: 'error' } | { kind: 'disabled' } | { kind: 'view'; view: StudentGamesView }

const TONE: Record<StudentGame['color'], Tone> = { sun: 'yellow', mint: 'mint', violet: 'violet', pink: 'pink', blue: 'blue', coral: 'coral', orange: 'orange' }

export default function StudentGames() {
  const reduceMotion = useReducedMotion()
  const router = useRouter()
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch('/api/student/games', { cache: 'no-store' })
      .then(async res => {
        if (res.status === 403) return { kind: 'disabled' } as const
        if (!res.ok) throw new Error(String(res.status))
        return { kind: 'view', view: await res.json() as StudentGamesView } as const
      })
      .catch(() => ({ kind: 'error' }) as const)
      .then(s => { if (!cancelled) setScreen(s) })
    return () => { cancelled = true }
  }, [reloadKey])

  if (screen.kind === 'loading') {
    return (
      <div className="mx-auto max-w-4xl space-y-6" role="status" aria-busy="true" aria-label="Loading games">
        <Skeleton className="h-28 rounded-[22px]" />
        <div className="grid gap-5 sm:grid-cols-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-40 rounded-[22px]" />)}</div>
      </div>
    )
  }
  if (screen.kind === 'error') {
    return <div className="mx-auto max-w-4xl"><StudentAlert onRetry={() => { setScreen({ kind: 'loading' }); setReloadKey(k => k + 1) }} testId="games-error">We couldn’t load the games.</StudentAlert></div>
  }
  if (screen.kind === 'disabled') {
    return <div className="mx-auto max-w-4xl" data-testid="games-disabled"><StudentEmptyState sticker="soccer-ball" title="Games aren’t switched on yet" description="Your school will turn them on soon." /></div>
  }

  const { games, categories } = screen.view
  const dailies = games.filter(g => g.dailyDone).length
  const played = games.some(g => g.best !== null)
  const surprise = () => router.push(`/student/games/${games[Math.floor(Math.random() * games.length)].key}`)
  return (
    <div className="mx-auto max-w-4xl space-y-10">
      <StudentPageIntro eyebrow="Play and stretch your brain" title="Games" sticker="soccer-ball" tone="mint"
        description="Short games to sharpen your memory. Play Classic as often as you like, or one Daily a day." />
      {games.length > 0 && (
        <section className="sb-card p-5" data-tone="blue" data-testid="games-dailies" data-done={dailies}>
          <div className="flex flex-wrap items-center justify-between gap-5">
            <InfiSays mood={dailies === games.length ? 'cheer' : played ? 'happy' : 'wave'}>
              {dailies === games.length ? 'Every Daily done. You’re a champion!' : !played ? 'Pick any game to start. I’ll cheer for you!' : dailies > 0 ? `${games.length - dailies} more ${games.length - dailies === 1 ? 'Daily' : 'Dailies'} to go today!` : 'Ready to beat your best?'}
            </InfiSays>
            <button type="button" onClick={surprise} className="sb-btn" data-tone="yellow" data-testid="games-surprise"><Sticker name="wrapped-gift" size="xs" />Surprise me!</button>
          </div>
          <p className="sb-display mt-5 text-lg">Today’s Daily stamps: {dailies} of {games.length}</p>
          <ul className="mt-3 flex flex-wrap gap-3">
            {games.map(g => (
              <li key={g.key} className="sb-stamp" data-got={g.dailyDone || undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element -- static game icon */}
                <img src={g.icon} alt="" width={34} height={34} /><span className="sr-only">{g.title}: {g.dailyDone ? 'Daily done' : 'Daily not played yet'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {categories.map(cat => (
        <section key={cat.key} aria-labelledby={`games-cat-${cat.key}`} data-testid={`games-category-${cat.key}`}>
          <h2 id={`games-cat-${cat.key}`} className="sb-display text-2xl">{cat.title}</h2>
          {/* The icons stick up 24px above their cards: leave room under the heading and between rows. */}
          <div className="sb-quests" style={{ paddingTop: 36, rowGap: 44 }}>
            {games.filter(g => g.category === cat.key).map((g, index) => (
              <motion.div key={g.key} custom={index} variants={studentReveal} initial={reduceMotion ? false : 'hidden'} animate="visible">
                <Link href={`/student/games/${g.key}`} className="sb-quest sb-press h-full" data-tone={TONE[g.color]} data-testid={`games-card-${g.key}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- static game icon */}
                  <img src={g.icon} alt="" width={56} height={56} className="absolute -top-6 left-4 size-14 rounded-2xl border-2 border-[var(--sb-ink)]" />
                  <span className="sb-quest-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span>
                  <span className="sb-quest-label">{g.title}</span>
                  <span className="sb-quest-desc">{g.blurb}</span>
                  <span className="mt-2 flex flex-wrap gap-2">
                    <span className="sb-chip" data-tone="paper" data-testid={`games-best-${g.key}`}>{g.best === null ? 'Not played yet' : `Best ${g.best.toLocaleString('en-IN')}`}</span>
                    {g.dailyDone && <span className="sb-chip" data-tone="mint" data-testid={`games-daily-done-${g.key}`}>Daily done</span>}
                  </span>
                </Link>
              </motion.div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
