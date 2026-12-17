/**
 * Glimpse rules: pure functions, no React, no timers, no Math.random, no DOM.
 * Patterns are a pure function of (seed, level, attempt, views), so every player sees the same daily.
 * The size/tiles columns of LEVEL_TABLE, the PRNG and the seeding below are FROZEN (golden tests pin them).
 */
import { rampedParam, type GameResult } from '@/lib/games/core';
import type { RoundPlan } from './twists';

export const MAX_LIVES = 3;
export const POINTS_PER_TILE = 10;
export const CLEAR_BONUS_PER_LEVEL = 20;
export const COMBO_CAP = 4; // multiplier = 1 + 0.5 * combo → ×3 max
export const HEAL_FROM_LEVEL = 10;
export const EARLY_MAX_LEVEL = 5; // levels 1..5 use earlyReadyMs / earlyClearedMs
export const MAX_REDRAWS = 32;
export const DAILY_GOAL_LEVEL = 12;
export const MAX_PLAUSIBLE_SCORE = 54_750; // all-Perfect run to L40 (pinned by test)
export const TIMING = {
  firstReadyMs: 900, readyMs: 400, earlyReadyMs: 250, eventMs: 400, celebrateMs: 1000, rewindReadyMs: 600,
  hideMs: 80, clearedMs: 700, earlyClearedMs: 450, clearSfxDelayMs: 140, failedMs: 1100, overSfxAtMs: 500, overMs: 1500,
} as const;
// [size, tiles, showMs] for levels 1..18 (index 0 = level 1).
export const LEVEL_TABLE: ReadonlyArray<readonly [number, number, number]> = [
  [3, 3, 800], [3, 4, 800], [4, 4, 900], [4, 5, 1100], [4, 6, 1200], [5, 6, 1200], [5, 7, 1300], [5, 8, 1400], [5, 9, 1500],
  [6, 9, 1500], [6, 10, 1600], [6, 11, 1700], [6, 12, 1800], [6, 13, 1800], [6, 14, 1800], [6, 15, 1800], [6, 16, 1800], [6, 17, 1800],
];

export type Phase = 'ready' | 'show' | 'transform' | 'recall' | 'cleared' | 'failed' | 'over';
export type RoundEvent = 'grow' | 'milestone' | 'tighten';
export type Celebration = 'best' | 'record';
export type ClearTier = 'perfect' | 'nice' | 'phew';
export interface LevelSpec { level: number; attempt: number; size: number; tiles: number; showMs: number; missesToFail: number }
export interface ClearInfo { tier: ClearTier; multiplier: number; bonus: number; combo: number; healed: boolean }

export interface GlimpseState {
  seed: number;
  best: number | null; // props.best at run start
  roundNo: number; // 1-based; +1 on every nextRound
  level: number;
  attempt: number; // 0 = first try of this level
  views: number; // show-phase pauses this round
  spec: LevelSpec;
  pattern: readonly number[]; // sorted target cells, row-major
  found: readonly number[]; // in tap order
  wrong: readonly number[]; // in tap order (length = misses)
  phase: Phase;
  readyMs: number;
  event: RoundEvent | null;
  celebrate: Celebration | null;
  pendingCelebrate: Celebration | null;
  lastClear: ClearInfo | null;
  lives: number;
  score: number;
  combo: number;
  perfectRun: number;
  bestPassed: boolean;
  recordLevel: number; // best level cleared before this run (0 = none/unknown)
  recordPassed: boolean;
  maxPerfectRun: number; perfectRounds: number; roundsCleared: number;
  highestCleared: number;
  cleanLevels: number;
  hadMiss: boolean;
  clutchRounds: number;
  heals: number; rewinds: number;
  totalCorrect: number; totalWrong: number;
  maxTiles: number; maxPerfectTiles: number;
  failLevels: readonly number[];
  rounds: string; // 'P' | 'C' | 'F' per finished round
  splits: readonly number[]; // splits[L-1] = score right after clearing L
  /** Endless only: 'smooth' = the gentler deep-end ramp (endlessSpec). Absent = the frozen v1 curve (Daily, tests). */
  ramp?: 'smooth';
  /** Level runs only (levelRun.ts): this round's plan (twist, flash, transform, targets). */
  plan?: RoundPlan;
  /** Level runs only: the run's slots and progress. */
  run?: LevelRunInfo;
}

/** One round of a level: twist (null = base), nominal level, variant. */
export interface RoundSlot { twist: RoundPlan['twist']; L: number; v: RoundPlan['variant'] }
export interface LevelRunInfo {
  slots: readonly RoundSlot[];
  slot: number; // 0-based index of the current round
  limit: number; // misses that cost a heart
  assist: boolean;
  won: boolean;
}

export type TapOutcome = 'ignored' | 'repeat' | 'correct' | 'cleared' | 'wrong' | 'failed' | 'gameOver';
export interface TapResult {
  state: GlimpseState; // same reference as input for 'ignored' and 'repeat'
  outcome: TapOutcome;
  gained: number;
  foundIndex?: number;
  clearBonus?: number;
  healed?: boolean;
}

// ---------------------------------------------------------------- level table

const lvl = (level: number) => Math.max(1, Math.floor(level) || 1);

export function baseSpec(level: number): { level: number; size: number; tiles: number; showMs: number } {
  const L = lvl(level);
  if (L <= 18) {
    const [size, tiles, showMs] = LEVEL_TABLE[L - 1]!;
    return { level: L, size, tiles, showMs };
  }
  return { level: L, size: 6, tiles: 18, showMs: Math.max(800, 1800 - 100 * (L - 18)) };
}

export function missesToFail(level: number): number {
  const L = lvl(level);
  return L <= 20 ? 3 : L <= 25 ? 2 : 1;
}

export function levelSpec(level: number, attempt = 0): LevelSpec {
  const b = baseSpec(level);
  const spec: LevelSpec = { ...b, attempt: 0, missesToFail: missesToFail(b.level) };
  if (!(attempt >= 1)) return spec;
  // Retry: one fewer tile (never below the previous level) and +200ms.
  return { ...spec, attempt: Math.floor(attempt), tiles: Math.max(baseSpec(b.level - 1).tiles, b.tiles - 1), showMs: b.showMs + 200 };
}

/**
 * Endless (classic) ramp, smoothed in the deep end. L1–18 are the frozen table (+1 tile per level already, the
 * smallest step there is; patterns, the Daily and the board depend on it). From L19 the v1 curve cut 100 ms of
 * flash per level and dropped the miss limit 3 → 2 → 1 at L21 / L26; Endless now cuts 50 ms per level
 * (rampedParam) and tightens at L23 / L33. Size, tiles and therefore patterns and points per level are unchanged.
 */
export function endlessMissesToFail(level: number): number {
  const L = lvl(level);
  return L <= 22 ? 3 : L <= 32 ? 2 : 1;
}

export function endlessSpec(level: number, attempt = 0): LevelSpec {
  const v1 = levelSpec(level, attempt);
  if (v1.level <= 18) return v1;
  const showMs = rampedParam(1750, -50, 800, v1.level - 18) + (v1.attempt >= 1 ? 200 : 0);
  return { ...v1, showMs, missesToFail: endlessMissesToFail(v1.level) };
}

const specFor = (s: { ramp?: 'smooth' }, level: number, attempt: number) =>
  s.ramp === 'smooth' ? endlessSpec(level, attempt) : levelSpec(level, attempt);
const missesFor = (ramp: 'smooth' | undefined, level: number) => (ramp === 'smooth' ? endlessMissesToFail(level) : missesToFail(level));

// ---------------------------------------------------------------- seeded patterns (frozen)

/** Local frozen copy of core's mulberry32 (daily patterns must not change if core ever does). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function roundSeed(seed: number, level: number, attempt: number): number {
  let h = ((seed >>> 0) ^ Math.imul(level, 0x9e3779b1) ^ Math.imul(attempt + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function viewSeed(seed: number, level: number, attempt: number, views: number): number {
  const r = roundSeed(seed, level, attempt);
  return views === 0 ? r : (r ^ Math.imul(views, 0x27d4eb2d)) >>> 0;
}

/** Partial Fisher–Yates: `count` distinct cells in [0, cells), sorted. */
export function makePattern(rng: () => number, cells: number, count: number): number[] {
  if (count < 0 || count > cells) throw new RangeError(`count ${count} out of 0..${cells}`);
  const a = Array.from({ length: cells }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng() * (cells - i));
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
  return a.slice(0, count).sort((x, y) => x - y);
}

const samePattern = (p: readonly number[], q: readonly number[]) => p.length === q.length && p.every((v, i) => v === q[i]);

/** The target pattern for a round. Never repeats a pattern already shown this level (earlier attempts / views). */
export function patternFor(seed: number, level: number, attempt = 0, views = 0): number[] {
  const L = lvl(level);
  const seen: number[][] = [];
  let p: number[] = [];
  for (let a = 0; a <= attempt; a++) {
    const spec = levelSpec(L, a);
    const cells = spec.size * spec.size;
    const vMax = a === attempt ? views : 0;
    for (let v = 0; v <= vMax; v++) {
      const rng = mulberry32(viewSeed(seed, L, a, v));
      p = makePattern(rng, cells, spec.tiles);
      for (let k = 0; k < MAX_REDRAWS && seen.some((q) => samePattern(p, q)); k++) p = makePattern(rng, cells, spec.tiles);
      seen.push(p);
    }
  }
  return p;
}

// ---------------------------------------------------------------- scoring + pacing

export function comboMultiplier(combo: number): number {
  return combo <= 0 ? 1 : 1 + 0.5 * Math.min(combo, COMBO_CAP);
}

export function clearTier(misses: number): ClearTier {
  return misses <= 0 ? 'perfect' : misses === 1 ? 'nice' : 'phew';
}

const tierMultiplier = (tier: ClearTier, comboAfter: number) =>
  tier === 'perfect' ? comboMultiplier(comboAfter) : tier === 'nice' ? 1 : 0.5;

export function clearBonus(level: number, misses: number, comboAfter: number): number {
  return Math.round(CLEAR_BONUS_PER_LEVEL * level * tierMultiplier(clearTier(misses), comboAfter));
}

export function isMilestone(level: number): boolean {
  return level >= 15 && level % 5 === 0;
}

export function gridGrew(prevLevel: number, nextLevel: number): boolean {
  return baseSpec(prevLevel).size !== baseSpec(nextLevel).size;
}

export function eventFor(level: number, attempt: number, ramp?: 'smooth'): RoundEvent | null {
  if (attempt !== 0 || level <= 1) return null;
  if (gridGrew(level - 1, level)) return 'grow';
  if (isMilestone(level)) return 'milestone';
  if (missesFor(ramp, level) !== missesFor(ramp, level - 1)) return 'tighten';
  return null;
}

export function readyMsFor(level: number, event: RoundEvent | null, celebrate: Celebration | null): number {
  return (level <= EARLY_MAX_LEVEL ? TIMING.earlyReadyMs : TIMING.readyMs) + (event ? TIMING.eventMs : 0) + (celebrate ? TIMING.celebrateMs : 0);
}

export function clearedMsFor(level: number): number {
  return level <= EARLY_MAX_LEVEL ? TIMING.earlyClearedMs : TIMING.clearedMs;
}

// ---------------------------------------------------------------- state machine

export function initState(seed: number, best: number | null): GlimpseState {
  return {
    seed, best, roundNo: 1, level: 1, attempt: 0, views: 0, spec: levelSpec(1, 0), pattern: patternFor(seed, 1, 0, 0),
    found: [], wrong: [], phase: 'ready', readyMs: TIMING.firstReadyMs, event: null, celebrate: null, pendingCelebrate: null,
    lastClear: null, lives: MAX_LIVES, score: 0, combo: 0, perfectRun: 0, bestPassed: false, recordLevel: 0, recordPassed: false,
    maxPerfectRun: 0, perfectRounds: 0, roundsCleared: 0, highestCleared: 0, cleanLevels: 0, hadMiss: false,
    clutchRounds: 0, heals: 0, rewinds: 0, totalCorrect: 0, totalWrong: 0, maxTiles: 0, maxPerfectTiles: 0,
    failLevels: [], rounds: '', splits: [],
  };
}

/** initState at another level (tests, DEV ?level=). startAt(s, b, 1) deep-equals initState(s, b). */
export function startAt(seed: number, best: number | null, level: number): GlimpseState {
  const s = initState(seed, best);
  const L = lvl(level);
  return L === 1 ? s : { ...s, level: L, spec: levelSpec(L, 0), pattern: patternFor(seed, L, 0, 0), event: eventFor(L, 0) };
}

/** Endless: startAt on the smoothed ramp (identical to startAt up to L18). */
export function startEndless(seed: number, best: number | null, level: number): GlimpseState {
  const s: GlimpseState = { ...startAt(seed, best, level), ramp: 'smooth' };
  return { ...s, spec: endlessSpec(s.level, 0), event: eventFor(s.level, 0, 'smooth') };
}

export function withRecordLevel(s: GlimpseState, n: number): GlimpseState {
  if (s.recordLevel !== 0 || !(n >= 1)) return s;
  const r = Math.floor(n);
  return { ...s, recordLevel: r, recordPassed: s.highestCleared > r };
}

export function beginShow(s: GlimpseState): GlimpseState {
  return s.phase === 'ready' ? { ...s, phase: 'show' } : s;
}

/** End of the flash: recall, or first the transform (Turn / Mirror rounds of a level run). */
export function beginRecall(s: GlimpseState): GlimpseState {
  if (s.phase !== 'show') return s;
  return { ...s, phase: s.plan?.transform ? 'transform' : 'recall' };
}

export function endTransform(s: GlimpseState): GlimpseState {
  return s.phase === 'transform' ? { ...s, phase: 'recall' } : s;
}

/** Paused during the flash: back to ready with a NEW pattern (a pause never gives a second look). */
export function rewind(s: GlimpseState): GlimpseState {
  if (s.phase !== 'show') return s;
  const views = s.views + 1;
  return {
    ...s, phase: 'ready', views, rewinds: s.rewinds + 1, readyMs: TIMING.rewindReadyMs, event: null, celebrate: null,
    pattern: patternFor(s.seed, s.level, s.attempt, views),
  };
}

export function crossedBest(prev: number, next: number, best: number | null): boolean {
  return best != null && best > 0 && prev <= best && next > best;
}

export function tap(s: GlimpseState, cell: number): TapResult {
  const cells = s.spec.size * s.spec.size;
  if (s.phase !== 'recall' || !Number.isInteger(cell) || cell < 0 || cell >= cells) return { state: s, outcome: 'ignored', gained: 0 };
  if (s.found.includes(cell) || s.wrong.includes(cell)) return { state: s, outcome: 'repeat', gained: 0 };

  if (!s.pattern.includes(cell)) {
    const wrong = [...s.wrong, cell];
    const n: GlimpseState = { ...s, wrong, totalWrong: s.totalWrong + 1, hadMiss: true };
    if (wrong.length < s.spec.missesToFail) return { state: n, outcome: 'wrong', gained: 0 };
    const lives = s.lives - 1;
    return {
      state: { ...n, lives, combo: 0, perfectRun: 0, failLevels: [...s.failLevels, s.level], rounds: s.rounds + 'F', phase: lives > 0 ? 'failed' : 'over' },
      outcome: lives > 0 ? 'failed' : 'gameOver',
      gained: 0,
    };
  }

  const found = [...s.found, cell];
  const foundIndex = found.length - 1;
  let n: GlimpseState = { ...s, found, score: s.score + POINTS_PER_TILE, totalCorrect: s.totalCorrect + 1 };
  let outcome: TapOutcome = 'correct';
  let gained: number = POINTS_PER_TILE;
  let bonus: number | undefined;
  let healed: boolean | undefined;

  if (found.length === s.pattern.length) {
    outcome = 'cleared';
    const misses = s.wrong.length;
    const tier = clearTier(misses);
    const perfect = tier === 'perfect';
    const combo = perfect ? Math.min(COMBO_CAP, s.combo + 1) : tier === 'nice' ? Math.max(0, s.combo - 2) : 0;
    bonus = clearBonus(s.level, misses, combo);
    gained += bonus;
    const perfectRun = perfect ? s.perfectRun + 1 : 0;
    healed = !s.run && perfect && s.attempt === 0 && s.level >= HEAL_FROM_LEVEL && s.lives < MAX_LIVES;
    const score = n.score + bonus;
    const splits = [...s.splits];
    splits[s.level - 1] = score;
    n = {
      ...n, phase: 'cleared', score, combo, perfectRun, lives: s.lives + (healed ? 1 : 0),
      maxPerfectRun: Math.max(s.maxPerfectRun, perfectRun), perfectRounds: s.perfectRounds + (perfect ? 1 : 0),
      roundsCleared: s.roundsCleared + 1, highestCleared: Math.max(s.highestCleared, s.level),
      cleanLevels: s.hadMiss ? s.cleanLevels : s.cleanLevels + 1, clutchRounds: s.clutchRounds + (s.lives === 1 ? 1 : 0),
      heals: s.heals + (healed ? 1 : 0), maxTiles: Math.max(s.maxTiles, s.spec.tiles),
      maxPerfectTiles: perfect ? Math.max(s.maxPerfectTiles, s.spec.tiles) : s.maxPerfectTiles,
      rounds: s.rounds + (perfect ? 'P' : 'C'), splits,
      lastClear: { tier, multiplier: tierMultiplier(tier, combo), bonus, combo, healed },
    };
    if (!n.recordPassed && n.recordLevel >= 3 && s.level > n.recordLevel) {
      n = { ...n, recordPassed: true, pendingCelebrate: n.pendingCelebrate ?? 'record' };
    }
  }
  if (!s.bestPassed && crossedBest(s.score, n.score, s.best)) n = { ...n, bestPassed: true, pendingCelebrate: 'best' };
  return { state: n, outcome, gained, foundIndex, clearBonus: bonus, healed };
}

export function nextRound(s: GlimpseState): GlimpseState {
  if (s.phase !== 'cleared' && s.phase !== 'failed') return s;
  const cleared = s.phase === 'cleared';
  const level = cleared ? s.level + 1 : s.level;
  const attempt = cleared ? 0 : s.attempt + 1;
  const event = eventFor(level, attempt, s.ramp);
  const celebrate = s.pendingCelebrate;
  return {
    ...s, level, attempt, views: 0, roundNo: s.roundNo + 1, spec: specFor(s, level, attempt), pattern: patternFor(s.seed, level, attempt, 0),
    found: [], wrong: [], phase: 'ready', event, celebrate, pendingCelebrate: null, lastClear: null, readyMs: readyMsFor(level, event, celebrate),
  };
}

export function missingCells(s: GlimpseState): number[] {
  return s.pattern.filter((c) => !s.found.includes(c));
}

export function accuracy(s: GlimpseState): number {
  const taps = s.totalCorrect + s.totalWrong;
  return taps === 0 ? 1 : s.totalCorrect / taps;
}

export function toResult(s: GlimpseState, durationMs: number): GameResult {
  return {
    score: s.score,
    level: s.highestCleared,
    durationMs: Math.round(Math.max(0, durationMs)),
    accuracy: accuracy(s),
    meta: {
      roundsCleared: s.roundsCleared, perfectRounds: s.perfectRounds, maxPerfectRun: s.maxPerfectRun, cleanLevels: s.cleanLevels,
      clutchRounds: s.clutchRounds, heals: s.heals, rewinds: s.rewinds, wrongTaps: s.totalWrong, maxTiles: s.maxTiles,
      maxPerfectTiles: s.maxPerfectTiles, failLevels: [...s.failLevels], rounds: s.rounds, recordLevel: s.recordLevel,
    },
  };
}

/** Garbage-safe non-negative integer (meta read back from storage or the shell). */
export const int0 = (v: unknown) => Math.max(0, Math.floor(Number(v ?? 0)) || 0);

export function xpForResult(r: GameResult): number {
  return 10 + Math.min(50, 2 * int0(r.level) + Math.floor(int0(r.meta?.perfectRounds) / 2));
}
