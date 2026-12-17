import { rampedParam, type GameResult } from '@/lib/games/core';

/**
 * Echo rules. PURE: no React, no timers, no DOM, no Math.random. Every function returns new objects and
 * never mutates its input. The component owns time (it calls beginInput / press / timeout / advance on its
 * scheduler) and maps the returned events to sound and visuals.
 */

// ------------------------------------------------------------------ constants

/** Bump only together with the backend owner: any change to generateSequence changes every daily. */
export const SEQ_VERSION = 1;
export const MAX_ROUNDS = 99;
export const MAX_LIVES = 3;
export const UNLOCK_ROUND = 10;
export const PARTIAL_CAP = 49;
export const DAILY_START_ROUND = 4;
/** startRound = clamp(bestSpan - WARM_START_OFFSET, 1, WARM_START_MAX) */
export const WARM_START_OFFSET = 6;
export const WARM_START_MAX = 6;
export const MEDALS = [
  { span: 8, id: 'bronze' },
  { span: 12, id: 'silver' },
  { span: 16, id: 'gold' },
] as const;

/** pad index -> note index. Pads ordered low->high pitch: bottom-left, bottom-right, mid-left, mid-right, top-left, top-right. */
export const PAD_NOTE: readonly number[] = [0, 1, 2, 3, 4, 5];
/** grid slot (row from top, col from left in an LTR grid) */
export const PAD_SLOT: readonly { row: 0 | 1 | 2; col: 0 | 1 }[] = [
  { row: 2, col: 0 },
  { row: 2, col: 1 },
  { row: 1, col: 0 },
  { row: 1, col: 1 },
  { row: 0, col: 0 },
  { row: 0, col: 1 },
];
export const TEMPO_TABLE: readonly { fromRound: number; onMs: number; gapMs: number }[] = [
  { fromRound: 1, onMs: 520, gapMs: 200 },
  { fromRound: 4, onMs: 450, gapMs: 170 },
  { fromRound: 7, onMs: 390, gapMs: 150 },
  { fromRound: 12, onMs: 340, gapMs: 130 },
  { fromRound: 15, onMs: 300, gapMs: 120 },
  { fromRound: 18, onMs: 270, gapMs: 110 },
  { fromRound: 21, onMs: 240, gapMs: 100 },
];

// Timing (ms). Shared by the component and the tests.
export const FIRST_LEAD_MS = 800;
export const ROUND_LEAD_MS = 350;
export const REPEAT_GAP_MS = 180;
export const STEP_FADE_IN_MS = 50;
export const STEP_FADE_OUT_MS = 40;
export const EARLY_TAP_WINDOW_MS = 250;
export const CLEAR_HOLD_SHORT_MS = 350;
export const CLEAR_HOLD_MS = 550;
export const NEW_BEST_EXTRA_MS = 650;
export const MEDAL_EXTRA_MS = 400;
export const MILESTONE_EXTRA_MS = 300;
export const CUE_DELAY_MS = 160;
export const UNLOCK_INTRO_MS = 1300;
export const UNLOCK_INTRO_SHORT_MS = 500;
/** How many times ever the full unlock intro plays before the short one takes over. */
export const UNLOCK_INTRO_FULL_COUNT = 3;
export const MISS_HOLD_MS = 1200;
export const GAME_OVER_HOLD_MS = 1500;
export const GAME_OVER_CUE_MS = 450;
export const COMPLETE_HOLD_MS = 1500;
export const RESUME_LEAD_MS = 600;
export const IDLE_LIMIT_MS = 5000;
export const IDLE_WARN_MS = 2000;
export const IDLE_TICKS_AT: readonly number[] = [2000, 1000];
export const IDLE_MAX_DELTA_MS = 250;
export const IDLE_RESUME_MIN_MS = 3000;
export const PRESS_MIN_LIT_MS = 120;
export const PRESS_MAX_LIT_MS = 400;
export const TAP_DEBOUNCE_MS = 40;
export const CLICK_DEDUPE_MS = 500;
export const IGNORED_DIP_MS = 60;
/** Correct-pad reveal after a miss: two silent pulses. */
export const REVEAL_ON_MS = 200;
export const REVEAL_OFF_MS = 150;

// ------------------------------------------------------------------ types

export type Mode = 'classic' | 'daily';
/** `compose`: a Duet level's free tap after the answer (levels only). */
export type Phase = 'watch' | 'input' | 'compose' | 'cleared' | 'missed' | 'over';
export type MedalId = 'bronze' | 'silver' | 'gold';

export interface EchoState {
  readonly sequence: readonly number[];
  readonly startRound: number;
  /** 1-based; target length = round */
  readonly round: number;
  readonly phase: Phase;
  /** correct taps in the current attempt, 0..round */
  readonly inputIndex: number;
  readonly lives: number;
  /** clean streak (cosmetic) */
  readonly combo: number;
  readonly maxCombo: number;
  /** misses in the current round, across retries */
  readonly roundMisses: number;
  /** max inputIndex at a miss in the current round */
  readonly roundBestPartial: number;
  readonly misses: number;
  readonly correctTaps: number;
  /** = span = GameResult.level (incl. warm-start credit) */
  readonly roundsCleared: number;
  readonly clearedOnLastLife: number;
  /** rounds cleared on a slowed replay */
  readonly assistedClears: number;
  readonly lastMiss: { readonly round: number; readonly inputIndex: number; readonly reason: 'wrong' | 'timeout' } | null;
  readonly complete: boolean;
  /** One letter per round cleared in THIS run (credited rounds excluded): 'c' clean, 'r' cleared on a retry. */
  readonly log: string;
  /** Classic/Daily: CLASSIC_RULES. Level runs: that level's rules (twists, pads, tempo, target). */
  readonly rules: RunRules;
  /** Level runs: the run seed (ghost streams). 0 for Classic/Daily, which never draw streams. */
  readonly seed: number;
  /** Level runs: this round's plan (what plays, what to tap back), computed once per round. null for Classic/Daily. */
  readonly plan: RoundPlan | null;
  /** Duet notes the player wrote. */
  readonly composed: number;
}

export type PressEvent =
  | { type: 'ignored' }
  | { type: 'correct'; pad: number; inputIndex: number }
  | {
      type: 'cleared';
      pad: number;
      round: number;
      roundsCleared: number;
      combo: number;
      streakTierUp: boolean;
      milestone: boolean;
      assisted: boolean;
      complete: boolean;
      /** Duet: the pad the player wrote into the melody (levels only). */
      composed?: number | null;
    }
  | { type: 'answered'; pad: number; round: number }
  | {
      type: 'miss';
      pad: number | null;
      expected: number;
      reason: 'wrong' | 'timeout';
      livesLeft: number;
      inputIndex: number;
      round: number;
      soClose: boolean;
    }
  | {
      type: 'gameOver';
      pad: number | null;
      expected: number;
      reason: 'wrong' | 'timeout';
      inputIndex: number;
      round: number;
      soClose: boolean;
    };

export interface Step {
  state: EchoState;
  event: PressEvent;
}

// ------------------------------------------------------------------ rng + sequence

/** Echo's own frozen copy of core's mulberry32, so a core change can never silently change dailies. */
export function echoMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function padCountForRound(round: number): 4 | 6 {
  return round < UNLOCK_ROUND ? 4 : 6;
}

export function isPadActive(round: number, pad: number): boolean {
  return Number.isInteger(pad) && pad >= 0 && pad < padCountForRound(round);
}

/**
 * The whole run's melody. FROZEN (SEQ_VERSION 1): exactly one rng() per step, drawn before the rules;
 * `allowed` is ascending and only shrunk with filter.
 */
export function generateSequence(rng: () => number, length: number = MAX_ROUNDS): number[] {
  const seq: number[] = [];
  for (let i = 0; i < length; i++) {
    const r = rng();
    let allowed: number[];
    if (i === UNLOCK_ROUND - 1) {
      allowed = [4, 5];
    } else {
      const count = padCountForRound(i + 1);
      allowed = Array.from({ length: count }, (_, k) => k);
      if (i === 1 || i === 2) {
        const prev = seq[i - 1];
        allowed = allowed.filter((p) => p !== prev);
      }
      if (i >= 2 && seq[i - 1] === seq[i - 2]) {
        const prev = seq[i - 1];
        allowed = allowed.filter((p) => p !== prev);
      }
    }
    seq.push(allowed[Math.min(allowed.length - 1, Math.floor(r * allowed.length))]!);
  }
  return seq;
}

// ------------------------------------------------------------------ tempo + playback

export function tierIndex(round: number): number {
  const r = Number.isFinite(round) && round >= 1 ? round : 1;
  let tier = 0;
  for (let i = 0; i < TEMPO_TABLE.length; i++) if (r >= TEMPO_TABLE[i]!.fromRound) tier = i;
  return tier;
}

export function tempoForRound(round: number): { onMs: number; gapMs: number } {
  const { onMs, gapMs } = TEMPO_TABLE[tierIndex(round)]!;
  return { onMs, gapMs };
}

export function isSlowReplay(round: number, roundMisses: number): boolean {
  return roundMisses >= 2 && tierIndex(round) > 0;
}

export function tempoForAttempt(round: number, roundMisses: number): { onMs: number; gapMs: number } {
  if (!isSlowReplay(round, roundMisses)) return tempoForRound(round);
  const { onMs, gapMs } = TEMPO_TABLE[tierIndex(round) - 1]!;
  return { onMs, gapMs };
}

export function isTempoChange(round: number): boolean {
  return round !== 1 && TEMPO_TABLE.some((t) => t.fromRound === round);
}

export interface PlaybackPlan {
  steps: { pad: number; onAt: number; offAt: number }[];
  totalMs: number;
}

/** Step timings relative to the first light-on. A same-pad repeat always gets at least REPEAT_GAP_MS of dark. */
export function playbackPlan(sequence: readonly number[], round: number, roundMisses: number): PlaybackPlan {
  const { onMs, gapMs } = tempoForAttempt(round, roundMisses);
  const steps: PlaybackPlan['steps'] = [];
  const n = Math.max(0, Math.min(round, sequence.length));
  for (let i = 0; i < n; i++) {
    const pad = sequence[i]!;
    const onAt = i === 0 ? 0 : steps[i - 1]!.offAt + (pad === sequence[i - 1] ? Math.max(gapMs, REPEAT_GAP_MS) : gapMs);
    steps.push({ pad, onAt, offAt: onAt + onMs });
  }
  return { steps, totalMs: n ? steps[n - 1]!.offAt : 0 };
}

// ------------------------------------------------------------------ run

export function bestSpan(best: number | null): number {
  if (best == null || !Number.isFinite(best)) return 0;
  return Math.floor(Math.max(0, best) / 100);
}

export function startRoundFor(mode: Mode, best: number | null): number {
  if (mode === 'daily') return DAILY_START_ROUND;
  return Math.min(WARM_START_MAX, Math.max(1, bestSpan(best) - WARM_START_OFFSET));
}

export function createRun(rng: () => number, startRound = 1): EchoState {
  const start = Math.min(MAX_ROUNDS, Math.max(1, Math.floor(startRound)));
  const credit = start - 1;
  return {
    sequence: generateSequence(rng, MAX_ROUNDS),
    startRound: start,
    round: start,
    phase: 'watch',
    inputIndex: 0,
    lives: MAX_LIVES,
    combo: credit,
    maxCombo: credit,
    roundMisses: 0,
    roundBestPartial: 0,
    misses: 0,
    correctTaps: 0,
    roundsCleared: credit,
    clearedOnLastLife: 0,
    assistedClears: 0,
    lastMiss: null,
    complete: false,
    log: '',
    rules: CLASSIC_RULES,
    seed: 0,
    plan: null,
    composed: 0,
  };
}

export function scoreOf(s: EchoState): number {
  return 100 * s.roundsCleared + Math.min(PARTIAL_CAP, s.roundBestPartial);
}

/** Score display: the melody length. 1..99 can only be a near-miss gap ("1 away"). */
export function formatNotes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 100) return '1';
  return String(Math.round(n / 100));
}

export function target(s: EchoState): readonly number[] {
  return s.sequence.slice(0, s.round);
}

export function streakTier(combo: number): 0 | 1 | 2 | 3 {
  return Math.min(3, Math.floor(Math.max(0, combo) / 4)) as 0 | 1 | 2 | 3;
}

export function medalFor(span: number): MedalId | null {
  let medal: MedalId | null = null;
  for (const m of MEDALS) if (span >= m.span) medal = m.id;
  return medal;
}

export function beginInput(s: EchoState): EchoState {
  if (s.phase !== 'watch') return s;
  return { ...s, phase: 'input', inputIndex: 0 };
}

function isSoClose(round: number, inputIndex: number): boolean {
  return round >= 4 && inputIndex >= round - 2;
}

function miss(s: EchoState, pad: number | null, reason: 'wrong' | 'timeout', expected = s.sequence[s.inputIndex] ?? -1): Step {
  const lives = s.lives - 1;
  const soClose = isSoClose(s.round, s.inputIndex);
  const state: EchoState = {
    ...s,
    phase: lives <= 0 ? 'over' : 'missed',
    lives: Math.max(0, lives),
    combo: 0,
    misses: s.misses + 1,
    roundMisses: s.roundMisses + 1,
    roundBestPartial: Math.max(s.roundBestPartial, s.inputIndex),
    lastMiss: { round: s.round, inputIndex: s.inputIndex, reason },
  };
  const base = { pad, expected, reason, inputIndex: s.inputIndex, round: s.round, soClose };
  return lives <= 0
    ? { state, event: { type: 'gameOver', ...base } }
    : { state, event: { type: 'miss', ...base, livesLeft: lives } };
}

export function press(s: EchoState, pad: number): Step {
  if (s.rules.kind === 'level') return pressLevel(s, pad);
  if (s.phase !== 'input' || !isPadActive(s.round, pad)) return { state: s, event: { type: 'ignored' } };
  if (pad !== s.sequence[s.inputIndex]) return miss(s, pad, 'wrong');

  const inputIndex = s.inputIndex + 1;
  const correctTaps = s.correctTaps + 1;
  if (inputIndex < s.round) {
    return { state: { ...s, inputIndex, correctTaps }, event: { type: 'correct', pad, inputIndex } };
  }

  const combo = s.roundMisses === 0 ? s.combo + 1 : 0;
  const assisted = isSlowReplay(s.round, s.roundMisses);
  const complete = s.round >= MAX_ROUNDS;
  const state: EchoState = {
    ...s,
    inputIndex,
    correctTaps,
    phase: complete ? 'over' : 'cleared',
    complete,
    roundsCleared: s.roundsCleared + 1,
    roundBestPartial: 0, // the partial only counts for a failed try at the CURRENT round
    combo,
    maxCombo: Math.max(s.maxCombo, combo),
    clearedOnLastLife: s.clearedOnLastLife + (s.lives === 1 ? 1 : 0),
    assistedClears: s.assistedClears + (assisted ? 1 : 0),
    log: s.log + (s.roundMisses === 0 ? 'c' : 'r'),
  };
  return {
    state,
    event: {
      type: 'cleared',
      pad,
      round: s.round,
      roundsCleared: state.roundsCleared,
      combo,
      streakTierUp: streakTier(combo) > streakTier(s.combo),
      milestone: s.round % 5 === 0,
      assisted,
      complete,
    },
  };
}

/** The 5 s idle limit ran out: a miss with no pad. */
export function timeout(s: EchoState): Step {
  if (s.rules.kind === 'level') {
    if (s.phase === 'compose') return composeTimeout(s);
    if (s.phase !== 'input') return { state: s, event: { type: 'ignored' } };
    return miss(s, null, 'timeout', expectedAt(s));
  }
  if (s.phase !== 'input') return { state: s, event: { type: 'ignored' } };
  return miss(s, null, 'timeout');
}

export function advance(s: EchoState): EchoState {
  if (s.rules.kind === 'level') {
    const next = advanceClassic(s);
    return next === s ? s : { ...next, plan: planRound(next) };
  }
  return advanceClassic(s);
}

function advanceClassic(s: EchoState): EchoState {
  if (s.phase === 'cleared') {
    return { ...s, phase: 'watch', round: s.round + 1, inputIndex: 0, roundMisses: 0, roundBestPartial: 0 };
  }
  if (s.phase === 'missed') return { ...s, phase: 'watch', inputIndex: 0 };
  return s;
}

export function isUnlockEntry(prev: EchoState, next: EchoState): boolean {
  return prev.phase === 'cleared' && next.round === UNLOCK_ROUND;
}

// ------------------------------------------------------------------ celebrations

export type Cue = 'complete' | 'newBest' | 'medal' | 'milestone' | 'streak' | 'resolve';
export interface Celebration {
  cue: Cue;
  /** string key */
  pill: string;
  vars?: Record<string, number | string>;
  holdMs: number;
  newBest: boolean;
  medal: MedalId | null;
  tier: number;
}

export interface CelebrationCtx {
  mode: Mode;
  practice: boolean;
  bestSpan: number;
  bestCelebrated: boolean;
}

/** One cue and one pill per clear. The holds of every moment that applies add up. */
export function celebrationFor(ev: Extract<PressEvent, { type: 'cleared' }>, ctx: CelebrationCtx): Celebration {
  const tier = streakTier(ev.combo);
  if (ev.complete) {
    return { cue: 'complete', pill: 'pill.perfect', holdMs: COMPLETE_HOLD_MS, newBest: false, medal: null, tier };
  }
  const newBest = !ctx.practice && !ctx.bestCelebrated && ctx.bestSpan > 0 && ev.roundsCleared > ctx.bestSpan;
  const medalHit = ctx.mode === 'daily' ? MEDALS.find((m) => m.span === ev.roundsCleared) : undefined;
  const medal: MedalId | null = medalHit ? medalHit.id : null;
  let holdMs = ev.round <= 5 ? CLEAR_HOLD_SHORT_MS : CLEAR_HOLD_MS;
  if (newBest) holdMs += NEW_BEST_EXTRA_MS;
  if (medal) holdMs += MEDAL_EXTRA_MS;
  if (ev.milestone) holdMs += MILESTONE_EXTRA_MS;

  const base = { holdMs, newBest, medal, tier };
  if (newBest) return { ...base, cue: 'newBest', pill: 'pill.newBest' };
  if (medal) return { ...base, cue: 'medal', pill: `pill.medal.${medal}` };
  if (ev.milestone) return { ...base, cue: 'milestone', pill: 'pill.milestone', vars: { n: ev.round } };
  if (ev.streakTierUp) return { ...base, cue: 'streak', pill: 'pill.inARow', vars: { n: ev.combo } };
  return { ...base, cue: 'resolve', pill: 'pill.nice' };
}

// ------------------------------------------------------------------ idle timer

/** Advance the idle countdown. A sample gap over IDLE_MAX_DELTA_MS is a stall (jank, backgrounding) and is ignored. */
export function idleTick(remaining: number, deltaMs: number): { remaining: number; ticks: number; timedOut: boolean } {
  if (!(deltaMs >= 0) || deltaMs > IDLE_MAX_DELTA_MS) return { remaining, ticks: 0, timedOut: false };
  const next = remaining - deltaMs;
  const ticks = IDLE_TICKS_AT.filter((t) => remaining > t && t >= next).length;
  return { remaining: Math.max(0, next), ticks, timedOut: next <= 0 };
}

// ------------------------------------------------------------------ result + xp

export function toResult(s: EchoState, durationMs: number, mode: Mode): GameResult {
  const taps = s.correctTaps + s.misses;
  const lm = s.lastMiss;
  return {
    score: scoreOf(s),
    level: s.roundsCleared,
    durationMs: Math.max(0, Math.round(durationMs)),
    accuracy: taps ? s.correctTaps / taps : 0,
    meta: {
      mode,
      span: s.roundsCleared,
      partial: Math.min(PARTIAL_CAP, s.roundBestPartial),
      startRound: s.startRound,
      maxCombo: s.maxCombo,
      misses: s.misses,
      livesLeft: s.lives,
      clearedOnLastLife: s.clearedOnLastLife,
      assistedClears: s.assistedClears,
      lastRound: s.round,
      missedAt: lm ? lm.inputIndex + 1 : null,
      soClose: lm != null && isSoClose(lm.round, lm.inputIndex),
      medal: mode === 'daily' ? medalFor(s.roundsCleared) : null,
      padsUnlocked: s.round >= UNLOCK_ROUND,
      complete: s.complete,
      /** Spoiler-free run summary for the share strip: the log, plus 'x' for the round that ended the run. */
      rounds: s.log + (s.phase === 'over' && !s.complete ? 'x' : ''),
      seqVersion: SEQ_VERSION,
    },
  };
}

/** Span of any result: meta.span, else level, else derived from the score (a quit daily only carries the score). */
export function spanOf(r: GameResult): number {
  const meta = r.meta as { span?: unknown } | undefined;
  const span = Number(meta?.span ?? r.level ?? bestSpan(r.score));
  return Number.isFinite(span) ? Math.max(0, span) : 0;
}

export function xpForResult(r: GameResult): number {
  const span = spanOf(r);
  const maxCombo = Number((r.meta as { maxCombo?: unknown } | undefined)?.maxCombo ?? 0) || 0;
  return 10 + Math.min(50, Math.floor(3 * span + 2 * Math.floor(Math.max(0, maxCombo) / 4)));
}

// ------------------------------------------------------------------ Endless tempo: a small step every round

/**
 * Classic/Daily tempo. TEMPO_TABLE jumped in 6 tiers (520 → 450 ms at round 4, a 13 % step); Endless now gets a
 * little faster every round instead: −14 ms on and −5 ms dark per round, reaching the table's floor (240/100) at
 * round 21. The ramp runs through the old tiers (within 46 ms of them at every round, about 2 % slower on average over
 * rounds 1–20), so runs stay comparable with the all-time board. Melody, hearts, scoring and toResult are unchanged.
 * The slowed replay (2nd miss in a round, from round 4) plays the tempo of 3 rounds earlier (about one old tier).
 */
export const CLASSIC_RAMP = { on: { base: 520, per: -14, floor: 240 }, gap: { base: 200, per: -5, floor: 100 } } as const;

export function classicTempo(round: number, roundMisses = 0): { onMs: number; gapMs: number } {
  const r0 = Number.isFinite(round) && round >= 1 ? Math.floor(round) : 1;
  const r = isSlowReplay(r0, roundMisses) ? Math.max(1, r0 - 3) : r0;
  const { on, gap } = CLASSIC_RAMP;
  return { onMs: rampedParam(on.base, on.per, on.floor, r), gapMs: rampedParam(gap.base, gap.per, gap.floor, r) };
}

/** Classic/Daily Watch timings on the per-round ramp (same repeat-gap rule as playbackPlan). */
export function classicPlaybackPlan(sequence: readonly number[], round: number, roundMisses: number): PlaybackPlan {
  const { onMs, gapMs } = classicTempo(round, roundMisses);
  const steps: PlaybackPlan['steps'] = [];
  const n = Math.max(0, Math.min(round, sequence.length));
  for (let i = 0; i < n; i++) {
    const pad = sequence[i]!;
    const onAt = i === 0 ? 0 : steps[i - 1]!.offAt + (pad === sequence[i - 1] ? Math.max(gapMs, REPEAT_GAP_MS) : gapMs);
    steps.push({ pad, onAt, offAt: onAt + onMs });
  }
  return { steps, totalMs: n ? steps[n - 1]!.offAt : 0 };
}

// ------------------------------------------------------------------ levels: rules, twists, round plan

export type TwistId = 'reverse' | 'ghost' | 'duet' | 'mirror';
export const TWISTS: readonly TwistId[] = ['reverse', 'ghost', 'duet', 'mirror'];
/** Level melodies are drawn this long; no level target is longer. */
export const STAGE_MAX_LEN = 14;
/** Every Watch step of every kind keeps onMs + gapMs ≥ this (under 3 flashes per second). */
export const MIN_STEP_MS = 340;
/** Slowed replay on a level (2nd miss in a round): this much longer on and dark. */
export const LEVEL_SLOW_ON_MS = 60;
export const LEVEL_SLOW_GAP_MS = 20;
export const COMPOSE_LIMIT_MS = IDLE_LIMIT_MS;

export interface RunRules {
  readonly kind: 'classic' | 'level';
  /** 'grow' = Classic (4 pads, 6 from round 10). */
  readonly pads: 4 | 6 | 'grow';
  /** Level runs: fixed tempo. null = Classic's per-round ramp. */
  readonly tempo: { readonly onMs: number; readonly gapMs: number } | null;
  /** The round that clears the level (null = endless). */
  readonly targetLen: number | null;
  readonly twists: readonly TwistId[];
  /** Ghost flashes per round (Ghost notes twist). */
  readonly ghosts: number;
}

export const CLASSIC_RULES: RunRules = { kind: 'classic', pads: 'grow', tempo: null, targetLen: null, twists: [], ghosts: 0 };

/** What a level run needs (levels.ts builds it from the level's params). */
export interface LevelRunSpec {
  target: number;
  start: number;
  pads: 4 | 6;
  onMs: number;
  gapMs: number;
  ghosts: number;
  twists: readonly TwistId[];
}

export interface PlayStep {
  readonly pad: number;
  readonly kind: 'note' | 'ghost';
  /** Progress dot this note fills (null for a ghost). */
  readonly dot: number | null;
}

export interface RoundPlan {
  readonly melody: readonly number[];
  /** What to tap, in order. */
  readonly answer: readonly number[];
  /** What lights during Watch. */
  readonly play: readonly PlayStep[];
  /** Duet: after the answer the player writes the next note. */
  readonly compose: boolean;
  /** Duet: this pad would make three in a row, so it can't be written. */
  readonly blocked: number | null;
}

/** Frozen FNV-1a over UTF-16 code units (depth doc V1). */
export function echoHash(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A per-round random stream, independent of the melody's draws ('t' = twists). */
export function streamRng(seed: number, round: number, stream: 'm' | 't'): () => number {
  return echoMulberry32(echoHash(`${seed}|${stream}|${round}`));
}

/** Level melodies: generateSequence's rules without the pad unlock. Exactly one rng() per note, drawn first. */
export function generateMelody(rng: () => number, length: number, pads: 4 | 6): number[] {
  const s: number[] = [];
  for (let i = 0; i < length; i++) {
    const r = rng();
    let allowed = Array.from({ length: pads }, (_, k) => k);
    if (i === 1 || i === 2) allowed = allowed.filter((p) => p !== s[i - 1]);
    if (i >= 2 && s[i - 1] === s[i - 2]) allowed = allowed.filter((p) => p !== s[i - 1]);
    s.push(allowed[Math.min(allowed.length - 1, Math.floor(r * allowed.length))]!);
  }
  return s;
}

/**
 * Ghost notes: `min(k, n)` hollow flashes, each just BEFORE a melody note (so the last step is always real), on a pad
 * different from that note and the one before it. Draws: k positions (splice), then one pad per position, ascending.
 */
export function insertGhosts(melody: readonly number[], k: number, pads: 4 | 6, rr: () => number): PlayStep[] {
  const n = melody.length;
  const count = Math.max(0, Math.min(k, n));
  const rest = Array.from({ length: n }, (_, i) => i);
  const chosen: number[] = [];
  for (let j = 0; j < count; j++) chosen.push(rest.splice(Math.floor(rr() * rest.length), 1)[0]!);
  chosen.sort((a, b) => a - b);
  const ghostAt = new Map<number, number>();
  for (const p of chosen) {
    const avoid = new Set([melody[p], ...(p > 0 ? [melody[p - 1]] : [])]);
    const allowed = Array.from({ length: pads }, (_, x) => x).filter((x) => !avoid.has(x));
    ghostAt.set(p, allowed[Math.floor(rr() * allowed.length)]!);
  }
  const play: PlayStep[] = [];
  melody.forEach((pad, i) => {
    if (ghostAt.has(i)) play.push({ pad: ghostAt.get(i)!, kind: 'ghost', dot: null });
    play.push({ pad, kind: 'note', dot: i });
  });
  return play;
}

/** Mirror: same row, other column (0↔1, 2↔3, 4↔5). The board is always LTR, so left/right is physical. */
export const mirrorPad = (pad: number): number => pad ^ 1;

export function answerFor(melody: readonly number[], twists: readonly TwistId[]): number[] {
  let a = [...melody];
  if (twists.includes('reverse')) a.reverse();
  if (twists.includes('mirror')) a = a.map(mirrorPad);
  return a;
}

/** Duet: write `pad` at index `at`, then break any triple after it (lowest other pad). */
export function composeInto(sequence: readonly number[], at: number, pad: number, pads: 4 | 6): number[] {
  const s = [...sequence];
  s[at] = pad;
  for (let i = Math.max(2, at + 1); i < s.length; i++) {
    if (s[i] === s[i - 1] && s[i - 1] === s[i - 2]) s[i] = Array.from({ length: pads }, (_, p) => p).find((p) => p !== s[i - 1])!;
  }
  return s;
}

export function padsFor(s: EchoState): 4 | 6 {
  return s.rules.pads === 'grow' ? padCountForRound(s.round) : s.rules.pads;
}

export function isPadActiveIn(s: EchoState, pad: number): boolean {
  return Number.isInteger(pad) && pad >= 0 && pad < padsFor(s);
}

/** The pad the next tap must hit. */
export function expectedAt(s: EchoState): number {
  return s.plan ? (s.plan.answer[s.inputIndex] ?? -1) : (s.sequence[s.inputIndex] ?? -1);
}

/** Duet compose rounds: every second round after the first, never the level's final round. */
export function isComposeRound(rules: RunRules, startRound: number, round: number): boolean {
  return rules.twists.includes('duet') && rules.targetLen != null && round < rules.targetLen && (round - startRound) % 2 === 1;
}

export function planRound(s: EchoState): RoundPlan {
  const melody = s.sequence.slice(0, s.round);
  const pads = padsFor(s);
  const answer = answerFor(melody, s.rules.twists);
  const play: PlayStep[] =
    s.rules.ghosts > 0 && s.rules.twists.includes('ghost')
      ? insertGhosts(melody, s.rules.ghosts, pads, streamRng(s.seed, s.round, 't'))
      : melody.map((pad, i) => ({ pad, kind: 'note' as const, dot: i }));
  const compose = isComposeRound(s.rules, s.startRound, s.round);
  const r = s.round;
  const blocked = compose && r >= 2 && melody[r - 1] === melody[r - 2] ? melody[r - 1]! : null;
  return { melody, answer, play, compose, blocked };
}

export function createLevelRun(spec: LevelRunSpec, seed: number): EchoState {
  const target = Math.max(1, Math.min(STAGE_MAX_LEN, Math.floor(spec.target)));
  const start = Math.max(1, Math.min(target, Math.floor(spec.start)));
  const rules: RunRules = {
    kind: 'level',
    pads: spec.pads,
    tempo: { onMs: spec.onMs, gapMs: spec.gapMs },
    targetLen: target,
    twists: [...spec.twists],
    ghosts: spec.twists.includes('ghost') ? Math.max(0, Math.floor(spec.ghosts)) : 0,
  };
  const base = createRun(() => 0, 1);
  const s: EchoState = {
    ...base,
    sequence: generateMelody(echoMulberry32(seed), STAGE_MAX_LEN, spec.pads),
    startRound: start,
    round: start,
    combo: 0,
    maxCombo: 0,
    roundsCleared: start - 1,
    rules,
    seed: seed >>> 0,
  };
  return { ...s, plan: planRound(s) };
}

/** A level is cleared when its target round is played back. */
export function isLevelCleared(s: EchoState): boolean {
  return s.rules.kind === 'level' && s.complete;
}

function clearRound(s: EchoState, pad: number, composed: number | null): Step {
  const combo = s.roundMisses === 0 ? s.combo + 1 : 0;
  const assisted = s.roundMisses >= 2; // a level's slowed replay starts at the 2nd miss in any round
  const complete = s.rules.targetLen != null && s.round >= s.rules.targetLen;
  const state: EchoState = {
    ...s,
    phase: complete ? 'over' : 'cleared',
    complete,
    roundsCleared: s.roundsCleared + 1,
    roundBestPartial: 0,
    combo,
    maxCombo: Math.max(s.maxCombo, combo),
    clearedOnLastLife: s.clearedOnLastLife + (s.lives === 1 ? 1 : 0),
    assistedClears: s.assistedClears + (assisted ? 1 : 0),
    composed: s.composed + (composed != null ? 1 : 0),
    log: s.log + (s.roundMisses === 0 ? 'c' : 'r'),
  };
  return {
    state,
    event: {
      type: 'cleared',
      pad,
      round: s.round,
      roundsCleared: state.roundsCleared,
      combo,
      streakTierUp: streakTier(combo) > streakTier(s.combo),
      milestone: false,
      assisted,
      complete,
      composed,
    },
  };
}

function pressLevel(s: EchoState, pad: number): Step {
  const plan = s.plan;
  if (!plan || !isPadActiveIn(s, pad)) return { state: s, event: { type: 'ignored' } };
  if (s.phase === 'compose') {
    if (pad === plan.blocked) return { state: s, event: { type: 'ignored' } };
    const sequence = composeInto(s.sequence, s.round, pad, padsFor(s));
    return clearRound({ ...s, sequence }, pad, pad);
  }
  if (s.phase !== 'input') return { state: s, event: { type: 'ignored' } };
  const expected = plan.answer[s.inputIndex] ?? -1;
  if (pad !== expected) return miss(s, pad, 'wrong', expected);
  const inputIndex = s.inputIndex + 1;
  const next: EchoState = { ...s, inputIndex, correctTaps: s.correctTaps + 1 };
  if (inputIndex < s.round) return { state: next, event: { type: 'correct', pad, inputIndex } };
  if (plan.compose) return { state: { ...next, phase: 'compose' }, event: { type: 'answered', pad, round: s.round } };
  return clearRound(next, pad, null);
}

/** Duet: no note written in time. The melody's own next note stays; the round clears; no penalty. */
export function composeTimeout(s: EchoState): Step {
  if (s.phase !== 'compose') return { state: s, event: { type: 'ignored' } };
  return clearRound(s, -1, null);
}

export interface TimedStep extends PlayStep {
  onAt: number;
  offAt: number;
}

/** Watch steps of the current round with their timings (Classic: the per-round ramp; levels: the level's tempo). */
export function playbackFor(s: EchoState): { steps: TimedStep[]; totalMs: number } {
  let onMs: number;
  let gapMs: number;
  let play: readonly PlayStep[];
  if (s.rules.tempo && s.plan) {
    const slow = s.roundMisses >= 2;
    onMs = s.rules.tempo.onMs + (slow ? LEVEL_SLOW_ON_MS : 0);
    gapMs = s.rules.tempo.gapMs + (slow ? LEVEL_SLOW_GAP_MS : 0);
    play = s.plan.play;
  } else {
    const plan = classicPlaybackPlan(s.sequence, s.round, s.roundMisses);
    return { steps: plan.steps.map((st, i) => ({ ...st, kind: 'note', dot: i })), totalMs: plan.totalMs };
  }
  const steps: TimedStep[] = [];
  play.forEach((st, i) => {
    const prev = steps[i - 1];
    const onAt = !prev ? 0 : prev.offAt + (st.pad === prev.pad ? Math.max(gapMs, REPEAT_GAP_MS) : gapMs);
    steps.push({ ...st, onAt, offAt: onAt + onMs });
  });
  return { steps, totalMs: steps.length ? steps[steps.length - 1]!.offAt : 0 };
}

/** A level run's result: Classic's result plus the level's own numbers (core turns finite meta numbers into RunStats). */
export function toLevelResult(s: EchoState, durationMs: number): GameResult {
  const r = toResult(s, durationMs, 'classic');
  return {
    ...r,
    meta: {
      ...r.meta,
      kind: 'level',
      complete: false,
      cleared: isLevelCleared(s) ? 1 : 0,
      target: s.rules.targetLen ?? 0,
      composed: s.composed,
      twists: s.rules.twists.join('+'),
    },
  };
}
