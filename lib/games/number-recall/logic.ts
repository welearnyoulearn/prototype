/**
 * Number Recall rules: pure functions, no React, no timers, no Math.random, no DOM.
 * Spec: .ops/gdd/number-recall.md §9. The component owns the clock and passes `roundMs` in.
 */
import { daysBetween, hashString, mulberry32, type GameResult } from '@/lib/games/core';

// ---------------------------------------------------------------- constants (§9.1)

export const START_SPAN = 4, MAX_SPAN = 25, DAILY_START_SPAN = 5, DAILY_END_SPAN = 14;
export const MAX_LIVES = 3, HEART_BACK_EVERY = 2;
export const SPEED_PER_N = 8, CREDIT_SPEED_PER_N = 4;
export const QUICK_START_MIN_RECORD = 9, QUICK_START_BACKOFF = 3, QUICK_START_MAX = 9;
export const REVEAL_LOCK_MS = 250, STRIKE_HOLD_MS = 1100, OVER_HOLD_MS = 1500, OVER_REVEAL_MS = 700, COMPLETE_HOLD_MS = 1500;
export const AUTOHIDE_GRACE_MS = 150, TICK_WINDOW_MS = 3000;
export const QUICK_STUDY_MS = 2000, AYUMU_STUDY_MS = 1500; // Speed Reader (n≥8) / Beat Ayumu (n≥9)
export const COACH_ROUNDS = 2, COACH_FREE_RETRIES = 2;
export const LAYOUT_MAX_TRIES = 64;
export const DAILY_EPOCH = '2026-11-01';
export const DAILY_BOARDS = DAILY_END_SPAN - DAILY_START_SPAN + 1;

// §3.2 tables, index n-4 (n = 4..25). FROZEN after launch; copied verbatim from .ops/research/number-recall-sim/layout.mjs
export const BAND_FIRST: ReadonlyArray<readonly [number, number]> = [[0,0],[0,1],[0,2],[1,3],[1,4],[2,6],[3,8],[4,9],[6,12],[7,14],[9,17],
  [11,20],[13,23],[15,26],[18,30],[21,34],[23,37],[26,41],[29,46],[33,51],[36,56],[40,60]];
export const BAND_RETRY: ReadonlyArray<readonly [number, number]> = [[0,0],[0,0],[0,1],[0,2],[1,3],[1,4],[2,5],[3,7],[4,8],[6,10],[7,13],
  [9,15],[11,18],[13,20],[15,23],[18,27],[20,30],[23,33],[26,37],[29,41],[32,46],[36,50]];
export const ADJ_CAP: readonly number[] = [1,2,2,2,3,2,3,3,3,3,3,3,3,3,4,4,4,4,4,5,5,5];

export function studyLimitMs(n: number): number {
  return 3000 + 750 * n;
}
export function clearHoldMs(n: number): number {
  return n <= 6 ? 500 : 750;
}

// ---------------------------------------------------------------- types (§9.2)

export type Stage = 1 | 2 | 3 | 4;
export type Mode = 'classic' | 'daily';
export type BoardMark = 'F' | 'R' | '-';
export interface SpanConfig { stage: Stage; cols: number; rows: number; studyLimitMs: number }
export interface RunConfig { mode: Mode; startSpan: number; endSpan: number; recordSpan: number; coach: boolean }

export type Phase = 'study' | 'recall' | 'cleared' | 'failed' | 'over';
export interface Round {
  n: number; attempt: number; stage: Stage; cols: number; rows: number; studyLimitMs: number;
  /** cells[k] = grid index of value k+1 */
  cells: number[];
  /** next expected value (1..n); n+1 once cleared */
  next: number;
  hidden: boolean; autoHidden: boolean;
  /** roundMs of the hide */
  hiddenAtMs: number | null;
  /** roundMs when 1 was tapped in study; null if auto-hidden / not yet */
  studyMs: number | null;
  wrongCell: number | null;
  /** for the coached rollback */
  scoreAtStart: number; correctAtStart: number;
}
export interface RunState {
  seed: number; cfg: RunConfig; phase: Phase; round: Round;
  score: number; warmupCredit: number;
  strikes: number; combo: number; maxSpan: number; cleanSpan: number; hadStrike: boolean;
  roundsPlayed: number; roundsCleared: number; correctTaps: number; wrongTaps: number;
  autoHides: number; heartsRestored: number; quickClears8: number; ayumuClears: number;
  coachRetriesLeft: number; retrySameBoard: boolean;
  strikeSpans: number[]; studyRatioSum: number; studyRatioCount: number;
  /** daily: length endSpan-startSpan+1, init '-'; classic: [] */
  boards: BoardMark[];
  newRecord: boolean; completed: boolean;
  lastRoundProgress: { got: number; n: number } | null;
}
export interface ClearBreakdown { clear: number; speed: number; combo: number; total: number }
export type GameEvent =
  | { type: 'ignored' }
  | { type: 'nudge'; cell: number }
  | { type: 'hide'; auto: boolean }
  | { type: 'correct'; value: number; cell: number; note: number }
  | { type: 'clear'; n: number; combo: number; breakdown: ClearBreakdown; lightning: boolean; sting: number }
  | { type: 'record'; kind: 'matched' | 'new'; span: number }
  | { type: 'heartBack'; livesLeft: number }
  | { type: 'strike'; tappedCell: number; expectedCell: number; livesLeft: number; got: number; n: number }
  | { type: 'coachRetry'; tappedCell: number; expectedCell: number; got: number; n: number }
  | { type: 'gameOver'; completed: boolean };
export interface Step { state: RunState; events: GameEvent[] }

/** The JSON-safe `GameResult.meta` (§4.5). */
export interface NrMeta {
  v: 2; mode: Mode; startSpan: number; warmupCredit: number; recordSpanBefore: number; newRecord: boolean;
  maxSpan: number; cleanSpan: number; roundsPlayed: number; roundsCleared: number; strikes: number;
  heartsRestored: number; autoHides: number; quickClears8: number; ayumuClears: number; completed: boolean;
  coachRetries: number; strikeSpans: number[]; firstStrikeSpan: number | null; avgStudyRatio: number | null;
  lastRoundProgress: { got: number; n: number } | null; boards: string; boardsCleared: number; perfectDay: boolean;
}

// ---------------------------------------------------------------- board geometry

export function spanConfig(n: number): SpanConfig {
  if (!Number.isInteger(n) || n < START_SPAN || n > MAX_SPAN) throw new RangeError(`span out of range: ${n}`);
  const g: Omit<SpanConfig, 'studyLimitMs'> =
    n <= 8 ? { stage: 1, cols: 4, rows: 5 } : n <= 11 ? { stage: 2, cols: 5, rows: 6 } : n <= 14 ? { stage: 3, cols: 5, rows: 7 } : { stage: 4, cols: 5, rows: 8 };
  return { ...g, studyLimitMs: studyLimitMs(n) };
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/** Proper crossings between non-consecutive path segments 1→2→…→n (touching/collinear don't count). */
export function crossings(cells: readonly number[], cols: number): number {
  const P = cells.map((c) => [c % cols, Math.floor(c / cols)] as const);
  let x = 0;
  for (let i = 0; i + 1 < P.length; i++) {
    for (let j = i + 2; j + 1 < P.length; j++) {
      const [ax, ay] = P[i]!, [bx, by] = P[i + 1]!, [cx, cy] = P[j]!, [dx, dy] = P[j + 1]!;
      if (orient(ax, ay, bx, by, cx, cy) * orient(ax, ay, bx, by, dx, dy) < 0 && orient(cx, cy, dx, dy, ax, ay) * orient(cx, cy, dx, dy, bx, by) < 0) x++;
    }
  }
  return x;
}

/** Consecutive values in king-adjacent cells. */
export function adjacentPairs(cells: readonly number[], cols: number): number {
  let a = 0;
  for (let k = 0; k + 1 < cells.length; k++) {
    const dc = Math.abs((cells[k]! % cols) - (cells[k + 1]! % cols));
    const dr = Math.abs(Math.floor(cells[k]! / cols) - Math.floor(cells[k + 1]! / cols));
    if (dc <= 1 && dr <= 1) a++;
  }
  return a;
}

export function layoutDistance(cells: readonly number[], n: number, attempt: number): number {
  const { cols } = spanConfig(n);
  const [lo, hi] = (attempt === 0 ? BAND_FIRST : BAND_RETRY)[n - 4]!;
  const cap = ADJ_CAP[n - 4]!;
  const x = crossings(cells, cols), a = adjacentPairs(cells, cols);
  return Math.max(0, lo - x, x - hi) + Math.max(0, a - cap);
}

/** §5.3, FROZEN after launch: the layout for (seed, n, attempt). Never change the key string or the tables. */
export function layoutFor(seed: number, n: number, attempt: number): number[] {
  const { cols, rows } = spanConfig(n);
  const r = mulberry32(hashString(`number-recall|${seed}|${n}|${attempt}`));
  const [lo, hi] = (attempt === 0 ? BAND_FIRST : BAND_RETRY)[n - 4]!;
  const cap = ADJ_CAP[n - 4]!;
  let best: number[] = [], bestDist = Infinity;
  for (let t = 0; t < LAYOUT_MAX_TRIES; t++) {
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
    if (d === 0) return cells;
    if (d < bestDist) {
      best = cells;
      bestDist = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------- warm-up / quick start (§4.2)

export function quickStartSpan(recordSpan: number): number {
  return recordSpan >= QUICK_START_MIN_RECORD ? Math.min(QUICK_START_MAX, Math.max(START_SPAN, recordSpan - QUICK_START_BACKOFF)) : START_SPAN;
}

export function creditFor(n: number): number {
  return 24 * n + 5 * n * Math.min(n - 4, 4);
}

export function warmupCredit(startSpan: number): number {
  let s = 0;
  for (let n = START_SPAN; n < startSpan; n++) s += creditFor(n);
  return s;
}

export function runConfig(mode: Mode, recordSpan: number, coach: boolean): RunConfig {
  const rec = Math.max(0, Math.floor(recordSpan) || 0);
  return mode === 'daily'
    ? { mode, startSpan: DAILY_START_SPAN, endSpan: DAILY_END_SPAN, recordSpan: rec, coach: false }
    : { mode, startSpan: quickStartSpan(rec), endSpan: MAX_SPAN, recordSpan: rec, coach };
}

// ---------------------------------------------------------------- run state

function makeRound(seed: number, n: number, attempt: number, score: number, correct: number, cells?: number[]): Round {
  const sc = spanConfig(n);
  return {
    n, attempt, stage: sc.stage, cols: sc.cols, rows: sc.rows, studyLimitMs: sc.studyLimitMs,
    cells: cells ?? layoutFor(seed, n, attempt),
    next: 1, hidden: false, autoHidden: false, hiddenAtMs: null, studyMs: null, wrongCell: null,
    scoreAtStart: score, correctAtStart: correct,
  };
}

export function newRun(seed: number, cfg: RunConfig): RunState {
  const credit = warmupCredit(cfg.startSpan);
  const pre = cfg.startSpan > START_SPAN ? cfg.startSpan - 1 : 0;
  return {
    seed, cfg: { ...cfg }, phase: 'study', round: makeRound(seed, cfg.startSpan, 0, credit, 0),
    score: credit, warmupCredit: credit,
    strikes: 0, combo: cfg.startSpan - START_SPAN, maxSpan: pre, cleanSpan: pre, hadStrike: false,
    roundsPlayed: 1, roundsCleared: 0, correctTaps: 0, wrongTaps: 0,
    autoHides: 0, heartsRestored: 0, quickClears8: 0, ayumuClears: 0,
    coachRetriesLeft: cfg.coach ? COACH_FREE_RETRIES : 0, retrySameBoard: false,
    strikeSpans: [], studyRatioSum: 0, studyRatioCount: 0,
    boards: cfg.mode === 'daily' ? Array.from({ length: cfg.endSpan - cfg.startSpan + 1 }, () => '-' as BoardMark) : [],
    newRecord: false, completed: false, lastRoundProgress: null,
  };
}

/** The value on `cell`, or null if the slot is empty or (once hidden) the value was already tapped. */
export function cellValue(round: Round, cell: number): number | null {
  const k = round.cells.indexOf(cell);
  if (k < 0) return null;
  const v = k + 1;
  if (round.hidden && v < round.next) return null;
  return v;
}

export function cellOf(round: Round, value: number): number {
  return round.cells[value - 1] ?? -1;
}

export function livesLeft(s: RunState): number {
  return MAX_LIVES - s.strikes;
}

const IGNORED: GameEvent[] = [{ type: 'ignored' }];
const ms = (roundMs: number) => Math.max(0, Math.round(roundMs));

export function studyTimeout(s: RunState, roundMs: number): Step {
  if (s.phase !== 'study') return { state: s, events: IGNORED };
  const t = ms(roundMs);
  return {
    state: {
      ...s,
      phase: 'recall',
      round: { ...s.round, hidden: true, autoHidden: true, hiddenAtMs: t },
      autoHides: s.autoHides + 1,
      studyRatioSum: s.studyRatioSum + 1,
      studyRatioCount: s.studyRatioCount + 1,
    },
    events: [{ type: 'hide', auto: true }],
  };
}

/** A correct recall tap on `value` (=== round.next), including the clear that may follow. */
function recallCorrect(s: RunState, cell: number, value: number): Step {
  const r = s.round;
  const next = r.next + 1;
  const events: GameEvent[] = [{ type: 'correct', value, cell, note: noteIndex(value, r.n) }];
  let st: RunState = { ...s, score: s.score + 10, correctTaps: s.correctTaps + 1, round: { ...r, next } };
  if (next <= r.n) return { state: st, events };

  // Round cleared.
  const n = r.n;
  const combo = st.combo + 1;
  const breakdown = clearPoints(n, combo, r.studyMs, r.studyLimitMs);
  const boards = st.boards.slice();
  if (st.cfg.mode === 'daily') boards[n - st.cfg.startSpan] = r.attempt === 0 ? 'F' : 'R';
  st = {
    ...st,
    combo,
    score: st.score + breakdown.total,
    maxSpan: n,
    cleanSpan: st.hadStrike ? st.cleanSpan : n,
    roundsCleared: st.roundsCleared + 1,
    quickClears8: st.quickClears8 + (r.studyMs != null && n >= 8 && r.studyMs <= QUICK_STUDY_MS ? 1 : 0),
    ayumuClears: st.ayumuClears + (r.studyMs != null && n >= 9 && r.studyMs <= AYUMU_STUDY_MS ? 1 : 0),
    boards,
    lastRoundProgress: { got: n, n },
  };
  events.push({
    type: 'clear', n, combo, breakdown,
    lightning: r.studyMs != null && r.studyMs * 4 <= r.studyLimitMs,
    sting: clearSting(n, combo),
  });
  const rec = st.cfg.recordSpan;
  if (rec > 0 && n === rec) events.push({ type: 'record', kind: 'matched', span: n });
  else if (rec > 0 && n === rec + 1) {
    events.push({ type: 'record', kind: 'new', span: n });
    st = { ...st, newRecord: true };
  }
  if (st.strikes > 0 && combo % HEART_BACK_EVERY === 0) {
    st = { ...st, strikes: st.strikes - 1, heartsRestored: st.heartsRestored + 1 };
    events.push({ type: 'heartBack', livesLeft: livesLeft(st) });
  }
  if (n === st.cfg.endSpan) {
    st = { ...st, completed: true, phase: 'over' };
    events.push({ type: 'gameOver', completed: true });
  } else st = { ...st, phase: 'cleared' };
  return { state: st, events };
}

export function tapCell(s: RunState, cell: number, roundMs: number): Step {
  const r = s.round;
  if ((s.phase !== 'study' && s.phase !== 'recall') || !Number.isInteger(cell) || cell < 0 || cell >= r.cols * r.rows) {
    return { state: s, events: IGNORED };
  }
  const t = ms(roundMs);

  if (s.phase === 'study') {
    if (t >= r.studyLimitMs) {
      // Frame race: the study ran out on the same frame as the tap. Hide first; only a tap on 1 survives.
      const hid = studyTimeout(s, t);
      if (cellValue(r, cell) !== 1) return hid;
      const c = recallCorrect(hid.state, cell, 1);
      return { state: c.state, events: [...hid.events, ...c.events] };
    }
    const v = cellValue(r, cell);
    if (v == null) return { state: s, events: IGNORED };
    if (v !== 1) return { state: s, events: [{ type: 'nudge', cell }] };
    return {
      state: {
        ...s,
        phase: 'recall',
        score: s.score + 10,
        correctTaps: s.correctTaps + 1,
        studyRatioSum: s.studyRatioSum + Math.min(1, t / r.studyLimitMs),
        studyRatioCount: s.studyRatioCount + 1,
        round: { ...r, hidden: true, hiddenAtMs: t, studyMs: t, next: 2 },
      },
      events: [{ type: 'hide', auto: false }, { type: 'correct', value: 1, cell, note: 0 }],
    };
  }

  // Recall.
  const v = cellValue(r, cell);
  if (v == null) return { state: s, events: IGNORED };
  if (v === r.next) return recallCorrect(s, cell, v);
  if (r.autoHidden && r.hiddenAtMs != null && t - r.hiddenAtMs < AUTOHIDE_GRACE_MS) return { state: s, events: IGNORED };

  const expectedCell = cellOf(r, r.next);
  const got = r.next - 1;
  const progress = { got, n: r.n };
  if (s.cfg.coach && s.roundsCleared < COACH_ROUNDS && s.coachRetriesLeft > 0) {
    return {
      state: {
        ...s,
        phase: 'failed',
        score: r.scoreAtStart,
        correctTaps: r.correctAtStart,
        coachRetriesLeft: s.coachRetriesLeft - 1,
        retrySameBoard: true,
        round: { ...r, wrongCell: cell },
        lastRoundProgress: progress,
      },
      events: [{ type: 'coachRetry', tappedCell: cell, expectedCell, got, n: r.n }],
    };
  }
  const strikes = s.strikes + 1;
  const over = strikes >= MAX_LIVES;
  const events: GameEvent[] = [{ type: 'strike', tappedCell: cell, expectedCell, livesLeft: MAX_LIVES - strikes, got, n: r.n }];
  if (over) events.push({ type: 'gameOver', completed: false });
  return {
    state: {
      ...s,
      phase: over ? 'over' : 'failed',
      strikes,
      wrongTaps: s.wrongTaps + 1,
      combo: 0,
      hadStrike: true,
      round: { ...r, wrongCell: cell },
      strikeSpans: [...s.strikeSpans, r.n],
      lastRoundProgress: progress,
    },
    events,
  };
}

export function nextRound(s: RunState): RunState {
  const r = s.round;
  let round: Round;
  let retrySameBoard = s.retrySameBoard;
  if (s.phase === 'cleared') round = makeRound(s.seed, r.n + 1, 0, s.score, s.correctTaps);
  else if (s.phase === 'failed') {
    if (s.retrySameBoard) {
      round = makeRound(s.seed, r.n, r.attempt, s.score, s.correctTaps, r.cells.slice());
      retrySameBoard = false;
    } else round = makeRound(s.seed, r.n, r.attempt + 1, s.score, s.correctTaps);
  } else throw new Error(`nextRound from phase ${s.phase}`);
  return { ...s, phase: 'study', round, retrySameBoard, roundsPlayed: s.roundsPlayed + 1 };
}

// ---------------------------------------------------------------- scoring (§4)

export function clearPoints(n: number, combo: number, studyMs: number | null, limitMs: number): ClearBreakdown {
  const clear = 10 * n;
  const speed = studyMs == null ? 0 : Math.floor((SPEED_PER_N * n * Math.max(0, limitMs - Math.max(0, studyMs))) / limitMs);
  const c = 5 * n * Math.min(Math.max(0, combo - 1), 4);
  return { clear, speed, combo: c, total: clear + speed + c };
}

/** Speed bonus left at `roundMs` in study (the "+38" on the study bar). */
export function speedLeft(n: number, roundMs: number): number {
  return clearPoints(n, 1, ms(roundMs), studyLimitMs(n)).speed;
}

export function noteIndex(value: number, n: number): number {
  return n <= 13 ? value - 1 : Math.round(((value - 1) * 12) / (n - 1));
}

export function clearSting(n: number, combo: number): number {
  return Math.min(10, Math.max(1, noteIndex(n, n) - 3) + Math.min(combo - 1, 2));
}

export function maxScoreThrough(level: number): number {
  let s = 0;
  for (let n = START_SPAN; n <= level; n++) s += 28 * n + 5 * n * Math.min(n - 4, 4);
  return s;
}

export function maxPlausibleScore(level: number): number {
  return maxScoreThrough(level) + (MAX_LIVES + Math.floor(Math.max(0, level - 3) / HEART_BACK_EVERY)) * 10 * Math.max(level, 3);
}

export function toResult(s: RunState, durationMs: number): GameResult {
  const boards = s.boards.join('');
  const taps = s.correctTaps + s.wrongTaps;
  const meta: NrMeta = {
    v: 2,
    mode: s.cfg.mode,
    startSpan: s.cfg.startSpan,
    warmupCredit: s.warmupCredit,
    recordSpanBefore: s.cfg.recordSpan,
    newRecord: s.newRecord,
    maxSpan: s.maxSpan,
    cleanSpan: s.cleanSpan,
    roundsPlayed: s.roundsPlayed,
    roundsCleared: s.roundsCleared,
    strikes: s.wrongTaps,
    heartsRestored: s.heartsRestored,
    autoHides: s.autoHides,
    quickClears8: s.quickClears8,
    ayumuClears: s.ayumuClears,
    completed: s.completed,
    coachRetries: (s.cfg.coach ? COACH_FREE_RETRIES : 0) - s.coachRetriesLeft,
    strikeSpans: s.strikeSpans.slice(),
    firstStrikeSpan: s.strikeSpans[0] ?? null,
    avgStudyRatio: s.studyRatioCount ? Math.round((s.studyRatioSum / s.studyRatioCount) * 100) / 100 : null,
    lastRoundProgress: s.lastRoundProgress ? { ...s.lastRoundProgress } : null,
    boards,
    boardsCleared: s.boards.filter((b) => b !== '-').length,
    perfectDay: s.cfg.mode === 'daily' && s.boards.length > 0 && s.boards.every((b) => b === 'F'),
  };
  return {
    score: s.score,
    level: s.maxSpan,
    durationMs: Math.max(0, Math.round(durationMs)),
    accuracy: taps === 0 ? 1 : s.correctTaps / taps,
    meta: meta as unknown as Record<string, unknown>,
  };
}

export function xpForResult(r: GameResult): number {
  return Math.min(150, 10 + 3 * (r.level ?? 0) + Math.floor(r.score / 100));
}

// ---------------------------------------------------------------- daily share / summary (§5.2, §9.4)

export function dailyNumber(dateKey: string): number {
  return Math.max(1, daysBetween(DAILY_EPOCH, dateKey) + 1);
}

/** A translatable message: a string key plus its variables. */
export interface Msg { key: string; vars: Record<string, string | number> }

function metaOf(r: GameResult): Partial<NrMeta> {
  return (r.meta ?? {}) as Partial<NrMeta>;
}

/** §9.4 resultSummary, as a string key + vars (English in strings.ts `summary.*`). */
export function resultSummaryMsg(r: GameResult, mode: Mode): Msg | null {
  const m = metaOf(r);
  const span = m.maxSpan ?? r.level ?? 0;
  const rec = m.recordSpanBefore ?? 0;
  if (mode === 'daily') {
    return { key: m.perfectDay ? 'summary.dailyPerfect' : 'summary.daily', vars: { k: m.boardsCleared ?? 0, total: DAILY_BOARDS, n: span } };
  }
  if (m.newRecord) return { key: 'summary.newRecord', vars: { n: span } };
  if (rec > 0 && span === rec) return { key: 'summary.matched', vars: { n: span } };
  if (rec > 0) return { key: 'summary.withRecord', vars: { n: span, record: rec } };
  return { key: 'summary.span', vars: { n: span } };
}

/** One emoji per span: 🟧 cleared first try, 🟨 cleared after a miss, ⬛ not cleared. */
const MARK = { F: '🟧', R: '🟨', '-': '⬛' } as const;

export function shareGrid(boards: string): string {
  return [...boards].map((b) => MARK[b as BoardMark] ?? MARK['-']).join('');
}

/**
 * Classic run strip (spoiler-free): one square per span played, from the start span up to the one that ended the
 * run (⬛), or up to the last span on completion. A quick start shows ⏩ for the skipped warm-up.
 */
export function classicStrip(m: Partial<NrMeta>): string {
  const start = m.startSpan ?? START_SPAN;
  const max = m.maxSpan ?? 0;
  const missed = new Set(m.strikeSpans ?? []);
  const end = m.completed ? max : Math.min(MAX_SPAN, Math.max(max + 1, start));
  let out = start > START_SPAN ? '⏩' : '';
  for (let n = start; n <= end; n++) out += n <= max ? (missed.has(n) ? MARK.R : MARK.F) : MARK['-'];
  return out;
}

export interface ShareInput { result: GameResult; mode: Mode; scoreText: string; dailyDate: string; dailyNumber?: number | null; practice?: boolean }

/** Wordle-style share text, three lines: title, emoji strip, score. Strings are translatable messages; the strip is raw. */
export function shareTextParts(ctx: ShareInput): [Msg, string, Msg] {
  const m = metaOf(ctx.result);
  const span = m.maxSpan ?? ctx.result.level ?? 0;
  if (ctx.mode !== 'daily') {
    return [{ key: 'share.classicTitle', vars: { n: span } }, classicStrip(m), { key: 'share.points', vars: { score: ctx.scoreText } }];
  }
  const num = String(ctx.dailyNumber ?? dailyNumber(ctx.dailyDate));
  return [
    { key: ctx.practice ? 'share.dailyPracticeTitle' : 'share.dailyTitle', vars: { num, k: m.boardsCleared ?? 0, total: DAILY_BOARDS } },
    shareGrid(m.boards ?? ''),
    { key: 'share.dailyScore', vars: { score: ctx.scoreText, n: span } },
  ];
}

/**
 * `GameDefinition.analyticsMeta` (GDD §13 D5). The shell keeps only strings, finite numbers and booleans, so arrays
 * are joined and nulls dropped instead of being silently lost.
 */
export function analyticsMetaOf(r: GameResult): Record<string, string | number | boolean> {
  const m = metaOf(r);
  const out: Record<string, string | number | boolean> = {};
  const put = (k: string, v: unknown) => {
    if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
  };
  put('startSpan', m.startSpan);
  put('warmupCredit', m.warmupCredit);
  put('strikeSpans', (m.strikeSpans ?? []).join(','));
  put('firstStrikeSpan', m.firstStrikeSpan);
  put('avgStudyRatio', m.avgStudyRatio);
  put('autoHides', m.autoHides);
  put('heartsRestored', m.heartsRestored);
  if (m.mode === 'daily') put('boards', m.boards);
  put('coachRetries', m.coachRetries);
  return out;
}
