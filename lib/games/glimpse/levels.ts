/**
 * Glimpse's Levels path (docs/GAME_CONTRACT.md §11): 5 worlds × 20 levels, one new twist per world
 * (the Slice 1 twists of .ops/depth/glimpse.md, in its world order).
 *
 *   World 1 "First Light"   base rounds; Shapes from level 11
 *   World 2 "Quarter Turn"  Turn: the grid turns after the flash
 *   World 3 "Noise"         Decoys: hollow squares are decoys
 *   World 4 "Reflection"    Mirror: the grid flips after the flash
 *   World 5 "Negative"      Negative: tap the tiles that stayed dark
 *
 * A level is a short run of 3–7 rounds with 3 hearts. Each round has a nominal level L (the classic difficulty scale;
 * twists are calibrated so a twist round at L feels like a classic round at L). Inside a world every level's
 * lowest L, highest L, round count and twist variant are non-decreasing (test/levels.test.ts), so each level is a
 * little harder than the last. Every 5th level is Hard (2 misses cost a heart), the 20th is the Boss (7 rounds, 2
 * misses). A new world starts lower than the boss before it. Earlier twists come back mixed in later.
 *
 * Medals (stats from the run, see `medalFor`): bronze = clear the level; silver = without losing a heart;
 * gold = no heart lost and at most ⌊rounds / 4⌋ misses in the whole level (0 on 3-round levels).
 */
import type { LevelDef, LevelKind, LevelsDef, MedalTier, RunStats, Translator } from '@/lib/games/core';
import type { RoundSlot } from './logic';
import type { LevelRunParams } from './levelRun';
import { TWISTS, type TwistId, type Variant } from './twists';

export interface GlimpseLevelParams extends LevelRunParams {
  /** Lowest and highest nominal level of the rounds. */
  lo: number;
  hi: number;
  /** Most misses (whole level, no heart lost) for gold. */
  goldMisses: number;
}

export const WORLDS = 5;
export const PER_WORLD = 20;
export const LEVEL_COUNT = WORLDS * PER_WORLD;
export const HARD_AT = [4, 9, 14] as const; // 0-based positions in a world: levels 5, 10, 15
export const BOSS_AT = PER_WORLD - 1;
export const BOSS_ROUNDS = 7;
/** World 1 teaches Shapes from this position (level 11). */
export const W1_SHAPES_FROM = 10;

/** Per world: the twist it teaches, the highest L of its first level, and how far that rises over the world. */
const WORLD_CURVE: ReadonlyArray<{ twist: TwistId; hi0: number; span: number }> = [
  { twist: 'shapes', hi0: 2, span: 6 }, // 2 → 8
  { twist: 'rotate', hi0: 4, span: 6 }, // 4 → 10
  { twist: 'decoys', hi0: 5, span: 6 }, // 5 → 11
  { twist: 'mirror', hi0: 5, span: 6 }, // 5 → 11
  { twist: 'negative', hi0: 6, span: 7 }, // 6 → 13
];

export const worldTwist = (world: number): TwistId => WORLD_CURVE[world - 1]!.twist;

/** The twist a level teaches/uses (the core twist card shows the first time one appears). */
export function levelTwist(world: number, i: number): TwistId | undefined {
  if (world === 1) return i >= W1_SHAPES_FROM ? 'shapes' : undefined;
  return worldTwist(world);
}

export function levelKind(i: number): LevelKind {
  return i === BOSS_AT ? 'boss' : (HARD_AT as readonly number[]).includes(i) ? 'hard' : 'normal';
}

/** Variant of the world's twist: v0 for the first 7 levels, v1 up to 14, v2 after (half turns, flips, more decoys). */
export const variantAt = (i: number): Variant => (i < 7 ? 0 : i < 14 ? 1 : 2);

/** Round count: 3 → 6 in steps of one every 6 levels; the boss plays 7. */
export const roundsAt = (i: number, world = 2) => {
  if (i === BOSS_AT) return BOSS_ROUNDS;
  const base = 3 + Math.floor(i / 6);
  return world === 1 ? Math.max(base, W1_EARLY[Math.min(i, W1_EARLY.length - 1)]!.rounds) : base;
};

/** World 1's first five levels (the rest follow the world's curve): each is a small step above the one before. */
const W1_EARLY: ReadonlyArray<{ rounds: number; lo: number; hi: number }> = [
  { rounds: 3, lo: 1, hi: 2 },
  { rounds: 4, lo: 1, hi: 2 },
  { rounds: 4, lo: 1, hi: 3 },
  { rounds: 5, lo: 1, hi: 3 },
  { rounds: 5, lo: 2, hi: 4 }, // level 5 is Hard (2 misses cost a heart)
];

/** The nominal level range of level i (0-based) of `world`. */
export function rangeAt(world: number, i: number): { lo: number; hi: number } {
  const c = WORLD_CURVE[world - 1]!;
  const hi = c.hi0 + Math.floor((i * c.span) / (PER_WORLD - 1));
  const lo = Math.max(1, c.hi0 - 1 + Math.floor((i * 4) / (PER_WORLD - 1)));
  if (world === 1) {
    const e = W1_EARLY[Math.min(i, W1_EARLY.length - 1)]!;
    const h = Math.max(hi, e.hi);
    return { lo: Math.min(Math.max(lo, e.lo), h), hi: h };
  }
  return { lo: Math.min(lo, hi), hi };
}

/** Twists met in earlier worlds (world order). */
const earlierTwists = (world: number): TwistId[] => TWISTS.slice(0, world - 1);

/**
 * Which twist each round uses: `N` the world's new twist, `B` base, `E` an earlier twist.
 *   world 1: base only, then Shapes alone (11–15), then Shapes/base alternating, boss S B S B S B S
 *   world 2+: N only (1–5), N/B alternating (6–10), N E N B … (11–19), boss N E N B N E N
 */
function mixAt(world: number, i: number, rounds: number): Array<'N' | 'B' | 'E'> {
  if (world === 1) {
    if (i < W1_SHAPES_FROM) return Array(rounds).fill('B');
    if (i < 15) return Array(rounds).fill('N');
    return Array.from({ length: rounds }, (_, j) => (j % 2 ? 'B' : 'N'));
  }
  if (i === BOSS_AT) return ['N', 'E', 'N', 'B', 'N', 'E', 'N'];
  if (i < 5) return Array(rounds).fill('N');
  if (i < 10) return Array.from({ length: rounds }, (_, j) => (j % 2 ? 'B' : 'N'));
  return Array.from({ length: rounds }, (_, j) => (['N', 'E', 'N', 'B'] as const)[j % 4]!);
}

export function glimpseLevel(n: number): LevelDef<GlimpseLevelParams> {
  const index = Math.max(1, Math.min(LEVEL_COUNT, Math.floor(n) || 1));
  const world = Math.ceil(index / PER_WORLD);
  const i = (index - 1) % PER_WORLD;
  const kind = levelKind(i);
  const rounds = roundsAt(i, world);
  const { lo, hi } = rangeAt(world, i);
  const pool = earlierTwists(world);
  const v = variantAt(i);
  let e = 0;
  const slots: RoundSlot[] = mixAt(world, i, rounds).map((m, j) => {
    const L = lo + Math.round((j * (hi - lo)) / (rounds - 1));
    if (m === 'B') return { twist: null, L, v: 0 };
    if (m === 'E') return { twist: pool[(i + e++) % pool.length]!, L, v: 0 };
    return { twist: worldTwist(world), L, v: world === 1 ? 0 : v };
  });
  return {
    id: `w${world}-${String(i + 1).padStart(2, '0')}`,
    world,
    index,
    kind,
    twist: levelTwist(world, i),
    params: { slots, misses: kind === 'normal' ? 3 : 2, lo, hi, goldMisses: Math.floor(rounds / 4) },
  };
}

const num = (s: RunStats, k: string) => (Number.isFinite(s[k]) ? Number(s[k]) : 0);

export function glimpseMedal(level: LevelDef<GlimpseLevelParams>, stats: RunStats): MedalTier {
  if (num(stats, 'won') !== 1) return 0;
  if (num(stats, 'heartsLost') > 0) return 1;
  return num(stats, 'misses') <= level.params.goldMisses ? 3 : 2;
}

export function glimpseGoals(level: LevelDef<GlimpseLevelParams>, t: Translator): [string, string, string] {
  const g = level.params.goldMisses;
  return [
    t('goal.clear', { count: level.params.slots.length }),
    t('goal.noHeart'),
    g === 0 ? t('goal.flawless') : t('goal.fewMisses', { count: g }),
  ];
}

export const WORLD_NAMES = ['world.1', 'world.2', 'world.3', 'world.4', 'world.5'] as const;

export const levels: LevelsDef<GlimpseLevelParams> = {
  count: LEVEL_COUNT,
  level: glimpseLevel,
  medalFor: glimpseMedal,
  goals: glimpseGoals,
  stats: (r) => ({
    score: r.score,
    durationMs: r.durationMs,
    won: Number(r.meta?.won ?? 0) || 0,
    heartsLost: Number(r.meta?.heartsLost ?? 0) || 0,
    misses: Number(r.meta?.misses ?? 0) || 0,
  }),
  worldNames: WORLD_NAMES,
  twistIntro: (id, t) => ({ title: t(`twist.${id}.title`), body: t(`twist.${id}.body`) }),
};
