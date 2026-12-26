import { notFound } from 'next/navigation'
import { findGame } from '@/lib/games/catalog'
import GamePage from './GamePage'

// /student/games/<key>?skin=app&embed=1 — `skin=app` uses the Student app colours, `embed=1` hides the portal chrome
// (the Student app opens this in a WebView). The student session is enforced by proxy.ts; the feature by the API.
export default async function StudentGameRoute({ params, searchParams }: {
  params: Promise<{ key: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { key } = await params
  const game = findGame(key)
  if (!game || game.status !== 'live') notFound()
  const sp = await searchParams
  return <GamePage gameKey={game.key} skin={sp.skin === 'app' ? 'app' : 'web'} embed={sp.embed === '1'} />
}
