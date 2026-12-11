/**
 * Flip Pairs: the rules of a Levels run (docs/GAME_CONTRACT.md §11; `.ops/depth/flip-pairs.md` §2–3, Slice 1).
 * Pure functions, no React, timers, Math.random or Date. Classic and the Daily never call this file: their rules
 * stay in logic.ts, untouched.
 *
 * A level is one board (a boss: three) played on moves, with no clock. The twists:
 * - Swap: every `swapEvery` moves two face-down cards visibly trade places (the cards keep what you saw of them).
 * - Keys: one key pair is always open; some cards start locked and open when the key pair is matched.
 * - Joker: two jokers. A joker plus any card clears that card's pair; two jokers are a plain pair.
 * - Shared colours: colours repeat across different pictures, so only the picture makes a pair.
 */
import { chooseGlyphs, CLEAR_POINTS, COLOUR_COUNT, matchPoints, mulberry32, shuffle } from './logic';

// ---------------------------------------------------------------- types

export interface BoardSpec {
  cols: number;
  rows: number;
  /** Face-up preview before the first tap (0 = none). */
  peekMs: number;
  /** Swap: two face-down cards trade places every `swapEvery` moves (0 = off). */
  swapEvery: 0 | 2 | 3;
  /** Keys: share of the picture cards that start locked (0 = no key pair). */
  lockShare: 0 | 0.25 | 0.33 | 0.5;
  /** Joker: two jokers replace one pair. */
  joker: boolean;
  /** Colours repeat across different pictures (no colour shortcut). */
  sharedColours: boolean;
}

export interface LevelParams {
  /** One board, or three for a boss (one shared move budget). */
  boards: readonly BoardSpec[];
  /** Moves for the whole level; null = no limit (a twist demo can't be failed). */
  budget: number | null;
  /** Gold: clear in at most `par3` moves. Never below the perfect-memory worst case. */
  par3: number;
  /** Silver: clear in at most `par2` moves. */
  par2: number;
  /** A twist's first level: no budget, slower twist events, a caption with the rule. */
  demo: boolean;
  /** Budget ÷ a typical player's moves (Infinity on demos). Lower = harder. Used by the difficulty tests. */
  slack: number;
}

export type Face = 'glyph' | 'key' | 'joker';
export type LvCardState = 'down' | 'up' | 'matched';

export interface LvCard {
  /** Stable for the board (React key): the card keeps its id when a swap moves it. */
  readonly id: number;
  /** What it matches: glyph g → g, the key pair → KEY, jokers → JOKER. */
  readonly key: number;
  readonly face: Face;
  /** Picture to draw (glyph faces); −1 for key and joker. */
  readonly glyph: number;
  readonly locked: boolean;
  readonly state: LvCardState;
  /** Board flip index of the player's last flip of this card; 0 = never. It travels with the card. */
  readonly seenAt: number;
}

export type LvPhase = 'deal' | 'peek' | 'ready' | 'playing' | 'shift' | 'between' | 'cleared' | 'failed';

export interface LvState {
  readonly params: LevelParams;
  readonly seed: number;
  /** Board number, 0-based (bosses: 0..2). */
  readonly board: number;
  readonly spec: BoardSpec;
  readonly boardSeed: number;
  readonly cards: readonly LvCard[];
  readonly phase: LvPhase;
  readonly first: number | null;
  readonly miss: readonly number[] | null;
  /** A swap is due once the shown miss hides. */
  readonly pendingSwap: boolean;
  /** The last swap's slots (for the slide highlight). */
  readonly lastSwap: readonly [number, number] | null;
  readonly locksOpen: boolean;
  readonly twistEvents: number;
  readonly boardMoves: number;
  readonly boardFlips: number;
  // whole level
  readonly moves: number;
  readonly matches: number;
  readonly slips: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly score: number;
  readonly swaps: number;
  readonly jokersUsed: number;
}

export type LvEvent =
  | { type: 'flip'; index: number; key: number }
  | { type: 'match'; a: number; b: number; extra: number[]; combo: number; points: number; joker: boolean }
  | { type: 'mismatch'; a: number; b: number; slip: boolean }
  | { type: 'hide'; indices: number[] }
  | { type: 'locked'; index: number }
  | { type: 'unlock'; indices: number[] }
  | { type: 'swap'; a: number; b: number }
  | { type: 'boardClear'; board: number; boards: number; bonus: number }
  | { type: 'clear'; moves: number }
  | { type: 'outOfMoves'; pairsLeft: number };

export interface LvStep {
  state: LvState;
  events: LvEvent[];
}

export const KEY = 100;
export const JOKER = 200;

// ---------------------------------------------------------------- helpers

/** Python-style rounding (ties to even), matching the depth sim: 0.25 × 18 = 4.5 → 4. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

export const pairsOf = (b: Pick<BoardSpec, 'cols' | 'rows'>) => (b.cols * b.rows) / 2;

/** Gold moves for one board: the perfect-memory worst case (2n − 1), +1 with keys, −1 with a joker. */
export function boardPar3(b: BoardSpec): number {
  return 2 * pairsOf(b) - 1 + (b.lockShare > 0 ? 1 : 0) - (b.joker ? 1 : 0);
}

/** Seed of board `b` of a level run (the shell's seed already changes with every try). */
export function boardSeed(seed: number, b: number): number {
  return (seed ^ Math.imul(b + 1, 0x9e3779b1)) >>> 0;
}

/** Randomness of the next twist event: a pure function of the board and how many events ran. */
export function eventRng(s: Pick<LvState, 'boardSeed' | 'twistEvents'>): () => number {
  return mulberry32((s.boardSeed ^ Math.imul(s.twistEvents + 1, 0x85ebca6b)) >>> 0);
}

/** Glyphs for `k` pairs whose colours repeat: both glyphs of a colour (g and g + 10) where possible. */
export function sharedColourGlyphs(rng: () => number, k: number): number[] {
  const colours = shuffle(
    rng,
    Array.from({ length: COLOUR_COUNT }, (_, i) => i),
  ).slice(0, Math.ceil(k / 2));
  return colours.flatMap((c) => [c, c + COLOUR_COUNT]).slice(0, k);
}

// ---------------------------------------------------------------- boards

/** The cards of one board. rng order: glyphs, deck shuffle, locks. */
export function makeBoard(spec: BoardSpec, seed: number): LvCard[] {
  const rng = mulberry32(seed);
  const n = pairsOf(spec);
  const keySet = spec.lockShare > 0 ? 1 : 0;
  const jokerSet = spec.joker ? 1 : 0;
  const k = n - keySet - jokerSet;
  if (!Number.isInteger(n) || k < 1) throw new RangeError(`board ${spec.cols}×${spec.rows} is too small for its twists`);
  const glyphs = spec.sharedColours ? sharedColourGlyphs(rng, k) : chooseGlyphs(rng, k, k <= 10);
  type Proto = { key: number; face: Face; glyph: number };
  const protos: Proto[] = [];
  if (keySet) protos.push({ key: KEY, face: 'key', glyph: -1 }, { key: KEY, face: 'key', glyph: -1 });
  for (const g of glyphs) protos.push({ key: g, face: 'glyph', glyph: g }, { key: g, face: 'glyph', glyph: g });
  if (jokerSet) protos.push({ key: JOKER, face: 'joker', glyph: -1 }, { key: JOKER, face: 'joker', glyph: -1 });
  const deck = shuffle(rng, protos);
  let locked = new Set<number>();
  if (keySet) {
    const pictures = deck.flatMap((c, i) => (c.face === 'glyph' ? [i] : []));
    const count = Math.min(pictures.length, roundHalfEven(spec.lockShare * pictures.length));
    locked = new Set(shuffle(rng, pictures).slice(0, count));
  }
  return deck.map((c, i) => ({ id: i, ...c, locked: locked.has(i), state: 'down' as const, seenAt: 0 }));
}

function boardFields(params: LevelParams, seed: number, board: number) {
  const spec = params.boards[board] as BoardSpec;
  const bs = boardSeed(seed, board);
  return {
    board,
    spec,
    boardSeed: bs,
    cards: makeBoard(spec, bs),
    phase: 'deal' as LvPhase,
    first: null,
    miss: null,
    pendingSwap: false,
    lastSwap: null,
    locksOpen: spec.lockShare === 0,
    twistEvents: 0,
    boardMoves: 0,
    boardFlips: 0,
    combo: 0,
  };
}

export function newLevelRun(params: LevelParams, seed: number): LvState {
  if (!params.boards.length) throw new RangeError('a level needs at least one board');
  return {
    params,
    seed,
    ...boardFields(params, seed, 0),
    moves: 0,
    matches: 0,
    slips: 0,
    maxCombo: 0,
    score: 0,
    swaps: 0,
    jokersUsed: 0,
  };
}

/** 'deal' → 'peek' (boards with a peek) or 'ready'. */
export function endDeal(s: LvState): LvState {
  if (s.phase !== 'deal') return s;
  return { ...s, phase: s.spec.peekMs > 0 ? 'peek' : 'ready' };
}

export function endPeek(s: LvState): LvState {
  if (s.phase !== 'peek') return s;
  return { ...s, phase: 'ready' };
}

/** 'between' (a boss board was cleared) → the next board, dealing. Moves and score carry over. */
export function nextBoard(s: LvState): LvState {
  if (s.phase !== 'between' || s.board + 1 >= s.params.boards.length) return s;
  return { ...s, ...boardFields(s.params, s.seed, s.board + 1), combo: s.combo };
}

/** The swap animation finished: back to play. */
export function endShift(s: LvState): LvState {
  if (s.phase !== 'shift') return s;
  return { ...s, phase: s.boardFlips > 0 ? 'playing' : 'ready' };
}

// ---------------------------------------------------------------- queries

export const canFlip = (s: Pick<LvState, 'locksOpen'>, c: LvCard) => c.state !== 'matched' && (!c.locked || s.locksOpen);

/** Pairs (counting the joker pair) still on the board. */
export function pairsLeftOnBoard(s: LvState): number {
  return s.cards.filter((c) => c.state !== 'matched').length / 2;
}

/** Pairs left in the whole level (later boss boards included). */
export function pairsLeftInLevel(s: LvState): number {
  let n = pairsLeftOnBoard(s);
  for (let b = s.board + 1; b < s.params.boards.length; b++) n += pairsOf(s.params.boards[b] as BoardSpec);
  return n;
}

export const totalPairs = (p: LevelParams) => p.boards.reduce((n, b) => n + pairsOf(b), 0);

export const movesLeft = (s: LvState): number | null => (s.params.budget == null ? null : Math.max(0, s.params.budget - s.moves));

/** The medal the run is still on course for: 3 while moves ≤ par3, 2 while ≤ par2, else 1. */
export function medalWorth(p: Pick<LevelParams, 'par3' | 'par2'>, moves: number): 1 | 2 | 3 {
  return moves <= p.par3 ? 3 : moves <= p.par2 ? 2 : 1;
}

// ---------------------------------------------------------------- twist events

/** Two face-down, flippable cards trade slots. Null when fewer than two candidates (then nothing happens). */
export function pickSwap(s: LvState): [number, number] | null {
  const elig = s.cards.flatMap((c, i) => (c.state === 'down' && canFlip(s, c) ? [i] : []));
  if (elig.length < 2) return null;
  const r = eventRng(s);
  const seen = elig.filter((i) => (s.cards[i] as LvCard).seenAt > 0);
  const poolA = seen.length ? seen : elig;
  const a = poolA[Math.floor(r() * poolA.length)] as number;
  const keyA = (s.cards[a] as LvCard).key;
  const poolB = elig.filter((i) => i !== a && (s.cards[i] as LvCard).key !== keyA);
  if (!poolB.length) return null;
  const b = poolB[Math.floor(r() * poolB.length)] as number;
  return [a, b];
}

function applySwap(s: LvState): { state: LvState; event: LvEvent | null } {
  const pick = pickSwap(s);
  if (!pick) return { state: { ...s, pendingSwap: false }, event: null };
  const [a, b] = pick;
  const cards = s.cards.slice();
  [cards[a], cards[b]] = [cards[b] as LvCard, cards[a] as LvCard];
  return {
    state: { ...s, cards, pendingSwap: false, lastSwap: pick, twistEvents: s.twistEvents + 1, swaps: s.swaps + 1, phase: 'shift' },
    event: { type: 'swap', a, b },
  };
}

/** Is a swap due after this board move? The demo's first one comes after the first move. */
export function swapDue(s: Pick<LvState, 'spec' | 'params' | 'boardMoves'>): boolean {
  const every = s.spec.swapEvery;
  if (!every) return false;
  return s.boardMoves % every === 0 || (s.params.demo && s.boardMoves === 1);
}

// ---------------------------------------------------------------- moves

function setCard(cards: LvCard[], i: number, patch: Partial<LvCard>): void {
  cards[i] = { ...(cards[i] as LvCard), ...patch };
}

/** One tap. Order: phase → locked → hide the miss (a due swap consumes the tap) → flip → resolve. */
export function flip(s: LvState, index: number): LvStep {
  const none: LvStep = { state: s, events: [] };
  if (s.phase !== 'ready' && s.phase !== 'playing') return none;
  if (!Number.isInteger(index) || index < 0 || index >= s.cards.length) return none;
  const tapped = s.cards[index] as LvCard;
  if (tapped.state === 'matched') return none;
  if (!canFlip(s, tapped)) return { state: s, events: [{ type: 'locked', index }] };

  const events: LvEvent[] = [];
  const cards = s.cards.slice();
  let miss = s.miss;
  if (miss) {
    for (const i of miss) setCard(cards, i, { state: 'down' });
    events.push({ type: 'hide', indices: miss.slice() });
    const wasMiss = miss.includes(index);
    miss = null;
    if (s.pendingSwap) {
      const sw = applySwap({ ...s, cards, miss });
      if (sw.event) events.push(sw.event);
      return { state: sw.state.phase === 'shift' ? sw.state : { ...sw.state, phase: 'playing' }, events };
    }
    if (wasMiss) return { state: { ...s, cards, miss }, events };
  }
  if ((cards[index] as LvCard).state === 'up') return { state: { ...s, cards, miss }, events };

  const boardFlips = s.boardFlips + 1;
  setCard(cards, index, { state: 'up', seenAt: boardFlips });
  events.push({ type: 'flip', index, key: tapped.key });
  if (s.first === null) {
    return { state: { ...s, cards, miss, phase: 'playing', boardFlips, first: index }, events };
  }

  const first = s.first;
  const a = cards[first] as LvCard;
  const b = cards[index] as LvCard;
  const moves = s.moves + 1;
  const boardMoves = s.boardMoves + 1;
  let next: LvState;

  const jokerMove = (a.face === 'joker') !== (b.face === 'joker');
  if (a.key === b.key || jokerMove) {
    // Match. A joker with card X clears X and every other card with X's key (they flip up as they go).
    const target = jokerMove ? (a.face === 'joker' ? b : a) : a;
    const extra: number[] = [];
    setCard(cards, first, { state: 'matched' });
    setCard(cards, index, { state: 'matched' });
    if (jokerMove) {
      cards.forEach((c, i) => {
        if (c.state !== 'matched' && c.key === target.key) {
          setCard(cards, i, { state: 'matched' });
          extra.push(i);
        }
      });
    }
    let locksOpen = s.locksOpen;
    const unlocked: number[] = [];
    if (target.key === KEY && !locksOpen) {
      locksOpen = true;
      cards.forEach((c, i) => {
        if (c.locked && c.state !== 'matched') unlocked.push(i);
      });
    }
    // The last picture pair gone: a leftover joker has nothing to match, so it clears too.
    if (cards.every((c) => c.state === 'matched' || c.face === 'joker')) {
      cards.forEach((c, i) => {
        if (c.state !== 'matched') {
          setCard(cards, i, { state: 'matched' });
          extra.push(i);
        }
      });
    }
    const combo = s.combo + 1;
    const points = matchPoints(combo);
    events.push({ type: 'match', a: first, b: index, extra, combo, points, joker: jokerMove });
    if (unlocked.length) events.push({ type: 'unlock', indices: unlocked });
    next = {
      ...s,
      cards,
      miss,
      phase: 'playing',
      boardFlips,
      first: null,
      moves,
      boardMoves,
      locksOpen,
      combo,
      maxCombo: Math.max(s.maxCombo, combo),
      score: s.score + points,
      matches: s.matches + 1,
      jokersUsed: s.jokersUsed + (jokerMove ? 1 : 0),
    };
    if (cards.every((c) => c.state === 'matched')) {
      const bonus = CLEAR_POINTS * pairsOf(s.spec);
      const last = s.board + 1 >= s.params.boards.length;
      next = { ...next, score: next.score + bonus, phase: last ? 'cleared' : 'between' };
      events.push({ type: 'boardClear', board: s.board, boards: s.params.boards.length, bonus });
      if (last) events.push({ type: 'clear', moves });
      return { state: next, events };
    }
  } else {
    const mates = cards.filter((c, i) => i !== first && c.key === a.key && c.state !== 'matched');
    const slip = a.face !== 'joker' && mates.some((c) => c.seenAt > 0);
    events.push({ type: 'mismatch', a: first, b: index, slip });
    next = {
      ...s,
      cards,
      phase: 'playing',
      boardFlips,
      first: null,
      miss: [first, index],
      moves,
      boardMoves,
      combo: 0,
      slips: s.slips + (slip ? 1 : 0),
    };
  }

  // Out of moves: the board stays as it is (no twist on the move that ends the budget).
  if (s.params.budget != null && moves >= s.params.budget) {
    events.push({ type: 'outOfMoves', pairsLeft: pairsLeftInLevel(next) });
    return { state: { ...next, phase: 'failed' }, events };
  }
  if (swapDue(next)) {
    if (next.miss) next = { ...next, pendingSwap: true };
    else {
      const sw = applySwap(next);
      next = sw.state.phase === 'shift' ? sw.state : { ...sw.state, phase: 'playing' };
      if (sw.event) events.push(sw.event);
    }
  }
  return { state: next, events };
}

/** The mismatch hold ran out: the cards turn back down, then a due swap starts. */
export function resolveMiss(s: LvState): LvStep {
  if (!s.miss || s.phase === 'failed') return { state: s, events: [] };
  const cards = s.cards.slice();
  for (const i of s.miss) setCard(cards, i, { state: 'down' });
  const events: LvEvent[] = [{ type: 'hide', indices: s.miss.slice() }];
  let next: LvState = { ...s, cards, miss: null };
  if (s.pendingSwap) {
    const sw = applySwap(next);
    next = sw.state;
    if (sw.event) events.push(sw.event);
  }
  return { state: next, events };
}

// ---------------------------------------------------------------- result

/** The level run's result. `meta` numbers become the medal's RunStats (core's default stats). */
export function toLevelResult(s: LvState, durationMs: number) {
  const cleared = s.phase === 'cleared';
  const meta: Record<string, unknown> = {
    mode: 'level',
    cleared: cleared ? 1 : 0,
    moves: s.moves,
    slips: s.slips,
    maxCombo: s.maxCombo,
    matches: s.matches,
    swaps: s.swaps,
    jokersUsed: s.jokersUsed,
    boardsCleared: s.board + (cleared ? 1 : 0),
    pairsLeft: cleared ? 0 : pairsLeftInLevel(s),
    par3: s.params.par3,
    par2: s.params.par2,
  };
  if (s.params.budget != null) meta.budget = s.params.budget;
  return {
    score: s.score,
    durationMs: Math.max(0, Math.round(durationMs)),
    accuracy: s.moves ? s.matches / s.moves : 0,
    meta,
  };
}
