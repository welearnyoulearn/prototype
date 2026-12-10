/**
 * Number Recall's Levels path (docs/GAME_CONTRACT.md §11; design: .ops/depth/number-recall.md slice 1).
 * 4 worlds × 20 levels; each world teaches one twist (L1), its variant (L11), and combines them with a partner
 * taught earlier. Pure data + rules: the component plays `level.params.boards`, core asks `medalFor` for the medal.
 *
 *   World 1 Descent    countdown → either (▲/▼ per board), Hold taught on L17
 *   World 2 Intervals  gaps (numbers skip) → gapsNeg (below zero); partners countdown, hold
 *   World 3 Decoys     decoy (striped traps) → look (faded fakes); partners countdown, gaps
 *   World 4 Flash      flash (hides on its own) → snap (faster); partners countdown, decoy
 *
 * Difficulty = effective span (n + twist load, depth doc §1.4). Within a world it never goes down: the top board,
 * the sum over boards and the board count are all non-decreasing (test/levels.test.ts). The curve climbs ≈ 0.18
 * per level, hard levels (5, 10, 15) step up 0.3 and the boss (20) 0.5; the next levels hold that step, then climb.
 * Every world starts gentle again with a new rule (novelty, not size, carries the later worlds).
 *
 * Medals (from the run's own stats): bronze = clear every board; silver = at most 1 miss; gold = no miss and total
 * study time within par (half of each timed board's limit). Flash boards are untimed: there gold = no miss.
 */
import { formatDecimal, rampedParam, type LevelDef, type LevelKind, type LevelsDef, type MedalTier, type RunStats, type Translator } from '@/lib/games/core';
import { boardLoad, boardParMs, effectiveSpan, maxDecoys, MODS, type BoardPlan, type Mod } from './twists';

export interface NrLevelParams {
  boards: BoardPlan[];
  /** Study limits (and par) × this: 1 on L1, a little less every level, so no two levels in a row are equal. */
  studyScale: number;
  /** Gold's total study-time target (ms) over the timed boards; 0 = every board is untimed (gold = no miss). */
  parMs: number;
}

export const WORLDS = 4;
export const PER_WORLD = 20;
export const LEVEL_COUNT = WORLDS * PER_WORLD;
export const HARD_AT: readonly number[] = [5, 10, 15];
export const BOSS_AT = 20;

interface WorldDef {
  id: string;
  A: Mod;
  B: Mod;
  /** Partner (taught earlier) on L9 and L16/L18; null in world 1. */
  p9: Mod | null;
  p16: Mod | null;
  /** World 1 teaches Hold on L17 (on top of B). */
  c: Mod | null;
  boss: readonly (readonly Mod[])[];
}

export const WORLD_DEFS: readonly WorldDef[] = [
  { id: 'descent', A: 'countdown', B: 'either', p9: null, p16: null, c: 'hold',
    boss: [['countdown'], ['either'], ['countdown', 'hold'], ['either'], ['countdown']] },
  { id: 'gaps', A: 'gaps', B: 'gapsNeg', p9: 'countdown', p16: 'hold', c: null,
    boss: [['gaps'], ['gapsNeg'], ['gaps', 'countdown'], ['gapsNeg'], ['gaps', 'hold']] },
  { id: 'decoys', A: 'decoy', B: 'look', p9: 'countdown', p16: 'gaps', c: null,
    boss: [['decoy'], ['look'], ['decoy', 'gaps'], ['look'], ['decoy', 'countdown']] },
  { id: 'flash', A: 'flash', B: 'snap', p9: 'countdown', p16: 'decoy', c: null,
    boss: [['flash'], ['snap'], ['flash', 'countdown'], ['snap'], ['flash', 'decoy']] },
];

/** Boards' effective-span step inside one level (easiest first, hardest last). */
export const CLIMB = 0.75;
export const BASE_E = 5.0, PER_LEVEL_E = 0.16, HARD_E = 0.3, BOSS_E = 0.5;
/** Round n slightly down: the monotone fix-up below only ever adds numbers. */
const ROUND_BIAS = 0.2;
/** Study-limit scale: −1.2 % per level (L20 ≈ 0.77). */
export const STUDY_SCALE_BASE = 1, STUDY_SCALE_PER = -0.012, STUDY_SCALE_MIN = 0.75;

export function studyScaleOf(l: number): number {
  return Math.round(rampedParam(STUDY_SCALE_BASE, STUDY_SCALE_PER, STUDY_SCALE_MIN, l) * 1000) / 1000;
}

export function kindOf(l: number): LevelKind {
  return l === BOSS_AT ? 'boss' : HARD_AT.includes(l) ? 'hard' : 'normal';
}

/** The curve's target top-board effective span for level l of a world: climbs, steps up on hard/boss, never drops. */
export function targetSpan(l: number): number {
  let e = 0;
  for (let j = 1; j <= l; j++) {
    const k = kindOf(j);
    e = Math.max(e, BASE_E + PER_LEVEL_E * (j - 1) + (k === 'hard' ? HARD_E : k === 'boss' ? BOSS_E : 0));
  }
  return e;
}

export function boardCountOf(l: number): number {
  return l === BOSS_AT ? 5 : l >= 10 ? 4 : 3;
}

/** Decoys on a board with `mod` at level l (more traps as the world goes on). */
export function decoysFor(mod: 'decoy' | 'look', l: number): number {
  if (mod === 'look') return l <= 14 ? 2 : 3;
  return l <= 4 ? 2 : l <= 9 ? 3 : 4;
}

/** The mods of board k (0-based) of level l in world w. */
export function modsFor(w: number, l: number, k: number): Mod[] {
  const W = WORLD_DEFS[w - 1]!;
  const withP = (m: Mod, p: Mod | null): Mod[] => (p ? [m, p] : [m]);
  if (l === BOSS_AT) return [...W.boss[k]!];
  if (l <= 8 || l === 10) return [W.A];
  if (l === 9) return withP(W.A, W.p9);
  if (l <= 15) return [W.B];
  if (l === 16 || l === 18) return withP(W.B, W.p16);
  if (l === 17 && W.c) return [W.B, W.c];
  return [k % 2 === 0 ? W.A : W.B]; // 17 (worlds 2–4) and 19: A and B take turns
}

/** Decoys as a partner (on top of another twist) stay at 2, so a combo board never starts far above the curve. */
function decoysOf(mods: readonly Mod[], l: number): number {
  const partner = mods[0] !== 'decoy' && mods[0] !== 'look';
  if (mods.includes('decoy')) return partner ? 2 : decoysFor('decoy', l);
  if (mods.includes('look')) return partner ? 2 : decoysFor('look', l);
  return 0;
}

/** n for an effective-span target with these mods: never below 4, decoys always fit. */
function nFor(E: number, mods: readonly Mod[], decoys: number): number {
  let n = Math.max(4, Math.round(E - boardLoad({ mods, decoys }) - ROUND_BIAS));
  while (n > 4 && decoys > maxDecoys(n)) n--;
  return n;
}

/** The hardest board's effective span. */
export function topSpan(boards: readonly BoardPlan[]): number {
  return Math.max(...boards.map(effectiveSpan));
}
export function totalSpan(boards: readonly BoardPlan[]): number {
  return boards.reduce((s, b) => s + effectiveSpan(b), 0);
}

/** The raw boards of level l (before the monotone fix-up). */
function rawBoards(w: number, l: number): BoardPlan[] {
  const B = boardCountOf(l);
  const E = targetSpan(l);
  return Array.from({ length: B }, (_, k) => {
    const mods = modsFor(w, l, k);
    const decoys = decoysOf(mods, l);
    return { n: nFor(E - (B - 1 - k) * CLIMB, mods, decoys), mods, decoys };
  });
}

/** Easiest board first (stable), so a level always builds up to its hardest board. */
function sortBoards(boards: BoardPlan[]): BoardPlan[] {
  return boards.map((b, i) => ({ b, i })).sort((x, y) => effectiveSpan(x.b) - effectiveSpan(y.b) || x.i - y.i).map((x) => x.b);
}

const worldCache = new Map<number, BoardPlan[][]>();

/**
 * Every level's boards in world w. Integer n can round a level below the one before (a twist with a higher load
 * takes over), so each level is lifted, one number at a time, until its top board and its total are at least the
 * previous level's.
 */
export function worldBoards(w: number): BoardPlan[][] {
  const hit = worldCache.get(w);
  if (hit) return hit;
  const out: BoardPlan[][] = [];
  for (let l = 1; l <= PER_WORLD; l++) {
    const boards = rawBoards(w, l);
    const prev = out[l - 2];
    if (prev) {
      const top = topSpan(prev);
      if (topSpan(boards) < top - 1e-9) {
        // lift the one board that lands closest above the previous top (least overshoot)
        let pick = 0, pickN = 0, pickE = Infinity;
        boards.forEach((b, i) => {
          const n = Math.max(b.n, Math.ceil(top - boardLoad(b) - 1e-9));
          const e = n + boardLoad(b);
          if (e < pickE - 1e-9) [pick, pickN, pickE] = [i, n, e];
        });
        boards[pick]!.n = pickN;
      }
      // hard and boss levels are a visible step up; any other level is at least as hard as the one before
      const floor = totalSpan(prev) + (kindOf(l) === 'normal' ? 0 : 1);
      while (totalSpan(boards) < floor - 1e-9) {
        const i = boards.reduce((bi, b, j) => (effectiveSpan(b) < effectiveSpan(boards[bi]!) ? j : bi), 0);
        boards[i]!.n++;
      }
    }
    out.push(sortBoards(boards));
  }
  worldCache.set(w, out);
  return out;
}

export function parFor(boards: readonly BoardPlan[], studyScale = 1): number {
  return boards.reduce((s, b) => s + boardParMs(b, studyScale), 0);
}

/** The newest mod on a level (teach order = MODS order): its twist card shows the first time it appears. */
export function newestMod(boards: readonly BoardPlan[]): Mod {
  let best = 0;
  for (const b of boards) for (const m of b.mods) best = Math.max(best, MODS.indexOf(m));
  return MODS[best]!;
}

/** Level n (1-based over the whole path). */
export function nrLevel(n: number): LevelDef<NrLevelParams> {
  const world = Math.ceil(n / PER_WORLD);
  const l = n - (world - 1) * PER_WORLD;
  const boards = worldBoards(world)[l - 1]!.map((b) => ({ ...b, mods: [...b.mods] }));
  const studyScale = studyScaleOf(l);
  return {
    id: `w${world}-${String(l).padStart(2, '0')}`,
    world,
    index: n,
    kind: kindOf(l),
    twist: newestMod(boards),
    params: { boards, studyScale, parMs: parFor(boards, studyScale) },
  };
}

/**
 * The Easier version (after 3 fails; core caps it at bronze): one number fewer on every board; a board already at
 * 4 drops its partner twist instead. Holds and flashes get longer in `makeBoard(…, assist)`.
 */
export function easierBoards(boards: readonly BoardPlan[]): BoardPlan[] {
  return boards.map((b) => {
    if (b.n > 4) return { ...b, n: b.n - 1, decoys: Math.min(b.decoys, maxDecoys(b.n - 1)) };
    const mods = b.mods.slice(0, 1);
    return { ...b, mods, decoys: mods.includes('decoy') || mods.includes('look') ? b.decoys : 0 };
  });
}

export function nrMedal(level: LevelDef<NrLevelParams>, stats: RunStats): MedalTier {
  const total = level.params.boards.length;
  if ((stats.boardsCleared ?? 0) < total) return 0;
  const misses = stats.misses ?? 0;
  const par = level.params.parMs;
  if (misses === 0 && (par === 0 || (stats.studyMs ?? Infinity) <= par)) return 3;
  if (misses <= 1) return 2;
  return 1;
}

export function nrGoals(level: LevelDef<NrLevelParams>, t: Translator): [string, string, string] {
  const p = level.params;
  return [
    t('goal.clear', { count: p.boards.length }),
    t('goal.oneMiss'),
    p.parMs > 0 ? t('goal.gold', { s: formatDecimal(p.parMs / 1000, 1, t.locale) }) : t('goal.goldUntimed'),
  ];
}

export const levels: LevelsDef<NrLevelParams> = {
  count: LEVEL_COUNT,
  level: nrLevel,
  medalFor: nrMedal,
  goals: nrGoals,
  worldNames: WORLD_DEFS.map((w) => `world.${w.id}`),
  twistIntro: (id, t) => ({ title: t(`twist.${id}.title`), body: t(`twist.${id}.body`) }),
};
