/**
 * Number Recall twists (Levels only): what a board shows and when recall opens. Pure, seeded, no DOM.
 * Spec: .ops/depth/number-recall.md §1.4, §2.0, §2.1 (slice 1: countdown, either, hold, gaps, gapsNeg, decoy, look,
 * flash, snap). Classic and the Daily never come here: they keep logic.ts and its frozen `layoutFor`.
 *
 * Tap order is the engine: a tile's logical value is its position in the tap order (1..n). Twists only change the
 * faces drawn on the tiles, the extra decoy tiles, the study limit and a hold before recall opens.
 */
import { hashString, mulberry32 } from '@/lib/games/core';
import { ADJ_CAP, adjacentPairs, BAND_FIRST, BAND_RETRY, crossings, spanConfig, studyLimitMs } from './logic';

export type Mod = 'countdown' | 'either' | 'hold' | 'gaps' | 'gapsNeg' | 'decoy' | 'look' | 'flash' | 'snap';
export const MODS: readonly Mod[] = ['countdown', 'either', 'hold', 'gaps', 'gapsNeg', 'decoy', 'look', 'flash', 'snap'];

/** Effective-span surcharge per mod (decoy / look: per decoy). Depth doc §1.4, v1 estimates. */
export const LOAD: Readonly<Record<Mod, number>> = {
  countdown: 0.5, either: 0.75, hold: 0.5, gaps: 0.75, gapsNeg: 1.0, decoy: 0.35, look: 0.5, flash: 1.0, snap: 2.0,
};
/** Each extra mod on one board. */
export const COMBO_LOAD = 0.25;
export const HOLD_MS = 2000, HOLD_EASY_MS = 1000;
export const EASY_FLASH_FACTOR = 1.3;
/** Untimed (flash) clears earn the GDD's credit rate instead of a speed bonus. */
export const FLASH_SPEED_PER_N = 4;
/** Max share of the grid that targets + decoys may fill. */
export const MAX_DENSITY = 0.7;

/** One board of a level: how many numbers, which twists, how many decoys. */
export interface BoardPlan {
  n: number;
  mods: readonly Mod[];
  decoys: number;
}

export function boardLoad(plan: Pick<BoardPlan, 'mods' | 'decoys'>): number {
  let l = 0;
  for (const m of plan.mods) l += m === 'decoy' || m === 'look' ? LOAD[m] * plan.decoys : LOAD[m];
  return l + Math.max(0, plan.mods.length - 1) * COMBO_LOAD;
}

/** n + load: the board's difficulty in "plain numbers". */
export function effectiveSpan(plan: BoardPlan): number {
  return plan.n + boardLoad(plan);
}

export function isTimed(mods: readonly Mod[]): boolean {
  return !mods.includes('flash') && !mods.includes('snap');
}

/**
 * Study limit of a board (flash / snap: the auto-hide time), × the level's `scale` (a little shorter every level).
 * The Easier version gets flashes × 1.3 and the full study limit.
 */
export function boardStudyLimitMs(plan: BoardPlan, scale = 1, assist = false): number {
  const { n, mods } = plan;
  // flashes are already short: they shrink half as fast as study limits
  const f = assist ? EASY_FLASH_FACTOR : (1 + scale) / 2;
  if (mods.includes('snap')) return Math.round((300 + 200 * n) * f);
  if (mods.includes('flash')) return Math.round((400 + 300 * n) * f);
  return Math.round(studyLimitMs(Math.min(25, Math.ceil(effectiveSpan(plan) - 1e-9))) * (assist ? 1 : scale));
}

/** Gold's study-time target for one board: half its limit. Untimed boards have none. */
export function boardParMs(plan: BoardPlan, scale = 1): number {
  return isTimed(plan.mods) ? Math.floor(boardStudyLimitMs(plan, scale) / 2) : 0;
}

export function maxDecoys(n: number): number {
  const { cols, rows } = spanConfig(n);
  return Math.floor(MAX_DENSITY * cols * rows) - n;
}

// ---------------------------------------------------------------- layout (new key prefix; layoutFor stays frozen)

export interface JourneyLayout {
  /** Tap path: cells[k] = grid index of tap k+1. */
  cells: number[];
  /** Every other cell, in shuffled order (decoys sit on rest[0..d-1]). */
  rest: number[];
  tries: number;
}

/** GDD §5.3 layout loop under a Levels key; also returns the unused cells. Depth doc §1.4 goldens. */
export function journeyLayout(key: string, n: number, band: 'first' | 'retry'): JourneyLayout {
  const { cols, rows } = spanConfig(n);
  const r = mulberry32(hashString(key));
  const [lo, hi] = (band === 'first' ? BAND_FIRST : BAND_RETRY)[n - 4]!;
  const cap = ADJ_CAP[n - 4]!;
  let best: JourneyLayout | null = null;
  let bestDist = Infinity;
  for (let t = 0; t < 64; t++) {
    const pool = Array.from({ length: cols * rows }, (_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    const cells = pool.slice(0, n);
    const x = crossings(cells, cols), a = adjacentPairs(cells, cols);
    const d = Math.max(0, lo - x, x - hi) + Math.max(0, a - cap);
    if (d === 0) return { cells, rest: pool.slice(n), tries: t + 1 };
    if (d < bestDist) {
      best = { cells, rest: pool.slice(n), tries: 64 };
      bestDist = d;
    }
  }
  return best!;
}

// ---------------------------------------------------------------- faces

/** Ascending gap values (§2.1 T3): strictly increasing, at least ⌈n/2⌉ steps bigger than 1. */
export function gapValues(n: number, fr: () => number): number[] {
  const S = n <= 8 ? 6 : 4;
  const v = [1 + Math.floor(fr() * 5)];
  for (let k = 1; k < n; k++) v.push(v[k - 1]! + 1 + Math.floor(fr() * S));
  const need = Math.ceil(n / 2);
  let skips = 0;
  for (let k = 1; k < n; k++) if (v[k]! - v[k - 1]! > 1) skips++;
  for (let k = 1; k < n && skips < need; k++) {
    if (v[k]! - v[k - 1]! === 1) {
      for (let j = k; j < n; j++) v[j]! += 1;
      skips++;
    }
  }
  return v;
}

/** Gap values shifted below zero: ≥ 2 negatives and ≥ 2 values ≥ 0. */
export function gapNegValues(n: number, fr: () => number): number[] {
  const v = gapValues(n, fr);
  const z = 1 + Math.floor(fr() * (n - 3));
  const shift = v[z]! + 1;
  return v.map((x) => x - shift);
}

export interface NrBoard {
  plan: BoardPlan;
  n: number;
  cols: number;
  rows: number;
  /** Tap path: cells[k] = grid cell of tap k+1. */
  cells: number[];
  /** faces[k] = the number drawn on tap k+1's tile. */
  faces: number[];
  decoyCells: number[];
  /** null = a striped trap (no digit); a number = a faded fake copying a real face. */
  decoyFaces: (number | null)[];
  /** 'down' = the biggest number goes first. */
  dir: 'up' | 'down';
  holdMs: number;
  timed: boolean;
  studyLimitMs: number;
}

/**
 * Build one board. `key` identifies (level, board, try); the same key always gives the same board, for everyone.
 * Faces and decoys come from their own stream (`key|f`), independent of the layout's tries.
 */
export function makeBoard(plan: BoardPlan, key: string, band: 'first' | 'retry', scale = 1, assist = false): NrBoard {
  const { n, mods } = plan;
  const { cols, rows } = spanConfig(n);
  const layout = journeyLayout(key, n, band);
  const fr = mulberry32(hashString(`${key}|f`));
  let values = mods.includes('gapsNeg') ? gapNegValues(n, fr) : mods.includes('gaps') ? gapValues(n, fr) : Array.from({ length: n }, (_, k) => k + 1);
  let dir: 'up' | 'down' = 'up';
  if (mods.includes('countdown')) dir = 'down';
  else if (mods.includes('either')) dir = fr() < 0.5 ? 'up' : 'down';
  if (dir === 'down') values = values.slice().reverse();

  const d = Math.max(0, Math.min(plan.decoys, maxDecoys(n), layout.rest.length));
  const decoyCells = layout.rest.slice(0, d);
  let decoyFaces: (number | null)[] = decoyCells.map(() => null);
  if (mods.includes('look')) {
    // distinct targets to copy: a partial Fisher–Yates over the tap indices
    const idx = Array.from({ length: n }, (_, k) => k);
    for (let i = 0; i < d; i++) {
      const j = i + Math.floor(fr() * (n - i));
      const tmp = idx[i]!;
      idx[i] = idx[j]!;
      idx[j] = tmp;
    }
    decoyFaces = decoyCells.map((_, i) => values[idx[i]!]!);
  }
  const holdMs = mods.includes('hold') ? (assist ? HOLD_EASY_MS : HOLD_MS) : 0;
  return {
    plan, n, cols, rows, cells: layout.cells, faces: values, decoyCells, decoyFaces, dir, holdMs,
    timed: isTimed(mods), studyLimitMs: boardStudyLimitMs(plan, scale, assist),
  };
}

/** A face as text: Latin digits, a real minus sign (U+2212). */
export function faceText(v: number): string {
  return v < 0 ? `−${-v}` : String(v);
}

