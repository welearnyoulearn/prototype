/**
 * Odd Shade rules: pure functions, no React, no timers, no Date, no Math.random.
 * Spec: .ops/gdd/odd-shade.md (sections 3–6 and 10). Boards are keyed by (seed, level, attempt) only, so a
 * daily is the same set of boards for everyone whatever path they take through it.
 */
import { mulberry32, shuffle, type GameResult } from '@/lib/games/core';
import { boardTargets, makeTwistBoard, type BoardSpec, type CaptionKey, type GenOpts, type Rule, type Tier, type TwistId } from './twists';
export type Mode = 'classic' | 'daily';

export const MAX_LIVES = 3, REGAIN_EVERY = 8, MULT_STEP = 5, MULT_MAX = 4;
export const L_MIN = 0.40, L_MAX = 0.90, C_MAX = 0.12;
export const DELTA_FLOOR_U = 180, DELTA_MAX_U = 2000, DELTA_SCALE_PCT = 100;   // ΔL in units of 1e-4
export const DAILY_START_STAGE = 8, SHIELD_BEFORE_STAGE = 22;
export const MILESTONE_FROM = 15, MILESTONE_EVERY = 5;
export const CLUTCH_MS = 1000, FAST_FRAC = 0.2;

// Timing (game-clock ms unless noted). The component reads these; the rules above don't need them.
export const INPUT_LOCK_MS = 120, TAP_DEBOUNCE_MS = 120, GRACE_MS = 100;
export const REVEAL_MS = 900, REVEAL_RECOLOUR_MS = 400;
export const END_FADE_MS = 400, END_TOTAL_MS = 1300;          // real time: the end can't be paused
export const TICKS_AT_MS: readonly number[] = [2000, 1000];
export const TUTORIAL_HINT_MS = 2500, NEW_BEST_DELAY_MS = 180;
export const PILL_MS = 900, NEW_BEST_PILL_MS = 1100;
/** Tile gap (px) per grid size; the hit-test uses the same numbers as the CSS. */
export const GAP_BY_GRID: Readonly<Record<number, number>> = { 2: 12, 3: 10, 4: 8, 5: 8, 6: 6, 7: 5 };
export const CARD_PAD = 8;

export interface Band { from: number; to: number; grid: number; dFrom: number; dTo: number; limitMs: number }
export const BANDS: readonly Band[] = [
  { from: 1,  to: 2,  grid: 2, dFrom: 2000, dTo: 1800, limitMs: 3000 },
  { from: 3,  to: 4,  grid: 3, dFrom: 1600, dTo: 1400, limitMs: 3000 },
  { from: 5,  to: 7,  grid: 4, dFrom: 1300, dTo: 1100, limitMs: 4000 },
  { from: 8,  to: 10, grid: 5, dFrom: 1000, dTo: 800,  limitMs: 4000 },
  { from: 11, to: 14, grid: 6, dFrom: 750,  dTo: 580,  limitMs: 5000 },
  { from: 15, to: 21, grid: 7, dFrom: 540,  dTo: 420,  limitMs: 6000 },
  { from: 22, to: 29, grid: 7, dFrom: 400,  dTo: 310,  limitMs: 6500 },
  { from: 30, to: 38, grid: 7, dFrom: 300,  dTo: 240,  limitMs: 8000 },
];

export interface Hue { name: string; h: number; lMin: number; lMax: number }
export const HUES: readonly Hue[] = [
  { name: 'rose', h: 5, lMin: 0.62, lMax: 0.74 },    { name: 'coral', h: 25, lMin: 0.62, lMax: 0.74 },
  { name: 'orange', h: 55, lMin: 0.66, lMax: 0.78 }, { name: 'amber', h: 80, lMin: 0.74, lMax: 0.84 },
  { name: 'lime', h: 125, lMin: 0.70, lMax: 0.82 },  { name: 'green', h: 150, lMin: 0.62, lMax: 0.76 },
  { name: 'teal', h: 180, lMin: 0.62, lMax: 0.76 },  { name: 'sky', h: 225, lMin: 0.62, lMax: 0.76 },
  { name: 'blue', h: 255, lMin: 0.56, lMax: 0.68 },  { name: 'indigo', h: 280, lMin: 0.54, lMax: 0.66 },
  { name: 'violet', h: 305, lMin: 0.56, lMax: 0.68 },{ name: 'magenta', h: 335, lMin: 0.60, lMax: 0.72 },
];

export interface Rank { id: 'rookie' | 'sharp' | 'keen' | 'hawk' | 'laser' | 'pixel'; from: number; emoji: string }
export const RANKS: readonly Rank[] = [
  { id: 'rookie', from: 1,  emoji: '\u{1F423}' },
  { id: 'sharp',  from: 15, emoji: '\u{1F440}' },
  { id: 'keen',   from: 25, emoji: '\u{1F50D}' },
  { id: 'hawk',   from: 35, emoji: '\u{1F985}' },
  { id: 'laser',  from: 45, emoji: '\u{1F3AF}' },
  { id: 'pixel',  from: 55, emoji: '\u{1F48E}' },
];

export interface StageParams { stage: number; grid: number; deltaU: number; delta: number; limitMs: number }
export interface Board {
  stage: number; attempt: number; grid: number; cells: number; oddIndex: number;
  hueIndex: number; h: number; baseL: number; oddL: number; sign: 1 | -1; chroma: number;
  delta: number; limitMs: number; base: string; odd: string; reveal: string;
  // Twist boards only (levels; see twists.ts). Classic boards leave these out and mean: one target, `oddIndex`.
  twist?: TwistId; tier?: Tier; rule?: Rule;
  /** Every tile that must be tapped (`any`: one of them, `all`: each once). */
  targets?: readonly number[];
  /** Per-tile colours when tiles differ beyond base/odd (Pair mix, Which Way, Ramp, Grain). */
  colors?: readonly string[];
  /** Shape: the target is drawn this much smaller (same colour). */
  oddScale?: number;
  /** Which Way: the wrong-direction tile, and the asked direction (1 lighter, −1 darker). */
  decoy?: number; prompt?: 1 | -1;
  caption?: CaptionKey;
}
/** A level run: the boards to play in order (content drawn per try from the run's seed). */
export interface LevelPlan extends GenOpts { specs: readonly BoardSpec[] }
export interface RunState {
  seed: number; mode: Mode; tutorial: boolean; startStage: number;
  phase: 'playing' | 'over';
  stage: number; attempt: number; board: Board;
  lives: number; score: number;
  combo: number; bestCombo: number; streak: number; bestStreak: number;
  finds: number; wrongTaps: number; timeouts: number; savedTaps: number;
  heartsRegained: number; comeback: boolean; clutchFinds: number; fastFinds: number;
  shield: 'ready' | 'used' | null;
  totalFindMs: number; fastestFindMs: number | null; fastest7x7Ms: number | null; smallestDelta: number | null;
  missLevels: number[];
  endedBy: 'wrong' | 'timeout' | 'cleared' | null;
  /** Level runs: the plan (null in Classic and Daily). */
  plan: LevelPlan | null;
  /** Targets already found on the current board (multi-target boards). */
  found: number[];
}
export type RunEvent =
  | { type: 'find'; index: number; points: number; speedFrac: number; combo: number; mult: number; streak: number;
      multUp: boolean; gridUp: boolean; regained: boolean; milestone: boolean; rankUp: boolean;
      clutch: boolean; fast: boolean; prevBoard: Board; cleared?: boolean }
  | { type: 'part'; index: number; found: number; total: number }
  | { type: 'saved'; index: number; reason: 'shield' | 'tutorial' }
  | { type: 'wrong'; index: number; oddIndex: number; livesLeft: number; over: boolean; comboAfter: number; prevBoard: Board; decoy?: boolean }
  | { type: 'timeout'; oddIndex: number; livesLeft: number; over: boolean; comboAfter: number; prevBoard: Board };
export interface Step { state: RunState; event: RunEvent | null }
export interface GridGeom { size: number; pad: number; gap: number; n: number }

// ---------------------------------------------------------------- difficulty
const roundDiv = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b));   // a ≥ 0, b > 0: round half up, exact

export function fuseMs(stage: number): number {
  if (stage <= 38) return BANDS.find((b) => stage <= b.to)!.limitMs;
  if (stage <= 48) return 8000;
  if (stage <= 98) return 8000 - 100 * (stage - 48);
  return Math.max(2000, 3000 - 50 * (stage - 98));
}

/** ΔL of a level in units of 1e-4. Integer maths only (exact half-up rounding), so every engine agrees. */
export function stageDeltaU(stage: number, scalePct = DELTA_SCALE_PCT): number {
  const band = BANDS.find((b) => stage <= b.to);
  const raw = band
    ? roundDiv(band.dFrom * (band.to - band.from) + (band.dTo - band.dFrom) * (stage - band.from), band.to - band.from)
    : Math.max(DELTA_FLOOR_U, 240 - 5 * (stage - 38));
  return Math.min(DELTA_MAX_U, Math.max(DELTA_FLOOR_U, roundDiv(raw * scalePct, 100)));
}

export function stageParams(stage: number): StageParams {
  if (!Number.isInteger(stage) || stage < 1) throw new RangeError(`bad stage ${stage}`);
  const deltaU = stageDeltaU(stage), band = BANDS.find((b) => stage <= b.to);
  return { stage, grid: band ? band.grid : 7, deltaU, delta: deltaU / 1e4, limitMs: fuseMs(stage) };
}

/** ΔL units for a board: retry mercy +15% per attempt, capped at 0.2. */
export function boardDeltaU(stage: number, attempt: number): number {
  return Math.min(DELTA_MAX_U, roundDiv(stageParams(stage).deltaU * (20 + 3 * attempt), 20));
}

// ---------------------------------------------------------------- seeding
export function boardSeed(seed: number, stage: number, attempt: number): number {
  let h = (seed ^ Math.imul(stage, 0x9e3779b1) ^ Math.imul(attempt + 1, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}
/** Memoised per seed (a run asks for it on every board). Callers must not mutate the result. */
const hueCache = new Map<number, readonly number[]>();
export function hueOrder(seed: number): readonly number[] {
  let o = hueCache.get(seed);
  if (!o) {
    if (hueCache.size > 64) hueCache.clear();
    o = shuffle(mulberry32((seed ^ 0x5f3759df) >>> 0), HUES.map((_, i) => i));
    hueCache.set(seed, o);
  }
  return o;
}
export function makeBoard(seed: number, stage: number, attempt: number): Board {
  const p = stageParams(stage);
  const delta = boardDeltaU(stage, attempt) / 1e4;
  const r = mulberry32(boardSeed(seed, stage, attempt));
  const cells = p.grid * p.grid;
  const oddIndex = Math.floor(r() * cells);                                   // draw 1
  const hueIndex = hueOrder(seed)[(stage - 1 + 5 * attempt) % HUES.length]!;
  const hue = HUES[hueIndex]!;
  const baseL = hue.lMin + r() * (hue.lMax - hue.lMin);                        // draw 2
  let sign: 1 | -1 = r() < 0.5 ? -1 : 1;                                      // draw 3
  let oddL = baseL + sign * delta;
  if (oddL < L_MIN || oddL > L_MAX) { sign = sign === 1 ? -1 : 1; oddL = baseL + sign * delta; }
  const chroma = fitChroma(baseL, oddL, C_MAX, hue.h);
  const revealL = Math.min(0.95, Math.max(0.2, baseL + sign * Math.min(0.24, 3 * delta)));
  const revealC = fitChroma(revealL, revealL, chroma, hue.h);
  return { stage, attempt, grid: p.grid, cells, oddIndex, hueIndex, h: hue.h, baseL, oddL, sign, chroma,
    delta, limitMs: p.limitMs,
    base: linearToHex(oklchToLinearRgb(baseL, chroma, hue.h)),
    odd: linearToHex(oklchToLinearRgb(oddL, chroma, hue.h)),
    reveal: linearToHex(oklchToLinearRgb(revealL, revealC, hue.h)) };
}

// ---------------------------------------------------------------- colour
export function oklchToLinearRgb(L: number, C: number, hDeg: number): [number, number, number] {
  const hr = (hDeg * Math.PI) / 180, a = C * Math.cos(hr), b = C * Math.sin(hr);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}
export const inGamut = (c: readonly number[]) => c.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
export function fitChroma(L1: number, L2: number, cMax: number, hDeg: number): number {
  const ok = (c: number) => inGamut(oklchToLinearRgb(L1, c, hDeg)) && inGamut(oklchToLinearRgb(L2, c, hDeg));
  if (ok(cMax)) return cMax;
  let lo = 0, hi = cMax;
  for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
  return lo;
}
const encode = (x: number) => { const v = Math.min(1, Math.max(0, x)); return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055; };
export const linearToHex = (c: readonly number[]) =>
  '#' + c.map((x) => Math.round(encode(x) * 255).toString(16).padStart(2, '0')).join('');
export function hexToOklab(hex: string): [number, number, number] {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((u) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = ch as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
          1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
          0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}

// ---------------------------------------------------------------- scoring
export const comboMultiplier = (combo: number) => (combo <= 0 ? 1 : Math.min(MULT_MAX, 1 + Math.floor(combo / MULT_STEP)));
export const speedFraction = (elapsedMs: number, limitMs: number) =>
  limitMs > 0 ? Math.min(1, Math.max(0, 1 - Math.min(limitMs, Math.max(0, elapsedMs)) / limitMs)) : 0;
export const pointsForFind = (stage: number, elapsedMs: number, limitMs: number, comboAfter: number) =>
  Math.round((9 + stage) * (1 + 0.5 * speedFraction(elapsedMs, limitMs))) * comboMultiplier(comboAfter);
export const comboSoundStep = (combo: number) => (combo <= 16 ? combo - 2 : 10 + ((combo - 17) % 5));
export const rankIndex = (level: number) => { let i = 0; RANKS.forEach((r, k) => { if (level >= r.from) i = k; }); return i; };
export const rankFor = (level: number) => RANKS[rankIndex(level)]!;
export const isMilestone = (stage: number) => stage >= MILESTONE_FROM && stage % MILESTONE_EVERY === 0;

// ---------------------------------------------------------------- run
/** The board at `stage` (a level run: board number) and `attempt` of a run. */
export function runBoard(seed: number, plan: LevelPlan | null, stage: number, attempt: number): Board {
  return plan ? makeTwistBoard(seed, stage, attempt, plan.specs[stage - 1]!, plan) : makeBoard(seed, stage, attempt);
}

export function createRun(seed: number, opts: { mode: Mode; tutorial: boolean; plan?: LevelPlan | null }): RunState {
  const plan = opts.plan && opts.plan.specs.length ? opts.plan : null;
  const startStage = opts.mode === 'daily' && !plan ? DAILY_START_STAGE : 1;
  return {
    seed, mode: opts.mode, tutorial: opts.mode === 'classic' && opts.tutorial && !plan, startStage,
    phase: 'playing', stage: startStage, attempt: 0, board: runBoard(seed, plan, startStage, 0),
    lives: MAX_LIVES, score: 0, combo: 0, bestCombo: 0, streak: 0, bestStreak: 0,
    finds: 0, wrongTaps: 0, timeouts: 0, savedTaps: 0, heartsRegained: 0, comeback: false, clutchFinds: 0, fastFinds: 0,
    shield: opts.mode === 'daily' && !plan ? 'ready' : null,
    totalFindMs: 0, fastestFindMs: null, fastest7x7Ms: null, smallestDelta: null, missLevels: [], endedBy: null,
    plan, found: [],
  };
}
export const isTutorialBoard = (s: RunState) => s.tutorial && s.stage === 1;
export const shieldActive = (s: RunState) => s.shield === 'ready' && s.stage < SHIELD_BEFORE_STAGE;

/** Level boards only: total boards in the plan. */
export const planLength = (s: RunState) => s.plan?.specs.length ?? 0;

export function tapTile(s: RunState, index: number, elapsedMs: number): Step {
  if (s.phase !== 'playing' || !Number.isInteger(index) || index < 0 || index >= s.board.cells)
    return { state: s, event: null };
  const targets = boardTargets(s.board);
  if (s.found.includes(index)) return { state: s, event: null }; // re-tapping a found target: ignored
  if (s.board.rule === 'all' && targets.includes(index) && s.found.length + 1 < targets.length) {
    const found = [...s.found, index];
    return { state: { ...s, found }, event: { type: 'part', index, found: found.length, total: targets.length } };
  }
  if (!targets.includes(index)) {
    const reason = isTutorialBoard(s) ? 'tutorial' : shieldActive(s) ? 'shield' : null;
    if (reason) return {
      state: { ...s, savedTaps: s.savedTaps + 1, shield: reason === 'shield' ? 'used' : s.shield },
      event: { type: 'saved', index, reason },
    };
    return miss(s, 'wrong', index);
  }
  const b = s.board, timed = !isTutorialBoard(s);
  const raw = Math.max(0, elapsedMs), e = Math.min(b.limitMs, raw);
  const combo = s.combo + 1, streak = s.streak + 1, mult = comboMultiplier(combo);
  const regained = streak % REGAIN_EVERY === 0 && s.lives < MAX_LIVES;
  const clutch = timed && b.limitMs - raw <= CLUTCH_MS;
  const fast = timed && b.grid === 7 && e <= FAST_FRAC * b.limitMs;
  const nextStage = s.stage + 1;
  const cleared = !!s.plan && nextStage > planLength(s);
  const next = cleared ? b : runBoard(s.seed, s.plan, nextStage, 0);
  // Level boards score on their own eq, so points grow with the level's difficulty as in Classic.
  const points = pointsForFind(b.twist ? (s.plan?.specs[s.stage - 1]?.eq ?? s.stage) : s.stage, e, b.limitMs, combo);
  const state: RunState = {
    ...s, stage: nextStage, attempt: 0, board: next, found: [],
    ...(cleared ? { phase: 'over' as const, endedBy: 'cleared' as const } : {}),
    lives: s.lives + (regained ? 1 : 0), score: s.score + points,
    combo, bestCombo: Math.max(s.bestCombo, combo), streak, bestStreak: Math.max(s.bestStreak, streak),
    finds: s.finds + 1, heartsRegained: s.heartsRegained + (regained ? 1 : 0),
    comeback: s.comeback || (regained && s.lives === 1), clutchFinds: s.clutchFinds + (clutch ? 1 : 0),
    fastFinds: s.fastFinds + (fast ? 1 : 0),
    totalFindMs: s.totalFindMs + e,
    fastestFindMs: s.fastestFindMs === null ? e : Math.min(s.fastestFindMs, e),
    fastest7x7Ms: b.grid === 7 ? (s.fastest7x7Ms === null ? e : Math.min(s.fastest7x7Ms, e)) : s.fastest7x7Ms,
    smallestDelta: s.smallestDelta === null ? b.delta : Math.min(s.smallestDelta, b.delta),
  };
  const level = !!s.plan;
  return { state, event: { type: 'find', index, points, speedFrac: speedFraction(e, b.limitMs), combo, mult, streak,
    multUp: mult > comboMultiplier(combo - 1), gridUp: next.grid > b.grid, regained,
    milestone: !level && isMilestone(nextStage), rankUp: !level && rankIndex(nextStage) > rankIndex(s.stage),
    clutch, fast, prevBoard: b, ...(level ? { cleared } : {}) } };
}

function miss(s: RunState, kind: 'wrong' | 'timeout', index = -1): Step {
  const lives = s.lives - 1, over = lives <= 0;
  const state: RunState = {
    ...s, lives: Math.max(0, lives), combo: s.combo >= MULT_STEP ? MULT_STEP : 0, streak: 0,
    wrongTaps: s.wrongTaps + (kind === 'wrong' ? 1 : 0), timeouts: s.timeouts + (kind === 'timeout' ? 1 : 0),
    missLevels: [...s.missLevels, s.stage],
    phase: over ? 'over' : 'playing', endedBy: over ? kind : null,
    attempt: over ? s.attempt : s.attempt + 1,
    board: over ? s.board : runBoard(s.seed, s.plan, s.stage, s.attempt + 1),
    found: s.plan ? [] : s.found,
  };
  const base = { oddIndex: s.board.oddIndex, livesLeft: state.lives, over, comboAfter: state.combo, prevBoard: s.board };
  const decoy = s.board.decoy !== undefined && index === s.board.decoy;
  return { state, event: kind === 'wrong' ? { type: 'wrong', index, ...base, ...(decoy ? { decoy } : {}) } : { type: 'timeout', ...base } };
}

export function timeoutBoard(s: RunState): Step {
  return s.phase !== 'playing' || isTutorialBoard(s) ? { state: s, event: null } : miss(s, 'timeout');
}

export function toResult(s: RunState, durationMs: number): GameResult {
  const attempts = s.finds + s.wrongTaps + s.timeouts + s.savedTaps;
  if (s.plan) return levelResult(s, durationMs, attempts);
  return {
    score: s.score, level: s.stage, durationMs: Math.max(0, Math.round(durationMs)),
    accuracy: attempts ? s.finds / attempts : 0,
    meta: {
      startLevel: s.startStage, finds: s.finds, bestStreak: s.bestStreak, bestCombo: s.bestCombo,
      wrongTaps: s.wrongTaps, timeouts: s.timeouts, savedTaps: s.savedTaps, shieldUsed: s.shield === 'used',
      heartsRegained: s.heartsRegained, comeback: s.comeback, clutchFinds: s.clutchFinds, fastFinds: s.fastFinds,
      avgFindMs: s.finds ? Math.round(s.totalFindMs / s.finds) : null,
      fastestFindMs: s.fastestFindMs, fastest7x7Ms: s.fastest7x7Ms, smallestDelta: s.smallestDelta,
      firstMissLevel: s.missLevels.length ? s.missLevels[0] : null, missLevels: s.missLevels.slice(),
      maxGrid: s.board.grid, endedBy: s.endedBy,
    },
  };
}

/**
 * A level run's result: no `level` (it never feeds Classic records or the eye rating). `meta.misses` and
 * `meta.cleared` drive the medal (levels.ts); core turns every finite meta number into `RunStats`.
 */
function levelResult(s: RunState, durationMs: number, attempts: number): GameResult {
  const total = planLength(s), cleared = s.endedBy === 'cleared';
  return {
    score: s.score, durationMs: Math.max(0, Math.round(durationMs)),
    accuracy: attempts ? s.finds / attempts : 0,
    meta: {
      cleared: cleared ? 1 : 0, boards: total, found: Math.min(total, s.finds), misses: s.wrongTaps + s.timeouts,
      finds: s.finds, bestStreak: s.bestStreak, bestCombo: s.bestCombo, wrongTaps: s.wrongTaps, timeouts: s.timeouts,
      heartsRegained: s.heartsRegained, comeback: s.comeback, clutchFinds: s.clutchFinds, fastFinds: s.fastFinds,
      avgFindMs: s.finds ? Math.round(s.totalFindMs / s.finds) : null, endedBy: s.endedBy,
      boardFailedAt: cleared ? null : s.stage,
    },
  };
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
export function xpForResult(r: GameResult): number {
  const finds = typeof r.meta?.finds === 'number' ? num(r.meta.finds) : Math.max(0, num(r.level) - 1);
  return 10 + Math.min(50, Math.floor(finds) + Math.floor(num(r.meta?.bestStreak) / 10));
}
export const crossedBest = (prev: number, next: number, best: number | null) =>
  best !== null && best > 0 && prev <= best && next > best;

/**
 * The tile under (x, y). The forgiveness zone (max(6 px, 15 % of a tile)) applies around the target(s) still to
 * find only, never around a decoy: pass `oddIndex` (classic) or the remaining targets.
 */
export function resolveTap(x: number, y: number, g: GridGeom, targets: number | readonly number[]): number {
  const { size, pad, gap, n } = g;
  if (!(x >= 0 && y >= 0 && x <= size && y <= size)) return -1;
  const tile = (size - 2 * pad - (n - 1) * gap) / n, pitch = tile + gap;
  const cx = x - pad, cy = y - pad, f = Math.max(6, 0.15 * tile);
  for (const t of typeof targets === 'number' ? [targets] : targets) {
    const ox = (t % n) * pitch, oy = Math.floor(t / n) * pitch;
    if (cx >= ox - f && cx <= ox + tile + f && cy >= oy - f && cy <= oy + tile + f) return t;
  }
  const col = Math.min(n - 1, Math.max(0, Math.floor((cx + gap / 2) / pitch)));
  const row = Math.min(n - 1, Math.max(0, Math.floor((cy + gap / 2) / pitch)));
  return row * n + col;
}

// ---------------------------------------------------------------- share / results (pure)
/** One block per 5-level stretch reached: 'g' clean, 'y' missed and recovered, 'r' run ended there. */
export function stretchMarks(startLevel: number, level: number, missLevels: readonly number[], ended: boolean): string {
  const first = Math.floor((startLevel - 1) / 5), last = Math.floor((level - 1) / 5);
  let out = '';
  for (let k = first; k <= last; k++) {
    const missed = missLevels.some((m) => Math.floor((m - 1) / 5) === k);
    out += ended && k === last ? 'r' : missed ? 'y' : 'g';
  }
  return out;
}
export const eyePercent = (delta: number | null) => (delta === null ? null : Math.round(delta * 1000) / 10);

// ---------------------------------------------------------------- Results lines + share text (pure; t is injected)
export type T = (key: string, vars?: Record<string, string | number>) => string;
type Hist = { mode: Mode; level?: number; practice?: boolean };
/** Best level reached in earlier counted runs of this mode. history is newest-first and history[0] is this run. */
export function bestLevelBefore(history: readonly Hist[], mode: Mode): number | null {
  let best: number | null = null;
  for (const h of history.slice(1)) if (h.mode === mode && !h.practice && typeof h.level === 'number') best = Math.max(best ?? 0, h.level);
  return best;
}
const metaDelta = (r: GameResult) => (typeof r.meta?.smallestDelta === 'number' ? r.meta.smallestDelta : null);
/**
 * Up to three lines under the score on Results (GDD 6.3). No percentile line: the shell already shows
 * "You beat 82% of players" under the XP card.
 */
export function resultLines(r: GameResult, prevBestLevel: number | null, firstEverRun: boolean, t: T): string[] {
  const level = Math.max(1, Math.floor(num(r.level))), rank = rankFor(level), next = RANKS[rankIndex(level) + 1];
  const pct = eyePercent(metaDelta(r)), rankName = t(`os.rank.${rank.id}`);
  const lines = [pct === null ? `${rank.emoji} ${rankName}` : t('os.results.rankLine', { emoji: rank.emoji, rank: rankName, pct })];
  if (prevBestLevel !== null && level > prevBestLevel) lines.push(t('os.results.furthest'));
  else if (prevBestLevel !== null && prevBestLevel - level >= 1 && prevBestLevel - level <= 3)
    lines.push(t('os.results.shortOfBest', { count: prevBestLevel - level, best: prevBestLevel }));
  else if (next && next.from - level <= 2) lines.push(t('os.results.toRank', { count: next.from - level, rank: t(`os.rank.${next.id}`) }));
  if (firstEverRun && level < 25) lines.push(t('os.results.tipBrightness'));
  return lines;
}

/** The share line's block strip: 🟩 clean stretch, 🟨 missed and recovered, 🟥 the run ended there. ≤ 20 blocks. */
export function shareBlocks(r: GameResult): string {
  const m = r.meta ?? {}, level = Math.max(1, Math.floor(num(r.level)));
  const misses = Array.isArray(m.missLevels) ? m.missLevels.filter((x): x is number => typeof x === 'number') : [];
  let marks = stretchMarks(Math.max(1, Math.floor(num(m.startLevel))), level, misses, m.endedBy === 'wrong' || m.endedBy === 'timeout');
  if (marks.length > 20) marks = marks.slice(0, 19) + marks.slice(-1);
  return [...marks].map((c) => (c === 'g' ? '\u{1F7E9}' : c === 'y' ? '\u{1F7E8}' : '\u{1F7E5}')).join('');
}

export interface ShareInfo { mode: Mode; practice: boolean; dailyNumber: number | null; scoreText: string }
/**
 * Wordle-style share text (GDD 6.4), spoiler-free: rank, stats, one block per 5-level stretch. The shell appends
 * the Play link. "#N" only on the counted daily: a practice run has already seen the boards.
 */
export function shareText(r: GameResult, ctx: ShareInfo, t: T): string {
  const level = Math.max(1, Math.floor(num(r.level))), rank = rankFor(level), pct = eyePercent(metaDelta(r));
  const numbered = ctx.mode === 'daily' && !ctx.practice && ctx.dailyNumber !== null;
  const head = numbered ? `Odd Shade #${ctx.dailyNumber}` : 'Odd Shade';
  const stats = pct === null
    ? t('os.share.statsNoFind', { level, score: ctx.scoreText })
    : t('os.share.stats', { level, pct, score: ctx.scoreText });
  return [`${head} ${rank.emoji} ${t(`os.rank.${rank.id}`)}`, stats, shareBlocks(r)].join('\n');
}
