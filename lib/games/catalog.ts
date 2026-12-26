// Pure data, no React imports: server and client both import this.
// Adding a game: add its folder under lib/games/<key>/, one entry here, one line in lib/games/loaders.ts (see wiki/features/student-games.md).

export const GAME_CATEGORIES = [
  { key: 'memory', title: 'Memory' },
  { key: 'puzzle', title: 'Puzzles' },
  { key: 'logic', title: 'Logic' },
  { key: 'words', title: 'Words' },
  { key: 'maths', title: 'Maths' },
] as const

export type GameCategory = (typeof GAME_CATEGORIES)[number]['key']
export type GameMode = 'classic' | 'daily'

export type GameCatalogEntry = {
  key: string
  title: string
  blurb: string
  category: GameCategory
  icon: string
  color: 'sun' | 'mint' | 'violet' | 'pink' | 'blue' | 'coral' | 'orange'
  modes: GameMode[]
  maxScore: number
  maxLevel: number
  status: 'live' | 'beta'
}

const memory = (key: string, title: string, blurb: string, color: GameCatalogEntry['color']): GameCatalogEntry => ({
  key, title, blurb, color, category: 'memory', icon: `/games/${key}/icon.svg`,
  modes: ['classic', 'daily'], maxScore: 1_000_000, maxLevel: 1000, status: 'live',
})

export const GAME_CATALOG: GameCatalogEntry[] = [
  memory('flip-pairs', 'Flip Pairs', 'Flip the cards and find every matching pair.', 'sun'),
  memory('echo', 'Echo', 'Watch the pattern, then play it back.', 'violet'),
  memory('glimpse', 'Glimpse', 'Take one quick look, then remember what you saw.', 'mint'),
  memory('number-recall', 'Number Recall', 'Remember the digits as they get longer.', 'orange'),
  memory('odd-shade', 'Odd Shade', 'Spot the tile that is a different shade.', 'pink'),
]

export function findGame(key: string): GameCatalogEntry | undefined {
  return GAME_CATALOG.find(g => g.key === key)
}
