import type { ComponentType } from 'react'
import type { Translator } from './i18n'

// Trimmed copy of brain-arcade core's types.ts: only what the WLYL games and GameShell use.

export type GameMode = 'classic' | 'daily'

/** What kind of run this is. The WLYL shell only starts `classic` and `daily` runs. */
export type RunKind = 'classic' | 'daily' | 'level'

/** 0 = failed, 1 = bronze (cleared), 2 = silver (good), 3 = gold (excellent). */
export type MedalTier = 0 | 1 | 2 | 3

export type LevelKind = 'normal' | 'hard' | 'boss' | 'bonus'

/** One level of a game's Levels path (kept so the games' level code compiles; the WLYL shell has no Levels screen). */
export interface LevelDef<P = unknown> {
  id: string
  world: number
  index: number
  kind: LevelKind
  params: P
  twist?: string
}

export interface RunStats {
  score: number
  durationMs: number
  [key: string]: number
}

export interface TwistIntro {
  title: string
  body: string
  demo?: ComponentType
}

export interface LevelsDef<P = unknown> {
  list?: readonly LevelDef<P>[]
  count?: number
  level?(n: number): LevelDef<P>
  medalFor(level: LevelDef<P>, stats: RunStats): MedalTier
  goals(level: LevelDef<P>, t: Translator): [string, string, string]
  stats?(result: GameResult, level: LevelDef<P>): RunStats
  worldNames?: readonly string[]
  worldGates?: readonly number[]
  twistIntro?(twistId: string, t: Translator): TwistIntro
}

export interface RunInfo {
  kind: RunKind
  rules: GameMode
  levelId?: string
  levelTry: number
  assist: boolean
}

/** Game-scoped key/value storage (JSON values). The WLYL shell backs it with localStorage under `wlyl-games:<key>`. */
export interface GameStorage {
  get<T>(key: string, fallback: T): Promise<T>
  set(key: string, value: unknown): Promise<void>
  remove(key: string): Promise<void>
  clear(): Promise<void>
}

export interface HudState {
  score?: number | string
  label?: string
  /** Shown on its own line, apart from the score. */
  level?: number
  lives?: { left: number; max: number }
  timerMs?: number
  /** 0..1 */
  progress?: number
}

export interface GameResult {
  score: number
  level?: number
  durationMs: number
  /** 0..1 */
  accuracy?: number
  meta?: Record<string, unknown>
}

export type HapticKind = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error'

export interface Fx {
  tap(): void
  correct(): void
  wrong(): void
  combo(step: number): void
  levelUp(): void
  newBest(): void
  tick(): void
  gameOver(): void
  note(index: number): void
  haptic(kind: HapticKind): void
}

/**
 * What GameShell gives every game (the WLYL contract, see lib/games/_template). A game folder's default export is a
 * `ComponentType<WlylGameProps>`. Call `onFinish` exactly once when the run is over.
 */
export interface WlylGameProps {
  mode: GameMode
  /** Daily: the same for every student on an IST date. Classic: random. */
  seed: number
  /** Seeded PRNG built from `seed`. Use it for ALL randomness so dailies are identical for everyone. */
  rng: () => number
  /** This student's best score for the game (server), null before the first saved score. */
  best: number | null
  /** True while the tab is hidden. Stop timers while paused. */
  paused: boolean
  /** Sound helpers (silent unless the player turned sound on). */
  fx: Fx
  /** Push score / lives / timer / progress into the shell's top bar. */
  setHud: (hud: HudState) => void
  /** Call exactly once when the run is over. Later calls are ignored. */
  onFinish: (result: GameResult) => void
  /** Game-scoped persistent storage in this browser. */
  storage: GameStorage
}

/** brain-arcade's GameProps, which the copied games take: the WLYL props plus a translator and run details. */
export interface GameProps extends Omit<WlylGameProps, 'storage'> {
  t: Translator
  checkpoint?: (partial: GameResult) => void
  storage?: GameStorage
  run?: RunInfo
  practice?: boolean
  level?: LevelDef
}
