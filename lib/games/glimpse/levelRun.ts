/**
 * A level run (pure): a short fixed list of rounds (`slots`) played with 3 hearts and no heals.
 * Taps use logic.ts's `tap` unchanged (a plan's targets become `pattern`). A failed round costs a heart and retries
 * the same slot eased (L − 1, +200 ms, new pattern); clearing the last slot wins. Patterns come from the run's seed,
 * which core changes per try (`hash(game|level|id|try)`), so a retry of the level gets a new layout.
 */
import type { GameResult } from '@/lib/games/core';
import {
  initState, MAX_LIVES, readyMsFor, TIMING, toResult,
  type GlimpseState, type LevelSpec, type RoundSlot,
} from './logic';
import { planRound, type RoundPlan } from './twists';

export interface LevelRunParams {
  slots: readonly RoundSlot[];
  /** Misses in one round that cost a heart (3; 2 on hard levels and bosses). */
  misses: number;
}

/** The Easier version (after 3 fails): every round 2 levels easier, one more miss allowed. Core caps it at bronze. */
export function easierSlots(slots: readonly RoundSlot[]): RoundSlot[] {
  return slots.map((s) => ({ ...s, L: Math.max(1, s.L - 2), v: 0 }));
}

export function planSlot(seed: number, index: number, slot: RoundSlot, attempt: number, views: number): RoundPlan {
  return planRound({ space: seed >>> 0, slot: index + 1, attempt, views, twist: slot.twist, L: slot.L, v: slot.v });
}

const specOf = (plan: RoundPlan, attempt: number, limit: number): LevelSpec => ({
  level: plan.L, attempt, size: plan.size, tiles: plan.targets.length, showMs: plan.showMs, missesToFail: limit,
});

function withPlan(s: GlimpseState, plan: RoundPlan, attempt: number): GlimpseState {
  return { ...s, plan, level: plan.L, attempt, spec: specOf(plan, attempt, s.run!.limit), pattern: plan.targets };
}

export function initLevelRun(seed: number, params: LevelRunParams, assist = false): GlimpseState {
  const slots = assist ? easierSlots(params.slots) : [...params.slots];
  const limit = Math.max(1, params.misses + (assist ? 1 : 0));
  const s: GlimpseState = { ...initState(seed, null), run: { slots, slot: 0, limit, assist, won: false } };
  return withPlan(s, planSlot(seed, 0, slots[0]!, 0, 0), 0);
}

/** After a cleared / failed round: the next slot, the same slot eased, or the end (won). */
export function nextLevelRound(s: GlimpseState): GlimpseState {
  const run = s.run;
  if (!run || (s.phase !== 'cleared' && s.phase !== 'failed')) return s;
  const cleared = s.phase === 'cleared';
  const slot = cleared ? run.slot + 1 : run.slot;
  if (slot >= run.slots.length) return { ...s, phase: 'over', run: { ...run, won: true } };
  const attempt = cleared ? 0 : s.attempt + 1;
  const plan = planSlot(s.seed, slot, run.slots[slot]!, attempt, 0);
  const next: GlimpseState = {
    ...s, run: { ...run, slot }, views: 0, roundNo: s.roundNo + 1, found: [], wrong: [], phase: 'ready', event: null,
    celebrate: null, pendingCelebrate: null, lastClear: null, readyMs: readyMsFor(plan.L, null, null) + (plan.twist ? TIMING.eventMs : 0), // time to read the twist pill
  };
  return withPlan(next, plan, attempt);
}

/** Paused during the flash or the transform: back to ready with a NEW plan (a pause never gives a second look). */
export function rewindLevel(s: GlimpseState): GlimpseState {
  const run = s.run;
  if (!run || (s.phase !== 'show' && s.phase !== 'transform')) return s;
  const views = s.views + 1;
  const plan = planSlot(s.seed, run.slot, run.slots[run.slot]!, s.attempt, views);
  return withPlan({ ...s, phase: 'ready', views, rewinds: s.rewinds + 1, readyMs: TIMING.rewindReadyMs }, plan, s.attempt);
}

export const heartsLost = (s: GlimpseState) => MAX_LIVES - s.lives;

/** Classic result + what the medal needs: won (1/0), heartsLost, rounds (slots), misses (= wrongTaps). */
export function toLevelResult(s: GlimpseState, durationMs: number): GameResult {
  const r = toResult(s, durationMs);
  const won = s.run?.won ? 1 : 0;
  return {
    ...r,
    level: s.run ? (won ? s.run.slots.length : s.run.slot) : r.level,
    meta: { ...r.meta, won, heartsLost: heartsLost(s), slots: s.run?.slots.length ?? 0, misses: s.totalWrong, assist: s.run?.assist ? 1 : 0 },
  };
}
