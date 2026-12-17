/**
 * Flip Pairs rules (GDD `.ops/gdd/flip-pairs.md` §9) — pure functions, no React, no timers, no Math.random, no Date.
 * The component owns game time and calls these; tests drive them directly.
 * Boards are a pure function of (seed, level) so the daily is identical for everyone on that date.
 */
import { rampedParam, type GameResult } from '@/lib/games/core';

// ---------------------------------------------------------------- tuning (GDD §3.1, §9.1)

/** [cols, rows] per level; index = level − 1, the last entry repeats. */
export const GRID: ReadonlyArray<readonly [number, number]> = [
  [2, 3],
  [3, 4],
  [4, 4],
  [4, 5],
  [4, 6],
  [5, 6],
  [6, 6],
];
/** Time added at the start of L1 (the starting clock) … L7. */
export const GRANT_MS = [15000, 24000, 24000, 18000, 20000, 30000, 36000];
export const GRANT_DECAY_MS = 6000; // per level after L7
export const GRANT_FLOOR_MS = 8000;
/** Endless (classic) only: after L7 the grant shrinks by this much per level instead of GRANT_DECAY_MS. */
export const ENDLESS_DECAY_MS = 4000;
export const CLOCK_CAP_MS = 55000;
export const STAR_BONUS_MS: Readonly<Record<1 | 2 | 3, number>> = { 1: 0, 2: 2000, 3: 4000 };
export const OVERFLOW_POINTS_PER_S = 100;
export const PEEK_MS = [1500, 1800]; // L1..L2; 0 afterwards
export const DEAL_MS = 400;
export const FLIP_MS = 220;
export const FLIP_DOWN_MS = 180;
export const MISMATCH_HOLD_MS = 650;
export const RECENT_SLIP_FLIPS = 6;
export const MAX_DT_MS = 250;
export const COMBO_POINT_CAP = 5;
export const MATCH_POINTS = 100;
export const CLEAR_POINTS = 50; // × pairs × stars
export const GLYPH_COUNT = 20;
export const COLOUR_COUNT = 10;
export const UNIQUE_COLOUR_MAX_PAIRS = 10;
export const BIG_BOARD_CARDS = 16;
export const FULL_HOUSE_PAIRS = 18;
export const NEAR_MISS_SHARE = 0.35;
export type Medal = 'bronze' | 'silver' | 'gold';
/** Daily medals by boards cleared, best first. */
export const MEDALS: ReadonlyArray<readonly [Medal, number]> = [
  ['gold', 7],
  ['silver', 5],
  ['bronze', 4],
];
export const TICK_SECONDS = [5, 4, 3, 2, 1];

// ---------------------------------------------------------------- pinned PRNG (never import from core: §5)

export function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const levelRng = (seed: number, level: number) => mulberry32((seed ^ Math.imul(level, 0x9e3779b1)) >>> 0);

/** Fisher–Yates on a copy. */
export function shuffle<T>(rng: () => number, arr: readonly T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

// ---------------------------------------------------------------- types

export interface LevelSpec {
  level: number;
  cols: number;
  rows: number;
  pairs: number;
  grantMs: number;
  peekMs: number;
  par3: number;
  par2: number;
  uniqueColours: boolean;
}

export type CardState = 'down' | 'up' | 'matched';
export interface Card {
  readonly glyph: number;
  readonly state: CardState;
  /** Board flip index of the player's last real flip of this card; 0 = never (the peek doesn't count). */
  readonly seenAt: number;
}
export type Phase = 'deal' | 'peek' | 'ready' | 'playing' | 'cleared' | 'over';
export type Stars = 1 | 2 | 3;

export interface RunState {
  readonly seed: number;
  readonly level: number;
  readonly spec: LevelSpec;
  readonly cards: readonly Card[];
  readonly phase: Phase;
  readonly first: number | null;
  readonly miss: readonly [number, number] | null;
  readonly clockMs: number;
  readonly score: number;
  readonly combo: number;
  // current board
  readonly boardMoves: number;
  readonly boardMatches: number;
  readonly boardSlips: number;
  readonly boardFlips: number;
  // most recent clear / level change
  readonly lastStars: 0 | Stars;
  readonly lastBonus: number;
  readonly lastAddedMs: number;
  readonly lastOverflowPoints: number;
  // whole run
  readonly moves: number;
  readonly matches: number;
  readonly slips: number;
  readonly recentSlips: number;
  readonly maxCombo: number;
  readonly levelsCleared: number;
  readonly totalStars: number;
  readonly threeStarBoards: number;
  readonly threeStarBigBoards: number;
  readonly perfectBigBoards: number;
  readonly full6x6Clears: number;
  readonly minClearClockMs: number | null;
  /** Stars of every cleared board, in order (the share grid). */
  readonly boardStars: readonly Stars[];
  /** 'endless': Classic's smoother grant ramp after L7 (`endlessGrantMs`). Absent = the Daily's `grantMs`. */
  readonly ramp?: 'endless';
}

export type GameEvent =
  | { type: 'flip'; index: number; glyph: number }
  | { type: 'match'; a: number; b: number; combo: number; points: number }
  | { type: 'mismatch'; a: number; b: number; slip: boolean; recent: boolean }
  | { type: 'hide'; a: number; b: number }
  | { type: 'clear'; level: number; stars: Stars; bonus: number; clockMs: number; medal: Medal | null }
  | { type: 'tick'; second: number }
  | { type: 'timeUp' };

export interface Step {
  state: RunState;
  events: GameEvent[];
}

export type NearMiss = { kind: 'one' } | { kind: 'few'; pairs: number } | { kind: 'level'; level: number };

// ---------------------------------------------------------------- tables and formulas

export function grantMs(level: number): number {
  if (level <= GRANT_MS.length) return GRANT_MS[level - 1] as number;
  return Math.max(GRANT_FLOOR_MS, (GRANT_MS[GRANT_MS.length - 1] as number) - GRANT_DECAY_MS * (level - GRANT_MS.length));
}

/**
 * Endless (classic) grants: L1–L7 as `grantMs`, then 32, 28, 24 … s (−4 s a level, floor 8 s) instead of the
 * Daily's 30, 24, 18, 12, 8 s. Smaller steps once the board is the full 6×6; the Daily keeps `grantMs`.
 */
export function endlessGrantMs(level: number): number {
  if (level <= GRANT_MS.length) return grantMs(level);
  const last = GRANT_MS[GRANT_MS.length - 1] as number;
  return rampedParam(last - ENDLESS_DECAY_MS, -ENDLESS_DECAY_MS, GRANT_FLOOR_MS, level - GRANT_MS.length);
}

export function levelSpec(level: number): LevelSpec {
  if (!Number.isInteger(level) || level < 1) throw new RangeError(`level must be an integer ≥ 1, got ${level}`);
  const [cols, rows] = GRID[Math.min(level, GRID.length) - 1] as readonly [number, number];
  const pairs = (cols * rows) / 2;
  return {
    level,
    cols,
    rows,
    pairs,
    grantMs: grantMs(level),
    peekMs: PEEK_MS[level - 1] ?? 0,
    par3: 2 * pairs - 1,
    par2: Math.floor(2.75 * pairs),
    uniqueColours: pairs <= UNIQUE_COLOUR_MAX_PAIRS,
  };
}

export function starsFor(pairs: number, moves: number): Stars {
  if (moves <= 2 * pairs - 1) return 3;
  if (moves <= Math.floor(2.75 * pairs)) return 2;
  return 1;
}

export function matchPoints(combo: number): number {
  return MATCH_POINTS * Math.min(Math.max(1, combo), COMBO_POINT_CAP);
}

export function clearBonus(pairs: number, stars: Stars): number {
  return CLEAR_POINTS * pairs * stars;
}

export function medalFor(levelsCleared: number): Medal | null {
  for (const [medal, need] of MEDALS) if (levelsCleared >= need) return medal;
  return null;
}

export function noteFor(glyph: number): number {
  return glyph % 8;
}

export function colourIndex(glyph: number): number {
  return glyph % COLOUR_COUNT;
}

// ---------------------------------------------------------------- boards

export function chooseGlyphs(rng: () => number, pairs: number, uniqueColours: boolean): number[] {
  if (uniqueColours) {
    const colours = shuffle(
      rng,
      Array.from({ length: COLOUR_COUNT }, (_, i) => i),
    ).slice(0, pairs);
    return colours.map((c) => (rng() < 0.5 ? c : c + COLOUR_COUNT));
  }
  return shuffle(
    rng,
    Array.from({ length: GLYPH_COUNT }, (_, i) => i),
  ).slice(0, pairs);
}

export function makeCards(seed: number, level: number): Card[] {
  const spec = levelSpec(level);
  const rng = levelRng(seed, level);
  const glyphs = chooseGlyphs(rng, spec.pairs, spec.uniqueColours);
  return shuffle(rng, [...glyphs, ...glyphs]).map((glyph) => ({ glyph, state: 'down' as const, seenAt: 0 }));
}

/** The other card with the same glyph. */
export function partnerOf(cards: readonly Card[], index: number): number {
  const g = cards[index]?.glyph;
  return cards.findIndex((c, i) => i !== index && c.glyph === g);
}

/** Stars the current board is still worth (the header star meter). */
export function starsWorth(s: RunState): Stars {
  return starsFor(s.spec.pairs, s.boardMoves);
}

export function pairsLeft(s: RunState): number {
  return s.spec.pairs - s.boardMatches;
}

export function nearMiss(s: RunState): NearMiss {
  const left = pairsLeft(s);
  if (left === 1) return { kind: 'one' };
  if (left > 0 && left <= Math.max(3, Math.ceil(NEAR_MISS_SHARE * s.spec.pairs))) return { kind: 'few', pairs: left };
  return { kind: 'level', level: s.level };
}

// ---------------------------------------------------------------- run

function boardFields(seed: number, level: number) {
  return {
    level,
    spec: levelSpec(level),
    cards: makeCards(seed, level),
    phase: 'deal' as Phase,
    first: null,
    miss: null,
    combo: 0,
    boardMoves: 0,
    boardMatches: 0,
    boardSlips: 0,
    boardFlips: 0,
  };
}

export function newRun(seed: number, ramp?: 'endless'): RunState {
  return {
    ...(ramp ? { ramp } : {}),
    seed,
    ...boardFields(seed, 1),
    clockMs: grantMs(1),
    score: 0,
    lastStars: 0,
    lastBonus: 0,
    lastAddedMs: grantMs(1),
    lastOverflowPoints: 0,
    moves: 0,
    matches: 0,
    slips: 0,
    recentSlips: 0,
    maxCombo: 0,
    levelsCleared: 0,
    totalStars: 0,
    threeStarBoards: 0,
    threeStarBigBoards: 0,
    perfectBigBoards: 0,
    full6x6Clears: 0,
    minClearClockMs: null,
    boardStars: [],
  };
}

/** 'deal' → 'peek' (levels with a peek) or 'ready'. */
export function endDeal(s: RunState): RunState {
  if (s.phase !== 'deal') return s;
  return { ...s, phase: s.spec.peekMs > 0 ? 'peek' : 'ready' };
}

/** 'peek' → 'ready'. */
export function endPeek(s: RunState): RunState {
  if (s.phase !== 'peek') return s;
  return { ...s, phase: 'ready' };
}

function setCard(cards: Card[], i: number, patch: Partial<Card>): void {
  cards[i] = { ...(cards[i] as Card), ...patch };
}

/** Every tap case of GDD §2.2, in the order of §9.3. */
export function flip(s: RunState, index: number): Step {
  const none: Step = { state: s, events: [] };
  if (s.phase !== 'ready' && s.phase !== 'playing') return none;
  if (!Number.isInteger(index) || index < 0 || index >= s.cards.length) return none;
  if ((s.cards[index] as Card).state === 'matched') return none;

  const events: GameEvent[] = [];
  const cards = s.cards.slice();
  let miss = s.miss;
  if (miss) {
    const [a, b] = miss;
    setCard(cards, a, { state: 'down' });
    setCard(cards, b, { state: 'down' });
    miss = null;
    events.push({ type: 'hide', a, b });
    if (index === a || index === b) return { state: { ...s, cards, miss }, events };
  }
  if ((cards[index] as Card).state === 'up') return { state: { ...s, cards, miss }, events };

  const phase: Phase = 'playing';
  const boardFlips = s.boardFlips + 1;
  const glyph = (cards[index] as Card).glyph;
  setCard(cards, index, { state: 'up', seenAt: boardFlips });
  events.push({ type: 'flip', index, glyph });

  if (s.first === null) {
    return { state: { ...s, cards, miss, phase, boardFlips, first: index }, events };
  }

  const first = s.first;
  const moves = s.moves + 1;
  const boardMoves = s.boardMoves + 1;
  const firstCard = cards[first] as Card;

  if (firstCard.glyph === glyph) {
    setCard(cards, first, { state: 'matched' });
    setCard(cards, index, { state: 'matched' });
    const combo = s.combo + 1;
    const points = matchPoints(combo);
    events.push({ type: 'match', a: first, b: index, combo, points });
    let next: RunState = {
      ...s,
      cards,
      miss,
      phase,
      boardFlips,
      first: null,
      moves,
      boardMoves,
      combo,
      maxCombo: Math.max(s.maxCombo, combo),
      score: s.score + points,
      matches: s.matches + 1,
      boardMatches: s.boardMatches + 1,
    };
    if (next.boardMatches === s.spec.pairs) {
      const stars = starsFor(s.spec.pairs, boardMoves);
      const bonus = clearBonus(s.spec.pairs, stars);
      const big = cards.length >= BIG_BOARD_CARDS;
      const levelsCleared = s.levelsCleared + 1;
      const before = medalFor(s.levelsCleared);
      const after = medalFor(levelsCleared);
      next = {
        ...next,
        phase: 'cleared',
        score: next.score + bonus,
        levelsCleared,
        totalStars: s.totalStars + stars,
        threeStarBoards: s.threeStarBoards + (stars === 3 ? 1 : 0),
        threeStarBigBoards: s.threeStarBigBoards + (stars === 3 && big ? 1 : 0),
        perfectBigBoards: s.perfectBigBoards + (big && s.boardSlips === 0 ? 1 : 0),
        full6x6Clears: s.full6x6Clears + (s.spec.pairs === FULL_HOUSE_PAIRS ? 1 : 0),
        minClearClockMs: s.minClearClockMs === null ? s.clockMs : Math.min(s.minClearClockMs, s.clockMs),
        boardStars: [...s.boardStars, stars],
        lastStars: stars,
        lastBonus: bonus,
      };
      events.push({
        type: 'clear',
        level: s.level,
        stars,
        bonus,
        clockMs: s.clockMs,
        medal: after !== before ? after : null,
      });
    }
    return { state: next, events };
  }

  const partner = cards[partnerOf(cards, first)] as Card;
  const slip = partner.seenAt > 0;
  const recent = slip && firstCard.seenAt - partner.seenAt <= RECENT_SLIP_FLIPS;
  events.push({ type: 'mismatch', a: first, b: index, slip, recent });
  return {
    state: {
      ...s,
      cards,
      phase,
      boardFlips,
      first: null,
      miss: [first, index],
      moves,
      boardMoves,
      combo: 0,
      slips: s.slips + (slip ? 1 : 0),
      boardSlips: s.boardSlips + (slip ? 1 : 0),
      recentSlips: s.recentSlips + (recent ? 1 : 0),
    },
    events,
  };
}

/** The mismatch hold ran out: both cards flip down. */
export function resolveMiss(s: RunState): Step {
  if (!s.miss) return { state: s, events: [] };
  const [a, b] = s.miss;
  const cards = s.cards.slice();
  setCard(cards, a, { state: 'down' });
  setCard(cards, b, { state: 'down' });
  return { state: { ...s, cards, miss: null }, events: [{ type: 'hide', a, b }] };
}

/** Run the clock (only while playing). */
export function advance(s: RunState, dtMs: number): Step {
  if (s.phase !== 'playing') return { state: s, events: [] };
  const dt = Math.min(MAX_DT_MS, Math.max(0, Number.isFinite(dtMs) ? dtMs : 0));
  if (dt === 0) return { state: s, events: [] };
  const before = s.clockMs;
  const after = Math.max(0, before - dt);
  const events: GameEvent[] = [];
  if (after > 0) {
    for (const k of TICK_SECONDS) if (before > k * 1000 && k * 1000 >= after) events.push({ type: 'tick', second: k });
    return { state: { ...s, clockMs: after }, events };
  }
  events.push({ type: 'timeUp' });
  return { state: { ...s, clockMs: 0, phase: 'over' }, events };
}

/** 'cleared' → the next board, dealing (grant + star bonus, capped; the excess becomes points). */
export function nextLevel(s: RunState): RunState {
  if (s.phase !== 'cleared') return s;
  const level = s.level + 1;
  const stars = s.lastStars === 0 ? 1 : s.lastStars;
  const added = (s.ramp === 'endless' ? endlessGrantMs(level) : grantMs(level)) + STAR_BONUS_MS[stars];
  const raw = s.clockMs + added;
  const overflowPoints = raw > CLOCK_CAP_MS ? OVERFLOW_POINTS_PER_S * Math.floor((raw - CLOCK_CAP_MS) / 1000) : 0;
  return {
    ...s,
    ...boardFields(s.seed, level),
    clockMs: Math.min(raw, CLOCK_CAP_MS),
    score: s.score + overflowPoints,
    lastAddedMs: added,
    lastOverflowPoints: overflowPoints,
  };
}

// ---------------------------------------------------------------- result

export function toResult(s: RunState, durationMs: number, mode: 'classic' | 'daily'): GameResult {
  return {
    score: s.score,
    level: s.level,
    durationMs: Math.max(0, Math.round(durationMs)),
    accuracy: s.moves ? s.matches / s.moves : 0,
    meta: {
      mode,
      levelsCleared: s.levelsCleared,
      totalStars: s.totalStars,
      threeStarBoards: s.threeStarBoards,
      threeStarBigBoards: s.threeStarBigBoards,
      maxCombo: s.maxCombo,
      moves: s.moves,
      matches: s.matches,
      slips: s.slips,
      recentSlips: s.recentSlips,
      perfectBigBoards: s.perfectBigBoards,
      full6x6Clears: s.full6x6Clears,
      minClearClockMs: s.minClearClockMs,
      pairsLeft: pairsLeft(s),
      medal: mode === 'daily' ? medalFor(s.levelsCleared) : null,
      boardStars: s.boardStars.slice(),
    },
  };
}

// ---------------------------------------------------------------- share

export const SHARE_SQUARES: Readonly<Record<Stars, string>> = { 3: '🟩', 2: '🟨', 1: '🟧' };
export const SHARE_TIME_UP = '⌛';
export const SHARE_ROW = GRID.length; // one row = the board ladder, then 6×6 rows
export const MEDAL_EMOJI: Readonly<Record<Medal, string>> = { gold: '🥇', silver: '🥈', bronze: '🥉' };

/**
 * Spoiler-free run summary: one square per cleared board (green 3★, yellow 2★, orange 1★), then ⌛ for the board
 * the clock ran out on, in rows of 7. Unknown entries are skipped so an old or hand-made result never throws.
 */
export function shareGrid(boardStars: readonly unknown[], timeUp: boolean): string {
  const cells = boardStars.flatMap((v) => (v === 1 || v === 2 || v === 3 ? [SHARE_SQUARES[v]] : []));
  if (timeUp) cells.push(SHARE_TIME_UP);
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += SHARE_ROW) rows.push(cells.slice(i, i + SHARE_ROW).join(''));
  return rows.join('\n');
}

export function xpForResult(r: GameResult): number {
  const meta = r.meta ?? {};
  const cleared =
    typeof meta.levelsCleared === 'number' ? meta.levelsCleared : Math.max(0, (r.level ?? 1) - 1);
  const xp = 5 + Math.floor(Math.max(0, r.score) / 600) + 2 * cleared + (meta.mode === 'daily' ? 10 : 0);
  return Math.max(5, Math.min(150, Math.floor(xp)));
}
