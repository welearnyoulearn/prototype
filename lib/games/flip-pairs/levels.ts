/**
 * Flip Pairs' Levels path: 5 worlds × 20 levels (docs/GAME_CONTRACT.md §11; `.ops/depth/flip-pairs.md` §2, Slice 1).
 * Pure data + rules: the component plays `level.params`; core asks `medalFor` which medal a run earned.
 *
 *   World 1 "Opening Hand"  the plain game on a move budget; shared colours from level 11
 *   World 2 "Sleight"       Swap: two face-down cards trade places every 3rd move (every 2nd from level 13)
 *   World 3 "Lock & Key"    Keys: locked cards open when the key pair is matched; Swap joins from level 11
 *   World 4 "Wild Card"     Joker: a joker clears any pair (a calmer world); Keys join from level 11
 *   World 5 "Grand Table"   Swap + Keys together at full strength, up to the full 6×6
 *
 * Every world: level 1 is easy (a twist world's level 1 is its demo: no budget, can't fail), each level is a
 * little harder than the one before (a bigger board, a tighter budget, a less forgiving twist, never easier on
 * any of them), levels 5, 10 and 15 are HARD spikes, and level 20 is a 3-board boss with one shared budget.
 *
 * Medals come from moves, the game's own stat: bronze = clear within the budget, silver = at most `par2`
 * moves, gold = at most `par3`, the perfect-memory worst case (so luck can never take gold from perfect play).
 */
import type { LevelDef, LevelKind, LevelsDef, MedalTier, RunStats, Translator } from '@/lib/games/core';
import { boardPar3, pairsOf, type BoardSpec, type LevelParams } from './twists';

export const WORLDS = 5;
export const PER_WORLD = 20;
export const LEVEL_COUNT = WORLDS * PER_WORLD;
export const HARD_AT: readonly number[] = [5, 10, 15];
export const BOSS_AT = PER_WORLD;

/** Board sizes, smallest first (the Easier version drops one step). */
export const SIZES = {
  a: [2, 3],
  b: [2, 4],
  c: [3, 4],
  d: [4, 4],
  e: [3, 6],
  f: [4, 5],
  g: [4, 6],
  h: [5, 6],
  i: [6, 6],
} as const satisfies Record<string, readonly [number, number]>;
export type Size = keyof typeof SIZES;
const SIZE_ORDER = Object.keys(SIZES) as Size[];

/** A typical player's median moves by pairs on the board (`.ops/depth/flip-pairs-sim`, appendix). */
export const TYPICAL_MOVES: Readonly<Record<number, number>> = { 3: 5, 4: 7, 6: 11, 8: 16, 9: 19, 10: 22, 12: 29, 15: 40, 18: 52 };

/** Twist cost on a typical player's moves (sim appendix: Keys ≈ +2 %, Joker ≈ −20 %, shared colours ≈ +5 %). */
function typicalMoves(b: BoardSpec): number {
  const base = TYPICAL_MOVES[pairsOf(b)] ?? 3 * pairsOf(b);
  return base * (b.lockShare > 0 ? 1.02 : 1) * (b.joker ? 0.8 : 1) * (b.sharedColours ? 1.05 : 1);
}

/** One row of a world's table. */
interface Row {
  /** Board size, or three sizes for the boss. */
  size: Size | readonly [Size, Size, Size];
  /** Budget ÷ typical moves; Infinity = the demo (no budget). */
  slack: number;
  peek?: number;
  swap?: 0 | 2 | 3;
  locks?: 0 | 0.25 | 0.33 | 0.5;
  shared?: boolean;
}

const DEMO = Infinity;

// prettier-ignore
const W1: Row[] = [
  { size: 'a', slack: 2.0, peek: 2000 },
  { size: 'b', slack: 2.0, peek: 1800 },
  { size: 'b', slack: 1.9, peek: 1500 },
  { size: 'c', slack: 1.9, peek: 1500 },
  { size: 'd', slack: 1.6, peek: 1200 },                 // HARD
  { size: 'c', slack: 1.8, peek: 1200 },
  { size: 'c', slack: 1.7, peek: 1000 },
  { size: 'd', slack: 1.7, peek: 1000 },
  { size: 'd', slack: 1.6, peek: 800 },
  { size: 'f', slack: 1.4, peek: 600 },                  // HARD
  { size: 'd', slack: 1.6, peek: 800, shared: true },    // new: shared colours
  { size: 'd', slack: 1.55, peek: 600, shared: true },
  { size: 'e', slack: 1.55, peek: 600, shared: true },
  { size: 'e', slack: 1.5, peek: 400, shared: true },
  { size: 'g', slack: 1.35, peek: 0, shared: true },     // HARD
  { size: 'f', slack: 1.5, peek: 400, shared: true },
  { size: 'f', slack: 1.45, peek: 200, shared: true },
  { size: 'f', slack: 1.4, peek: 0, shared: true },
  { size: 'g', slack: 1.4, peek: 0, shared: true },
  { size: ['d', 'f', 'g'], slack: 1.3, peek: 0, shared: true }, // BOSS
];

// prettier-ignore
const W2: Row[] = [
  { size: 'c', slack: DEMO, peek: 1800, swap: 3 },       // demo: Swap
  { size: 'c', slack: 1.8, swap: 3 },
  { size: 'c', slack: 1.7, swap: 3 },
  { size: 'd', slack: 1.7, swap: 3 },
  { size: 'd', slack: 1.45, swap: 3 },                   // HARD
  { size: 'd', slack: 1.65, swap: 3 },
  { size: 'd', slack: 1.6, swap: 3 },
  { size: 'e', slack: 1.6, swap: 3 },
  { size: 'e', slack: 1.55, swap: 3 },
  { size: 'f', slack: 1.4, swap: 3 },                    // HARD
  { size: 'f', slack: 1.55, swap: 3, shared: true },
  { size: 'f', slack: 1.5, swap: 3, shared: true },
  { size: 'g', slack: 1.5, swap: 2, shared: true },      // swaps every 2nd move
  { size: 'g', slack: 1.45, swap: 2, shared: true },
  { size: 'h', slack: 1.35, swap: 2, shared: true },     // HARD
  { size: 'g', slack: 1.45, swap: 2, shared: true },
  { size: 'g', slack: 1.4, swap: 2, shared: true },
  { size: 'h', slack: 1.4, swap: 2, shared: true },
  { size: 'h', slack: 1.35, swap: 2, shared: true },
  { size: ['f', 'g', 'h'], slack: 1.3, swap: 2, shared: true }, // BOSS
];

// prettier-ignore
const W3: Row[] = [
  { size: 'c', slack: DEMO, peek: 1800, locks: 0.25 },   // demo: Keys
  { size: 'c', slack: 1.8, locks: 0.25, shared: true },
  { size: 'd', slack: 1.7, locks: 0.25, shared: true },
  { size: 'd', slack: 1.65, locks: 0.25, shared: true },
  { size: 'e', slack: 1.45, locks: 0.33, shared: true }, // HARD
  { size: 'e', slack: 1.6, locks: 0.33, shared: true },
  { size: 'e', slack: 1.55, locks: 0.33, shared: true },
  { size: 'f', slack: 1.55, locks: 0.33, shared: true },
  { size: 'f', slack: 1.5, locks: 0.33, shared: true },
  { size: 'g', slack: 1.4, locks: 0.33, shared: true },  // HARD
  { size: 'g', slack: 1.5, locks: 0.33, swap: 3, shared: true },   // Keys + Swap
  { size: 'g', slack: 1.5, locks: 0.33, swap: 3, shared: true },
  { size: 'g', slack: 1.45, locks: 0.5, swap: 3, shared: true },
  { size: 'h', slack: 1.45, locks: 0.5, swap: 3, shared: true },
  { size: 'h', slack: 1.35, locks: 0.5, swap: 3, shared: true },   // HARD
  { size: 'h', slack: 1.4, locks: 0.5, swap: 3, shared: true },
  { size: 'h', slack: 1.4, locks: 0.5, swap: 3, shared: true },
  { size: 'i', slack: 1.4, locks: 0.5, swap: 3, shared: true },
  { size: 'i', slack: 1.35, locks: 0.5, swap: 3, shared: true },
  { size: ['f', 'g', 'i'], slack: 1.3, locks: 0.5, swap: 3, shared: true }, // BOSS
];

// prettier-ignore
const W4: Row[] = [
  { size: 'c', slack: DEMO, peek: 1800, shared: true },  // demo: Joker
  { size: 'd', slack: 1.7, shared: true },
  { size: 'd', slack: 1.6, shared: true },
  { size: 'e', slack: 1.6, shared: true },
  { size: 'f', slack: 1.4, shared: true },               // HARD
  { size: 'f', slack: 1.55, shared: true },
  { size: 'f', slack: 1.5, shared: true },
  { size: 'g', slack: 1.5, shared: true },
  { size: 'g', slack: 1.45, shared: true },
  { size: 'h', slack: 1.35, shared: true },              // HARD
  { size: 'g', slack: 1.45, locks: 0.33, shared: true }, // Joker + Keys
  { size: 'g', slack: 1.45, locks: 0.33, shared: true },
  { size: 'h', slack: 1.45, locks: 0.33, shared: true },
  { size: 'h', slack: 1.4, locks: 0.33, shared: true },
  { size: 'i', slack: 1.3, locks: 0.5, shared: true },   // HARD
  { size: 'h', slack: 1.4, locks: 0.5, shared: true },
  { size: 'h', slack: 1.35, locks: 0.5, shared: true },
  { size: 'i', slack: 1.35, locks: 0.5, shared: true },
  { size: 'i', slack: 1.3, locks: 0.5, shared: true },
  { size: ['g', 'h', 'i'], slack: 1.25, locks: 0.5, shared: true }, // BOSS
];

// prettier-ignore
const W5: Row[] = [
  { size: 'f', slack: 1.6, swap: 3, locks: 0.33, shared: true },
  { size: 'f', slack: 1.55, swap: 3, locks: 0.33, shared: true },
  { size: 'g', slack: 1.55, swap: 3, locks: 0.33, shared: true },
  { size: 'g', slack: 1.5, swap: 3, locks: 0.33, shared: true },
  { size: 'h', slack: 1.35, swap: 2, locks: 0.5, shared: true },   // HARD
  { size: 'g', slack: 1.5, swap: 2, locks: 0.33, shared: true },
  { size: 'g', slack: 1.45, swap: 2, locks: 0.33, shared: true },
  { size: 'h', slack: 1.45, swap: 2, locks: 0.33, shared: true },
  { size: 'h', slack: 1.4, swap: 2, locks: 0.5, shared: true },
  { size: 'i', slack: 1.3, swap: 2, locks: 0.5, shared: true },    // HARD
  { size: 'h', slack: 1.4, swap: 2, locks: 0.5, shared: true },
  { size: 'h', slack: 1.35, swap: 2, locks: 0.5, shared: true },
  { size: 'i', slack: 1.35, swap: 2, locks: 0.5, shared: true },
  { size: 'i', slack: 1.3, swap: 2, locks: 0.5, shared: true },
  { size: 'i', slack: 1.2, swap: 2, locks: 0.5, shared: true },    // HARD
  { size: 'i', slack: 1.3, swap: 2, locks: 0.5, shared: true },
  { size: 'i', slack: 1.28, swap: 2, locks: 0.5, shared: true },
  { size: 'i', slack: 1.25, swap: 2, locks: 0.5, shared: true },
  { size: 'i', slack: 1.22, swap: 2, locks: 0.5, shared: true },
  { size: ['g', 'h', 'i'], slack: 1.2, swap: 2, locks: 0.5, shared: true }, // BOSS
];

export interface WorldDef {
  name: string;
  /** The new rule this world teaches (its card shows on the first level that has it). */
  twist?: TwistId;
  /** First level (1-based, inside the world) that carries the twist. */
  twistFrom: number;
  joker: boolean;
  rows: readonly Row[];
}

export type TwistId = 'colours' | 'swap' | 'keys' | 'joker';
export const TWISTS: readonly TwistId[] = ['colours', 'swap', 'keys', 'joker'];

export const WORLD_DEFS: readonly WorldDef[] = [
  { name: 'world.1', twist: 'colours', twistFrom: 11, joker: false, rows: W1 },
  { name: 'world.2', twist: 'swap', twistFrom: 1, joker: false, rows: W2 },
  { name: 'world.3', twist: 'keys', twistFrom: 1, joker: false, rows: W3 },
  { name: 'world.4', twist: 'joker', twistFrom: 1, joker: true, rows: W4 },
  { name: 'world.5', twistFrom: 0, joker: false, rows: W5 },
];

export interface FpLevelParams extends LevelParams {
  /** The world's twist on this level (for the in-game chip and the demo caption). */
  twist: TwistId | null;
}

function boardOf(size: Size, row: Row, joker: boolean, demo: boolean): BoardSpec {
  const [cols, rows] = SIZES[size];
  return {
    cols,
    rows,
    peekMs: row.peek ?? 0,
    swapEvery: row.swap ?? 0,
    lockShare: row.locks ?? 0,
    joker,
    // A demo keeps one colour per pair so only the new rule is new.
    sharedColours: !demo && (row.shared ?? false),
  };
}

/**
 * Budget = a typical player's moves × slack, never under gold + 2; silver sits between gold and the budget, at
 * least a third of the way down from the budget (a tight budget used to put silver at budget − 1: free with bronze).
 */
export function paramsFor(boards: BoardSpec[], slack: number, demo: boolean, twist: TwistId | null): FpLevelParams {
  const par3 = boards.reduce((n, b) => n + boardPar3(b), 0);
  const typical = boards.reduce((n, b) => n + typicalMoves(b), 0);
  const budget = Number.isFinite(slack) ? Math.max(par3 + 2, Math.ceil(typical * slack)) : null;
  const silverCap = budget == null ? Infinity : budget - Math.max(1, Math.ceil((budget - par3) / 3));
  const par2 = Math.max(par3 + 1, Math.min(Math.floor(1.4 * par3), silverCap));
  return { boards, budget, par3, par2, demo, slack, twist };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Level n (1-based) of the path. */
export function fpLevel(n: number): LevelDef<FpLevelParams> {
  if (!Number.isInteger(n) || n < 1 || n > LEVEL_COUNT) throw new RangeError(`no level ${n}`);
  const world = Math.ceil(n / PER_WORLD);
  const i = (n - 1) % PER_WORLD; // 0-based inside the world
  const w = WORLD_DEFS[world - 1] as WorldDef;
  const row = w.rows[i] as Row;
  const kind: LevelKind = i + 1 === BOSS_AT ? 'boss' : HARD_AT.includes(i + 1) ? 'hard' : 'normal';
  const demo = row.slack === DEMO;
  const sizes = typeof row.size === 'string' ? [row.size] : [...row.size];
  const boards = sizes.map((sz) => boardOf(sz, row, w.joker, demo));
  const twist = w.twist && w.twistFrom > 0 && i + 1 >= w.twistFrom ? w.twist : undefined;
  return {
    id: `w${world}-${pad(i + 1)}`,
    world,
    index: n,
    kind,
    ...(twist ? { twist } : {}),
    params: paramsFor(boards, row.slack, demo, twist ?? null),
  };
}

export const LEVELS: readonly LevelDef<FpLevelParams>[] = Array.from({ length: LEVEL_COUNT }, (_, i) => fpLevel(i + 1));

/** One size smaller (2×3 stays 2×3), as long as the board still fits its key pair and joker. */
function smaller(b: BoardSpec): BoardSpec {
  const at = SIZE_ORDER.findIndex((s) => SIZES[s][0] === b.cols && SIZES[s][1] === b.rows);
  const target = SIZE_ORDER[Math.max(0, at - 1)] as Size;
  const [cols, rows] = SIZES[target];
  const next = { ...b, cols, rows };
  const minPairs = 1 + (b.lockShare > 0 ? 1 : 0) + (b.joker ? 1 : 0);
  return pairsOf(next) >= minPairs + 1 ? next : b;
}

/**
 * The Easier version (after 3 fails): every board one size smaller, a 1.2 s peek, swaps every 3rd move at most,
 * the same rules otherwise. The budget keeps its slack. Core caps the medal at bronze.
 */
export function easierParams(p: FpLevelParams): FpLevelParams {
  const boards = p.boards.map((b) => ({ ...smaller(b), peekMs: Math.max(b.peekMs, 1200), swapEvery: b.swapEvery ? (3 as const) : (0 as const) }));
  const slack = Number.isFinite(p.slack) ? p.slack : Infinity;
  return paramsFor(boards, slack, p.demo, p.twist);
}

/** Bronze = cleared within the budget; silver = at most `par2` moves; gold = at most `par3` moves. */
export function fpMedal(level: LevelDef<FpLevelParams>, stats: RunStats): MedalTier {
  if (stats.cleared !== 1) return 0;
  const moves = stats.moves ?? Infinity;
  const p = level.params;
  if (p.budget != null && moves > p.budget) return 0;
  if (moves <= p.par3) return 3;
  if (moves <= p.par2) return 2;
  return 1;
}

export function fpGoals(level: LevelDef<FpLevelParams>, t: Translator): [string, string, string] {
  const p = level.params;
  return [
    p.budget == null ? t('goal.clearAny') : t('goal.clear', { count: p.budget }),
    t('goal.moves', { count: p.par2 }),
    t('goal.moves', { count: p.par3 }),
  ];
}

export const levels: LevelsDef<FpLevelParams> = {
  list: LEVELS,
  medalFor: fpMedal,
  goals: fpGoals,
  worldNames: WORLD_DEFS.map((w) => w.name),
  twistIntro: (id, t) => ({ title: t(`twist.${id}.title`), body: t(`twist.${id}.body`) }),
};

// ---------------------------------------------------------------- difficulty (for the tests and tuning)

/** Every knob of a level that makes it harder, as "higher = harder" numbers. */
export function difficulty(p: LevelParams) {
  const biggest = p.boards.reduce((m, b) => Math.max(m, pairsOf(b)), 0);
  const first = p.boards[0] as BoardSpec;
  return {
    pairs: biggest,
    totalPairs: p.boards.reduce((n, b) => n + pairsOf(b), 0),
    tightness: Number.isFinite(p.slack) ? 1 / p.slack : 0,
    noPeek: -Math.max(...p.boards.map((b) => b.peekMs)),
    swapRate: first.swapEvery ? 1 / first.swapEvery : 0,
    locks: first.lockShare,
    sharedColours: first.sharedColours ? 1 : 0,
  };
}
