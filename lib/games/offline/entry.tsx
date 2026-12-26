// The Student app's offline games: scripts/build-offline-games.mjs bundles this (React + GameShell + every game) into
// one self-contained games.html. The app injects window.__WLYL_GAME__ and gets each finished run back as a
// `wlyl-game-result` message, which it queues and syncs to POST /api/student/games/results when online.
import { createRoot } from 'react-dom/client'
import GameShell, { type ResultBody, type SaveOutcome } from '../GameShell'
import { findGame, type GameMode } from '../catalog'

declare global {
  interface Window {
    __WLYL_GAME__?: { gameKey: string; mode?: GameMode; best: number | null; dailyDone: boolean; skin?: 'app'; today?: string }
    ReactNativeWebView?: { postMessage(message: string): void }
  }
}
// Each game's icon as a data: URI, filled in by the build script (no network request for the artwork).
declare const __WLYL_GAME_ICONS__: Record<string, string>

const post = (message: object) => {
  if (!window.ReactNativeWebView) throw new Error('not inside the Student app')
  window.ReactNativeWebView.postMessage(JSON.stringify(message))
}

const config = window.__WLYL_GAME__
const entry = config && findGame(config.gameKey)
const root = createRoot(document.getElementById('root')!)

if (!config || !entry || entry.status !== 'live') {
  root.render(<p role="alert" style={{ padding: 24, fontFamily: 'system-ui' }}>This game isn’t available.</p>)
} else {
  let best = config.best
  let dailyDone = config.dailyDone
  // The app keeps the real record; the shell only needs to show this run against the best it knew.
  const saveResult = async (body: ResultBody): Promise<SaveOutcome> => {
    if (body.mode === 'daily' && dailyDone) return 'dailyTaken'
    post({ type: 'wlyl-game-result', ...body, playedAt: new Date().toISOString() })
    const isBest = best === null || body.score > best
    best = Math.max(best ?? 0, body.score)
    dailyDone ||= body.mode === 'daily'
    return { best, isBest, dailyDone }
  }
  const { key, title, blurb, category, color, modes } = entry
  root.render(
    <GameShell
      game={{ key, title, blurb, category, color, modes, icon: __WLYL_GAME_ICONS__[key] ?? '', best, lastPlayed: null, dailyDone }}
      skin="app"
      embed
      today={config.today}
      saveResult={saveResult}
      onExit={latest => post({ type: 'wlyl-game-exit', gameKey: key, best: latest })}
    />,
  )
}
