'use client'
// The WLYL replacement for brain-arcade's ArcadeApp: Start → Play → Result for one game, saving each finished run to
// POST /api/student/games/results. A game is any ComponentType<WlylGameProps> listed in lib/games/loaders.ts.
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react'
import { todayIST } from '@/lib/istDate'
import { bindAudioUnlock, createGameStorage, formatNumber, fx, hashString, isMuted, mulberry32, randomSeed, setMuted, type GameMode, type GameResult, type HudState, type WlylGameProps } from './core'
import { findGame } from './catalog'
import { GAME_LOADERS } from './loaders'
import { gameSkin, skinCssVars, type GameSkinKey } from './skins'
import type { StudentGame } from './service'
import './game-shell.css'

type Run = { id: number; mode: GameMode; seed: number }
type Save =
  | { state: 'saving' }
  | { state: 'saved'; isBest: boolean }
  | { state: 'dailyTaken' }
  | { state: 'error' }
type Finished = { mode: GameMode; result: GameResult; save: Save }

const MAX_META_BYTES = 2048
const MAX_DURATION_MS = 3_600_000

/** Daily: the same seed for every student on an IST date. */
export function dailySeedFor(gameKey: string, dateIST: string = todayIST()): number {
  return hashString(`${gameKey}|daily|${dateIST}`)
}

/** What saving a run tells the shell. `dailyTaken`: today's daily was already saved, so this one didn't count. */
export type SaveOutcome = { best: number; isBest: boolean; dailyDone: boolean } | 'dailyTaken'
export type ResultBody = ReturnType<typeof resultBody>

/** The web transport: POST to the platform. Throws when the score wasn't saved. */
async function postResult(body: ResultBody): Promise<SaveOutcome> {
  const res = await fetch('/api/student/games/results', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status === 201) return await res.json() as { best: number; isBest: boolean; dailyDone: boolean }
  const data = await res.json().catch(() => null) as { code?: string } | null
  if (res.status === 409 && data?.code === 'DAILY_DONE') return 'dailyTaken'
  throw new Error(`save failed (${res.status})`)
}

/** The POST body for a finished run, clamped to what the route accepts (lib/games/schema.ts). */
export function resultBody(gameKey: string, mode: GameMode, r: GameResult) {
  const game = findGame(gameKey)
  const int = (n: number | undefined, max: number) => Math.min(max, Math.max(0, Math.round(Number.isFinite(n) ? n ?? 0 : 0)))
  const meta = r.meta && new TextEncoder().encode(JSON.stringify(r.meta)).length <= MAX_META_BYTES ? r.meta : undefined
  return {
    gameKey,
    mode,
    score: int(r.score, game?.maxScore ?? 0),
    level: int(r.level, game?.maxLevel ?? 0),
    durationMs: Math.max(1, int(r.durationMs, MAX_DURATION_MS)),
    ...(meta ? { meta } : {}),
  }
}

export default function GameShell({ game, skin, onExit, embed = false, saveResult = postResult, today }: {
  game: StudentGame
  skin: GameSkinKey
  /** Back to the games list (the page decides what that means: router or the Student app). */
  onExit: (best: number | null) => void
  embed?: boolean
  /** Where a finished run goes. Default: the platform API. The offline bundle hands it to the Student app. */
  saveResult?: (body: ResultBody) => Promise<SaveOutcome>
  /** The IST date the daily is seeded from (default: now). */
  today?: string
}) {
  const [Game, setGame] = useState<ComponentType<WlylGameProps> | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadKey, setLoadKey] = useState(0)
  const [screen, setScreen] = useState<'start' | 'play' | 'result'>('start')
  const [run, setRun] = useState<Run | null>(null)
  const [hud, setHudState] = useState<HudState>({})
  const [hidden, setHidden] = useState(false)
  const [best, setBest] = useState<number | null>(game.best)
  const [dailyDone, setDailyDone] = useState(game.dailyDone)
  const [finished, setFinished] = useState<Finished | null>(null)
  const [soundOn, setSoundOn] = useState(() => !isMuted())
  const finishedRun = useRef<number | null>(null)
  const storage = useMemo(() => createGameStorage(game.key), [game.key])
  const style = useMemo(() => skinCssVars(gameSkin(skin)) as CSSProperties, [skin])

  // Load the game's chunk. A failed download (offline) shows Retry instead of a blank screen.
  useEffect(() => {
    const load = GAME_LOADERS[game.key]
    if (!load) return
    let live = true
    load()
      .then(m => { if (live) { setGame(() => m.default); setLoadFailed(false) } })
      .catch(() => { if (live) setLoadFailed(true) })
    return () => { live = false }
  }, [game.key, loadKey])

  useEffect(() => {
    bindAudioUnlock()
    const onVisibility = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const toggleSound = () => {
    setMuted(soundOn)
    setSoundOn(!soundOn)
  }

  const start = (mode: GameMode) => {
    setHudState({})
    setFinished(null)
    setRun(r => ({ id: (r?.id ?? 0) + 1, mode, seed: mode === 'daily' ? dailySeedFor(game.key, today) : randomSeed() }))
    setScreen('play')
  }

  const save = useCallback(async (mode: GameMode, result: GameResult) => {
    setFinished({ mode, result, save: { state: 'saving' } })
    const done = (s: Save) => setFinished(f => (f && f.result === result ? { ...f, save: s } : f))
    try {
      const data = await saveResult(resultBody(game.key, mode, result))
      if (data === 'dailyTaken') {
        setDailyDone(true)
        done({ state: 'dailyTaken' })
        return
      }
      setBest(data.best)
      setDailyDone(data.dailyDone)
      done({ state: 'saved', isBest: data.isBest })
      if (data.isBest && best !== null) fx.newBest()
    } catch {
      done({ state: 'error' })
    }
  }, [game.key, best, saveResult])

  const onFinish = useCallback((result: GameResult) => {
    if (!run || finishedRun.current === run.id) return
    finishedRun.current = run.id
    setScreen('result')
    void save(run.mode, result)
  }, [run, save])

  const rng = useMemo(() => mulberry32(run?.seed ?? 0), [run])
  const canDaily = game.modes.includes('daily') && !dailyDone
  const format = (n: number) => formatNumber(n, 'en')

  return (
    <div className="wlyl-game" data-skin={skin} data-embed={embed || undefined} style={style} data-testid="game-shell">
      {screen === 'start' && (
        <section className="wg-screen wg-start" aria-labelledby="wg-title">
          <div className="wg-start-top">
            {embed ? (
              <button type="button" className="wg-btn" data-variant="ghost" data-size="sm" onClick={() => onExit(best)} data-testid="game-exit">
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                Back
              </button>
            ) : <span />}
            <SoundToggle on={soundOn} onToggle={toggleSound} />
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- static game icon */}
          <img src={game.icon} alt="" className="wg-icon" width={96} height={96} />
          <h1 id="wg-title" className="wg-title">{game.title}</h1>
          <p className="wg-blurb">{game.blurb}</p>
          {best !== null && <p className="wg-best" data-testid="game-start-best">Your best: <b>{format(best)}</b></p>}
          {loadFailed ? (
            <div className="wg-error" role="alert">
              <span>The game didn’t load. Check your connection.</span>
              <button type="button" className="wg-btn" data-variant="ghost" onClick={() => setLoadKey(k => k + 1)} data-testid="game-load-retry">Try again</button>
            </div>
          ) : (
            <div className="wg-actions">
              <button type="button" className="wg-btn" onClick={() => start('classic')} disabled={!Game} data-testid="game-start-classic">
                {Game ? 'Classic' : 'Loading…'}
              </button>
              {game.modes.includes('daily') && (
                <button type="button" className="wg-btn" data-variant="accent" onClick={() => start('daily')} disabled={!Game || !canDaily} data-testid="game-start-daily">
                  {canDaily ? 'Today’s daily' : 'Done for today'}
                </button>
              )}
            </div>
          )}
          {game.modes.includes('daily') && canDaily && <p className="wg-note">The daily is the same puzzle for everyone today. You get one go.</p>}
        </section>
      )}

      {screen === 'play' && run && Game && (
        <section className="wg-screen wg-play" aria-label={`${game.title}, ${run.mode === 'daily' ? 'daily' : 'classic'}`}>
          <div className="wg-hud">
            <button type="button" className="wg-icon-btn" onClick={() => setScreen('start')} aria-label="Quit this game" data-testid="game-quit">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
            </button>
            <div className="wg-hud-score" aria-live="off">
              <span className="wg-hud-label">{run.mode === 'daily' ? 'Daily · ' : ''}{hud.label ?? 'Score'}</span>
              <span className="wg-hud-value" data-testid="game-hud-score">{typeof hud.score === 'number' ? format(hud.score) : hud.score ?? 0}</span>
              {hud.level != null && <span className="wg-hud-label" data-testid="game-hud-level">Level {hud.level}</span>}
            </div>
            <div className="wg-hud-side">
              {hud.timerMs != null ? (
                <span className={`wg-timer${hud.timerMs < 3000 ? ' low' : ''}`}>{Math.ceil(Math.max(0, hud.timerMs) / 1000)}s</span>
              ) : hud.lives ? (
                <span className="wg-lives" aria-label={`${hud.lives.left} of ${hud.lives.max} lives`}>
                  {Array.from({ length: hud.lives.max }, (_, i) => <i key={i} data-lost={i >= hud.lives!.left || undefined} aria-hidden="true">♥</i>)}
                </span>
              ) : null}
              <SoundToggle on={soundOn} onToggle={toggleSound} />
            </div>
          </div>
          {hud.progress != null && (
            <div className="wg-progress" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hud.progress * 100)}>
              <span style={{ width: `${Math.min(100, Math.max(0, hud.progress * 100))}%` }} />
            </div>
          )}
          <div className="wg-area">
            <Game
              key={run.id}
              mode={run.mode}
              seed={run.seed}
              rng={rng}
              best={best}
              paused={hidden}
              fx={fx}
              setHud={setHudState}
              onFinish={onFinish}
              storage={storage}
            />
          </div>
        </section>
      )}

      {screen === 'result' && finished && (
        <section className="wg-screen wg-result" aria-labelledby="wg-result-title" data-testid="game-result">
          <h1 id="wg-result-title" className="wg-title">{finished.mode === 'daily' ? 'Daily done!' : 'Game over'}</h1>
          <p className="wg-score-label">Score</p>
          <p className="wg-score" data-testid="game-result-score">{format(finished.result.score)}</p>
          {hud.level != null && <p className="wg-best" data-testid="game-result-level">Level {hud.level}</p>}
          {finished.save.state === 'saved' && finished.save.isBest && <p className="wg-new-best" data-testid="game-new-best">New best!</p>}
          {best !== null && <p className="wg-best" data-testid="game-result-best">Best: <b>{format(best)}</b></p>}
          <div aria-live="polite">
            {finished.save.state === 'saving' && <p className="wg-note">Saving…</p>}
            {finished.save.state === 'dailyTaken' && <p className="wg-note">Today’s daily was already saved, so this one didn’t count.</p>}
            {finished.save.state === 'error' && (
              <div className="wg-error" role="alert" data-testid="game-save-error">
                <span>Couldn’t save this score.</span>
                <button type="button" className="wg-btn" data-variant="ghost" data-size="sm" onClick={() => void save(finished.mode, finished.result)} data-testid="game-save-retry">Retry</button>
              </div>
            )}
          </div>
          <div className="wg-actions">
            <button type="button" className="wg-btn" onClick={() => start(finished.mode === 'daily' && !canDaily ? 'classic' : finished.mode)} data-testid="game-play-again">
              {finished.mode === 'daily' && !canDaily ? 'Play classic' : 'Play again'}
            </button>
            <button type="button" className="wg-btn" data-variant="ghost" onClick={() => onExit(best)} data-testid="game-back-to-games">Back to games</button>
          </div>
        </section>
      )}
    </div>
  )
}

function SoundToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="wg-icon-btn" onClick={onToggle} aria-pressed={on} aria-label={on ? 'Sound on' : 'Sound off'} data-testid="game-sound-toggle">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        {on ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="m17 9 5 6m0-6-5 6" />}
      </svg>
    </button>
  )
}
