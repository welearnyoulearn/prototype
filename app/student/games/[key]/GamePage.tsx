'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import GameShell from '@/lib/games/GameShell'
import type { GameSkinKey } from '@/lib/games/skins'
import type { StudentGame, StudentGamesView } from '@/lib/games/service'
import { StudentAlert, StudentEmptyState } from '../../components/StudentExperience'

declare global {
  interface Window { ReactNativeWebView?: { postMessage(message: string): void } }
}

type Screen = { kind: 'loading' } | { kind: 'error' } | { kind: 'disabled' } | { kind: 'game'; game: StudentGame }

export default function GamePage({ gameKey, skin, embed }: { gameKey: string; skin: GameSkinKey; embed: boolean }) {
  const router = useRouter()
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch('/api/student/games', { cache: 'no-store', credentials: 'include' })
      .then(async (res): Promise<Screen | null> => {
        if (res.status === 401) { router.replace('/student/login'); return null }
        if (res.status === 403) return { kind: 'disabled' }
        if (!res.ok) throw new Error(String(res.status))
        const game = (await res.json() as StudentGamesView).games.find(g => g.key === gameKey)
        return game ? { kind: 'game', game } : { kind: 'disabled' }
      })
      .catch((): Screen => ({ kind: 'error' }))
      .then(s => {
        if (cancelled || !s) return
        setScreen(s)
      })
    return () => { cancelled = true }
  }, [gameKey, reloadKey, router])

  // Inside the Student app the WebView closes the game; in a browser it goes back.
  const exit = useCallback((latestBest: number | null) => {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'wlyl-game-exit', gameKey, best: latestBest }))
    } else if (embed) {
      router.back()
    } else {
      router.push('/student/games')
    }
  }, [embed, gameKey, router])

  return (
    <main data-student-ui="" className={embed ? 'min-h-dvh' : 'min-h-dvh px-3 pb-10 pt-4 sm:px-8'} style={{ background: embed ? undefined : 'var(--sb-canvas)' }}>
      {embed ? (screen.kind !== 'game' && (
        <button type="button" onClick={() => exit(null)} className="sb-btn fixed left-3 top-3 z-50" data-variant="ghost" data-size="sm"
          aria-label="Back" data-testid="game-page-exit" style={{ paddingTop: 'max(6px, env(safe-area-inset-top))' }}>
          <ArrowLeft size={16} aria-hidden="true" />Back
        </button>
      )) : (
        <div className="mx-auto max-w-3xl pb-4">
          <Link href="/student/games" className="sb-btn" data-variant="ghost" data-size="sm" data-testid="game-back-link">
            <ArrowLeft size={16} aria-hidden="true" />All games
          </Link>
        </div>
      )}
      <div className={embed ? '' : 'mx-auto max-w-3xl'}>
        {screen.kind === 'loading' && <div role="status" aria-busy="true" aria-label="Loading the game" className={embed ? 'p-4 pt-16' : ''}><Skeleton className="h-[520px] rounded-[22px]" /></div>}
        {screen.kind === 'error' && (
          <div className={embed ? 'p-4 pt-16' : ''}>
            <StudentAlert onRetry={() => { setScreen({ kind: 'loading' }); setReloadKey(k => k + 1) }} testId="game-page-error">We couldn’t load this game.</StudentAlert>
          </div>
        )}
        {screen.kind === 'disabled' && (
          <div className={embed ? 'p-4 pt-16' : ''} data-testid="games-disabled">
            <StudentEmptyState sticker="soccer-ball" title="Games aren’t switched on yet" description="Your school will turn them on soon." />
          </div>
        )}
        {screen.kind === 'game' && (
          <GameShell game={screen.game} skin={skin} embed={embed} onExit={exit} />
        )}
      </div>
    </main>
  )
}
