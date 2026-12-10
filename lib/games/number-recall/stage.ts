/**
 * A Levels run: 3–5 boards in a row under Classic's rules (3 hearts, a miss replays the board on a new layout,
 * a heart back after every 2 clears in a row), with the level's twists. Pure reducer, no timers: the component owns
 * the clock and passes `roundMs` (ms since the board became tappable). Classic and the Daily never come here.
 * Spec: .ops/depth/number-recall.md §2.0 (tap table) and §1.2 (stars → medals).
 */
import type { GameResult } from '@/lib/games/core';
import { AUTOHIDE_GRACE_MS, clearPoints, HEART_BACK_EVERY, MAX_LIVES, noteIndex, type ClearBreakdown } from './logic';
import { FLASH_SPEED_PER_N, makeBoard, type BoardPlan, type NrBoard } from './twists';

export interface StageCtx {
  world: number;
  /** Level number inside its world (1..20). */
  level: number;
  /** RunInfo.levelTry: earlier starts of this level (a retry gets new boards). */
  levelTry: number;
  assist: boolean;
  /** NrLevelParams.studyScale. */
  studyScale: number;
}

export type StagePhase = 'study' | 'recall' | 'cleared' | 'failed' | 'over' | 'won';

export interface StageState {
  ctx: StageCtx;
  plans: BoardPlan[];
  boardIndex: number;
  /** Misses on the current board so far (each replays it on a new layout). */
  boardRetry: number;
  board: NrBoard;
  phase: StagePhase;
  hidden: boolean;
  autoHidden: boolean;
  hiddenAtMs: number | null;
  /** Hold: recall opens at this roundMs (null = open at once). */
  recallOpenMs: number | null;
  /** Next tap index (1..n); n+1 once cleared. */
  next: number;
  /** roundMs of the hide tap on this board (null: auto-hidden / not yet). */
  studyMs: number | null;
  wrongCell: number | null;
  expectedCell: number | null;
  strikes: number;
  combo: number;
  maxCombo: number;
  misses: number;
  /** Study time over timed boards (the hide tap, or the full limit when it auto-hid). Gold compares it to par. */
  studyMsTotal: number;
  score: number;
  correctTaps: number;
  wrongTaps: number;
  maxSpan: number;
  boardsCleared: number;
  boardsFirstTry: number;
  heartsRestored: number;
}

export type StageEvent =
  | { type: 'ignored' }
  | { type: 'nudge'; cell: number; reason: 'start' | 'decoy' }
  | { type: 'hide'; auto: boolean }
  | { type: 'correct'; index: number; cell: number; note: number }
  | { type: 'clear'; n: number; combo: number; breakdown: ClearBreakdown; last: boolean; firstTry: boolean }
  | { type: 'heartBack'; livesLeft: number }
  | { type: 'strike'; tappedCell: number; expectedCell: number; livesLeft: number; got: number; n: number; cause: 'order' | 'decoy' }
  | { type: 'end'; won: boolean };

export interface StageStep {
  state: StageState;
  events: StageEvent[];
}

const IGNORED: StageEvent[] = [{ type: 'ignored' }];
const ms = (t: number) => Math.max(0, Math.round(t));

/** The layout key of board k on this try (depth doc §1.4): the same for everyone, new on every retry. */
export function boardKey(ctx: StageCtx, k: number, n: number, boardRetry: number): string {
  return `nr-j1|${ctx.world}|${ctx.level}|${k}|${n}|${10 * ctx.levelTry + boardRetry}`;
}

function buildBoard(ctx: StageCtx, plans: BoardPlan[], k: number, boardRetry: number): NrBoard {
  const plan = plans[k]!;
  return makeBoard(plan, boardKey(ctx, k, plan.n, boardRetry), boardRetry === 0 ? 'first' : 'retry', ctx.studyScale, ctx.assist);
}

export function newStage(ctx: StageCtx, plans: readonly BoardPlan[]): StageState {
  const p = plans.map((b) => ({ ...b, mods: [...b.mods] }));
  return {
    ctx: { ...ctx }, plans: p, boardIndex: 0, boardRetry: 0, board: buildBoard(ctx, p, 0, 0),
    phase: 'study', hidden: false, autoHidden: false, hiddenAtMs: null, recallOpenMs: null, next: 1, studyMs: null,
    wrongCell: null, expectedCell: null,
    strikes: 0, combo: 0, maxCombo: 0, misses: 0, studyMsTotal: 0, score: 0, correctTaps: 0, wrongTaps: 0,
    maxSpan: 0, boardsCleared: 0, boardsFirstTry: 0, heartsRestored: 0,
  };
}

export function livesLeftOf(s: StageState): number {
  return MAX_LIVES - s.strikes;
}

/** What is on `cell`: a tap index (1..n), 'decoy', or null (empty, or a target already tapped). */
export function valueAt(s: StageState, cell: number): number | 'decoy' | null {
  const b = s.board;
  const k = b.cells.indexOf(cell);
  if (k >= 0) return s.hidden && k + 1 < s.next ? null : k + 1;
  return b.decoyCells.includes(cell) ? 'decoy' : null;
}

/** Recall is open at `t` (a hold keeps it shut for holdMs after the hide). */
export function isOpen(s: StageState, t: number): boolean {
  return s.phase === 'recall' && (s.recallOpenMs == null || t >= s.recallOpenMs);
}

function hide(s: StageState, t: number, auto: boolean): StageState {
  const b = s.board;
  return {
    ...s,
    phase: 'recall',
    hidden: true,
    autoHidden: auto,
    hiddenAtMs: t,
    recallOpenMs: b.holdMs > 0 ? t + b.holdMs : null,
    studyMs: auto ? null : t,
    studyMsTotal: s.studyMsTotal + (b.timed ? (auto ? b.studyLimitMs : Math.min(t, b.studyLimitMs)) : 0),
  };
}

export function stageTimeout(s: StageState, roundMs: number): StageStep {
  if (s.phase !== 'study') return { state: s, events: IGNORED };
  return { state: hide(s, ms(roundMs), true), events: [{ type: 'hide', auto: true }] };
}

function correct(s: StageState, cell: number, index: number): StageStep {
  const b = s.board;
  const next = index + 1;
  const events: StageEvent[] = [{ type: 'correct', index, cell, note: noteIndex(index, b.n) }];
  let st: StageState = { ...s, next, score: s.score + 10, correctTaps: s.correctTaps + 1 };
  if (next <= b.n) return { state: st, events };

  const combo = st.combo + 1;
  const base = clearPoints(b.n, combo, b.timed ? st.studyMs : null, b.studyLimitMs);
  const breakdown = b.timed ? base : { ...base, speed: FLASH_SPEED_PER_N * b.n, total: base.total + FLASH_SPEED_PER_N * b.n };
  const last = st.boardIndex === st.plans.length - 1;
  const firstTry = st.boardRetry === 0;
  st = {
    ...st,
    combo,
    maxCombo: Math.max(st.maxCombo, combo),
    score: st.score + breakdown.total,
    maxSpan: Math.max(st.maxSpan, b.n),
    boardsCleared: st.boardsCleared + 1,
    boardsFirstTry: st.boardsFirstTry + (firstTry ? 1 : 0),
    phase: last ? 'won' : 'cleared',
  };
  events.push({ type: 'clear', n: b.n, combo, breakdown, last, firstTry });
  if (st.strikes > 0 && combo % HEART_BACK_EVERY === 0) {
    st = { ...st, strikes: st.strikes - 1, heartsRestored: st.heartsRestored + 1 };
    events.push({ type: 'heartBack', livesLeft: livesLeftOf(st) });
  }
  if (last) events.push({ type: 'end', won: true });
  return { state: st, events };
}

function strike(s: StageState, cell: number, cause: 'order' | 'decoy'): StageStep {
  const strikes = s.strikes + 1;
  const over = strikes >= MAX_LIVES;
  const expectedCell = s.board.cells[s.next - 1] ?? -1;
  const events: StageEvent[] = [
    { type: 'strike', tappedCell: cell, expectedCell, livesLeft: MAX_LIVES - strikes, got: s.next - 1, n: s.board.n, cause },
  ];
  if (over) events.push({ type: 'end', won: false });
  return {
    state: {
      ...s, phase: over ? 'over' : 'failed', strikes, misses: s.misses + 1, wrongTaps: s.wrongTaps + 1, combo: 0,
      wrongCell: cell, expectedCell,
    },
    events,
  };
}

export function stageTap(s: StageState, cell: number, roundMs: number): StageStep {
  const b = s.board;
  if ((s.phase !== 'study' && s.phase !== 'recall') || !Number.isInteger(cell) || cell < 0 || cell >= b.cols * b.rows) {
    return { state: s, events: IGNORED };
  }
  const t = ms(roundMs);

  if (s.phase === 'study') {
    if (t >= b.studyLimitMs) {
      // the limit ran out on the same frame as the tap: hide first; only a tap on the first tile survives
      const hid = stageTimeout(s, t);
      if (valueAt(s, cell) !== 1 || b.holdMs > 0) return hid;
      const c = correct(hid.state, cell, 1);
      return { state: c.state, events: [...hid.events, ...c.events] };
    }
    const v = valueAt(s, cell);
    if (v == null) return { state: s, events: IGNORED };
    if (v === 'decoy') return { state: s, events: [{ type: 'nudge', cell, reason: 'decoy' }] };
    if (v !== 1) return { state: s, events: [{ type: 'nudge', cell, reason: 'start' }] };
    const hid = hide(s, t, false);
    const c = correct(hid, cell, 1);
    return { state: c.state, events: [{ type: 'hide', auto: false }, ...c.events] };
  }

  // Recall.
  if (!isOpen(s, t)) return { state: s, events: IGNORED };
  const v = valueAt(s, cell);
  if (v == null) return { state: s, events: IGNORED };
  if (v === s.next) return correct(s, cell, v);
  const openedAt = Math.max(s.hiddenAtMs ?? 0, s.recallOpenMs ?? 0);
  if ((s.autoHidden || s.recallOpenMs != null) && t - openedAt < AUTOHIDE_GRACE_MS) return { state: s, events: IGNORED };
  return strike(s, cell, v === 'decoy' ? 'decoy' : 'order');
}

/** After a clear or a miss: the next board, or the same board on a new layout. */
export function stageNext(s: StageState): StageState {
  let boardIndex = s.boardIndex, boardRetry = s.boardRetry;
  if (s.phase === 'cleared') {
    boardIndex++;
    boardRetry = 0;
  } else if (s.phase === 'failed') boardRetry++;
  else throw new Error(`stageNext from phase ${s.phase}`);
  return {
    ...s, boardIndex, boardRetry, board: buildBoard(s.ctx, s.plans, boardIndex, boardRetry),
    phase: 'study', hidden: false, autoHidden: false, hiddenAtMs: null, recallOpenMs: null, next: 1, studyMs: null,
    wrongCell: null, expectedCell: null,
  };
}

/** Level-run meta (`GameResult.meta`). Numbers only, so core's default RunStats picks every one up for medalFor. */
export interface NrStageMeta {
  v: 3;
  kind: 'level';
  world: number;
  /** Level number inside the world (`level` is taken: core reads `GameResult.level` = max span). */
  stage: number;
  levelTry: number;
  assist: number;
  misses: number;
  studyMs: number;
  boardsCleared: number;
  boardsTotal: number;
  boardsFirstTry: number;
  maxCombo: number;
  heartsRestored: number;
  maxSpan: number;
}

export function stageToResult(s: StageState, durationMs: number): GameResult {
  const taps = s.correctTaps + s.wrongTaps;
  const meta: NrStageMeta = {
    v: 3, kind: 'level', world: s.ctx.world, stage: s.ctx.level, levelTry: s.ctx.levelTry, assist: s.ctx.assist ? 1 : 0,
    misses: s.misses, studyMs: s.studyMsTotal, boardsCleared: s.boardsCleared, boardsTotal: s.plans.length,
    boardsFirstTry: s.boardsFirstTry, maxCombo: s.maxCombo, heartsRestored: s.heartsRestored, maxSpan: s.maxSpan,
  };
  return {
    score: s.score,
    level: s.maxSpan,
    durationMs: Math.max(0, Math.round(durationMs)),
    accuracy: taps === 0 ? 1 : s.correctTaps / taps,
    meta: meta as unknown as Record<string, unknown>,
  };
}
