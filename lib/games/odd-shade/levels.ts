/**
 * Odd Shade's Levels path (docs/GAME_CONTRACT.md §11, .ops/depth/odd-shade.md Slice 1): 6 worlds × 18 levels = 108.
 * Pure data + rules: the component plays `level.params.boards`, core computes the medal with `medalFor`.
 *
 * Each world teaches one twist (Patch, Pair, Shape, Which Way, Ramp, Grain): tier 1 at level 1 and tier 2 at
 * level 10, each with the core twist card. A level is a fixed list of boards; board content is drawn from the
 * run's seed, which core changes on every try, so a retry never replays the same boards.
 *
 * Difficulty is measured in "eq" (equivalent Classic level, logic.ts `stageParams`). Inside a world every level's
 * eq range starts and ends at or above the previous level's: never a step back, only small steps forward. Hard
 * levels (5, 9, 14) take a slightly bigger step and are longer; the boss (18) is the longest and widest.
 *
 * Medals (3 hearts, clear every board to pass): bronze = cleared, silver = cleared with at most 1 miss,
 * gold = cleared with no miss. A miss is a wrong tap or a timeout.
 */
import { hashString, mulberry32, type LevelDef, type LevelKind, type LevelsDef, type MedalTier, type RunStats } from '@/lib/games/core';
import type { BoardSpec, Tier, TwistId } from './twists';

export interface World {
  id: string;
  twist: Exclude<TwistId, 'core'>;
  /** 4 `HUES` indices (logic.ts). */
  palette: readonly number[];
  /** Base difficulty in eq. */
  base: number;
}

/** depth doc 1.2, Slice 1 (worlds 1–6). */
export const WORLDS: readonly World[] = [
  { id: 'harbour', twist: 'patch', palette: [6, 7, 5, 8], base: 10 },
  { id: 'orchard', twist: 'pair', palette: [4, 5, 3, 1], base: 12 },
  { id: 'kiln', twist: 'shape', palette: [1, 2, 0, 3], base: 14 },
  { id: 'dusk', twist: 'way', palette: [9, 10, 11, 0], base: 15 },
  { id: 'dunes', twist: 'ramp', palette: [3, 2, 1, 4], base: 16 },
  { id: 'granite', twist: 'grain', palette: [8, 9, 6, 10], base: 17 },
];

/** Mix weights (sum 100) for each board: this world's twist at tier 1 / tier 2, a previous world's twist, classic. */
type Mix = readonly [t1: number, t2: number, prev: number, core: number];
interface Slot {
  kind: LevelKind;
  boards: number;
  /** eq offsets from the world's base for the first and last board (linear in between). */
  from: number;
  to: number;
  mix: Mix | 'boss';
}

/** The 18 levels of every world. `from` and `to` never go down: each level is a little harder than the last. */
export const SLOTS: readonly Slot[] = [
  { kind: 'normal', boards: 8, from: -4, to: -2, mix: [100, 0, 0, 0] }, //  1 learn tier 1 (twist card)
  { kind: 'normal', boards: 10, from: -3, to: 0, mix: [100, 0, 0, 0] }, //  2
  { kind: 'normal', boards: 10, from: -2, to: 1, mix: [100, 0, 0, 0] }, //  3
  { kind: 'normal', boards: 12, from: -1, to: 2, mix: [70, 0, 0, 30] }, //  4
  { kind: 'hard', boards: 14, from: 0, to: 4, mix: [60, 0, 20, 20] }, //    5 hard
  { kind: 'normal', boards: 12, from: 0, to: 4, mix: [50, 0, 50, 0] }, //   6
  { kind: 'normal', boards: 12, from: 1, to: 4, mix: [100, 0, 0, 0] }, //   7
  { kind: 'normal', boards: 12, from: 1, to: 5, mix: [50, 0, 50, 0] }, //   8
  { kind: 'hard', boards: 14, from: 2, to: 6, mix: [50, 0, 30, 20] }, //    9 hard
  { kind: 'normal', boards: 10, from: 2, to: 6, mix: [0, 100, 0, 0] }, //  10 learn tier 2 (twist card)
  { kind: 'normal', boards: 12, from: 2, to: 6, mix: [0, 100, 0, 0] }, //  11
  { kind: 'normal', boards: 12, from: 3, to: 7, mix: [35, 35, 30, 0] }, // 12
  { kind: 'normal', boards: 12, from: 3, to: 7, mix: [0, 100, 0, 0] }, //  13
  { kind: 'hard', boards: 16, from: 4, to: 9, mix: [30, 40, 30, 0] }, //   14 hard
  { kind: 'normal', boards: 12, from: 4, to: 9, mix: [0, 60, 40, 0] }, //  15
  { kind: 'normal', boards: 14, from: 5, to: 9, mix: [35, 35, 30, 0] }, // 16
  { kind: 'normal', boards: 14, from: 5, to: 10, mix: [0, 100, 0, 0] }, // 17
  { kind: 'boss', boards: 20, from: 5, to: 12, mix: 'boss' }, //           18 boss
];
export const PER_WORLD = SLOTS.length;
export const LEVEL_COUNT = WORLDS.length * PER_WORLD;
/** Two-target twists take longer per board, so their levels have fewer boards. */
export const BOARDS_PCT: Partial<Record<TwistId, number>> = { pair: 85 };
/** Level slots (1-based) whose twist card teaches tier 1 / tier 2. */
export const LEARN_T1 = 1, LEARN_T2 = 10;

export interface ShadeLevelParams {
  world: number;
  slot: number;
  /** The world's palette (`GenOpts.palette`). */
  palette: readonly number[];
  boards: readonly BoardSpec[];
  /** eq of the first and the last board. */
  eqFrom: number;
  eqTo: number;
}

/** The twist card id of a world's tier: 'patch' / 'patch2' … (strings `twist.<id>.title/body`). */
export const twistKey = (twist: TwistId, tier: Tier) => (tier === 1 ? twist : `${twist}2`);
export const TWIST_KEYS: readonly string[] = WORLDS.flatMap((w) => [twistKey(w.twist, 1), twistKey(w.twist, 2)]);

const levelId = (w: number, i: number) => `w${w}-${String(i).padStart(2, '0')}`;

/** One draw against cumulative integer weights: index 0 T1 · 1 T2 · 2 previous · 3 classic. */
function weighted(r: () => number, mix: Mix): number {
  const x = r() * 100;
  let cum = 0;
  for (let k = 0; k < 4; k++) {
    cum += mix[k]!;
    if (x < cum) return k;
  }
  return 3;
}
/** Boss: blocks of 4 boards: T1 · previous · T2 · (T2 or previous) · T2. */
function bossPick(k: number, r: () => number): number {
  const block = Math.floor(k / 4);
  return block === 0 ? 0 : block === 1 ? 2 : block === 2 ? 1 : block === 3 ? (r() < 0.5 ? 1 : 2) : 1;
}

/** The boards of level `i` (1-based slot) of world `w` (1-based). Same for everyone (seeded by the level id). */
export function levelBoards(w: number, i: number): BoardSpec[] {
  const world = WORLDS[w - 1]!, slot = SLOTS[i - 1]!;
  const r = mulberry32(hashString(`odd-shade:levels:v1:${w}-${i}`));
  const learned = WORLDS.slice(0, w - 1).map((x) => x.twist);
  const n = Math.max(6, Math.round((slot.boards * (BOARDS_PCT[world.twist] ?? 100)) / 100));
  const boards: BoardSpec[] = [];
  for (let k = 0; k < n; k++) {
    const eq = Math.max(1, world.base + slot.from + Math.round(((slot.to - slot.from) * k) / Math.max(1, n - 1)));
    const pick = slot.mix === 'boss' ? bossPick(k, r) : weighted(r, slot.mix);
    let twist: TwistId = world.twist;
    let tier: Tier = pick === 1 ? 2 : 1;
    if (pick === 2) {
      if (learned.length) {
        twist = learned[Math.floor(r() * learned.length)]!;
        tier = r() < 0.5 ? 1 : 2;
      } else twist = 'core';
    }
    if (pick === 3 || twist === 'core') {
      twist = 'core';
      tier = 1;
    }
    boards.push({ eq, twist, tier });
  }
  // Learning levels open on the new rule: board 1 is always this world's twist at the tier being taught.
  if (i === LEARN_T1 || i === LEARN_T2) boards[0] = { ...boards[0]!, twist: world.twist, tier: i === LEARN_T1 ? 1 : 2 };
  return boards;
}

/** Level n (1-based, 1..108). */
export function shadeLevel(n: number): LevelDef<ShadeLevelParams> {
  const w = Math.ceil(n / PER_WORLD);
  const i = n - (w - 1) * PER_WORLD;
  const world = WORLDS[w - 1]!, slot = SLOTS[i - 1]!;
  const boards = levelBoards(w, i);
  return {
    id: levelId(w, i),
    world: w,
    index: n,
    kind: slot.kind,
    // Levels 1–9 use the tier-1 rule, 10–18 the tier-2 rule: each card shows once, the first time.
    twist: twistKey(world.twist, i < LEARN_T2 ? 1 : 2),
    params: { world: w, slot: i, palette: world.palette, boards, eqFrom: boards[0]!.eq, eqTo: boards.at(-1)!.eq },
  };
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** 0 failed · 1 bronze: cleared · 2 silver: cleared with ≤ 1 miss · 3 gold: cleared with no miss. */
export function shadeMedal(_level: LevelDef<ShadeLevelParams>, stats: RunStats): MedalTier {
  if (num(stats.cleared) !== 1) return 0;
  const misses = num(stats.misses);
  return misses === 0 ? 3 : misses <= 1 ? 2 : 1;
}

export const levels: LevelsDef<ShadeLevelParams> = {
  count: LEVEL_COUNT,
  level: shadeLevel,
  medalFor: shadeMedal,
  goals: (level, t) => [
    t('goal.clear', { count: level.params.boards.length }),
    t('goal.oneMiss'),
    t('goal.noMiss'),
  ],
  worldNames: WORLDS.map((_, k) => `world.${k + 1}`),
  twistIntro: (id, t) => ({ title: t(`twist.${id}.title`), body: t(`twist.${id}.body`) }),
};
