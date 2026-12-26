/**
 * Echo's Levels path (docs/GAME_CONTRACT.md §11; worlds and twists from .ops/depth/echo.md, Slice 1): 5 worlds, 90 levels.
 *
 *   World 1 "Overture"     10 levels, no twist (6 pads from level 6)
 *   World 2 "Retrograde"   20 levels, Backwards: tap the tune last note first
 *   World 3 "Ghost Notes"  20 levels, hollow decoy flashes you must not play (1 → 2 per round); the boss adds Backwards
 *   World 4 "Duet"         20 levels, after every second round you write the next note yourself; Ghost notes join late
 *   World 5 "Mirror"       20 levels, tap the pad beside the one that lit (left ↔ right); Ghost notes join late
 *
 * Gradual by construction: every normal level is the previous normal level plus one small step. The tempo always
 * gets one notch faster (−8 ms lit, −3 ms dark), and about every second level ONE more thing changes (one more note,
 * one more round, 6 pads, one more ghost, or an earlier twist joining). Every 5th level is hard (+1 note over the
 * level before it), the last level of each world is its boss (the longest run, plus an earlier twist from world 3).
 * Each world starts slow and easy again, with its new twist taught on its first level.
 *
 * Medals come from misses only (never time): bronze = clear the target, silver = at most 1 slip, gold = no slips.
 * A retry gets a new melody (core seeds each try with hash(game|level|try)).
 */
import { rampedParam, type LevelDef, type LevelKind, type LevelsDef, type MedalTier, type RunStats } from '@/lib/games/core';
import type { LevelRunSpec, TwistId } from './logic';

export interface EchoLevelParams extends LevelRunSpec {
  /** Rounds in the level (target − start + 1). */
  rounds: number;
  /** Difficulty in hundredths of a note (see `difficultyOf`), for tuning and the monotonic-curve test. */
  difficulty: number;
}

type Up = 't' | 'r' | 'p' | 'g' | TwistId;

interface WorldSpec {
  id: string;
  twist: TwistId | null;
  levels: number;
  base: { target: number; rounds: number; pads: 4 | 6; ghosts: number };
  /** Normal level k (0-based, hard and boss levels skipped) applies these steps on top of level k − 1. */
  ups: Record<number, Up>;
  /** The boss: what changes on top of the world's last normal level. */
  boss: { target: number; rounds: number; ghosts?: number; add?: TwistId };
}

export const WORLDS: readonly WorldSpec[] = [
  {
    id: 'overture',
    twist: null,
    levels: 10,
    base: { target: 4, rounds: 3, pads: 4, ghosts: 0 },
    ups: { 1: 't', 3: 't', 4: 'p', 5: 'r', 6: 't' },
    boss: { target: 1, rounds: 2 },
  },
  {
    id: 'retrograde',
    twist: 'reverse',
    levels: 20,
    base: { target: 3, rounds: 2, pads: 4, ghosts: 0 },
    ups: { 1: 't', 2: 'r', 4: 't', 6: 'p', 8: 'r', 10: 't', 12: 'r' },
    boss: { target: 1, rounds: 1 },
  },
  {
    id: 'ghost-notes',
    twist: 'ghost',
    levels: 20,
    base: { target: 4, rounds: 3, pads: 4, ghosts: 1 },
    ups: { 1: 't', 3: 'g', 5: 'p', 7: 'r', 9: 't', 11: 'r', 13: 't' },
    boss: { target: 0, rounds: 1, add: 'reverse' },
  },
  {
    id: 'duet',
    twist: 'duet',
    levels: 20,
    base: { target: 5, rounds: 3, pads: 4, ghosts: 0 },
    ups: { 1: 't', 3: 'r', 5: 'p', 7: 't', 9: 'r', 11: 't', 13: 'ghost' },
    boss: { target: 1, rounds: 1, ghosts: 1 },
  },
  {
    id: 'mirror',
    twist: 'mirror',
    levels: 20,
    base: { target: 4, rounds: 3, pads: 4, ghosts: 0 },
    ups: { 1: 't', 3: 'r', 5: 'p', 7: 't', 9: 'r', 11: 't', 13: 'ghost' },
    boss: { target: 0, rounds: 1, ghosts: 1 },
  },
];

export const LEVEL_COUNT = WORLDS.reduce((n, w) => n + w.levels, 0);
export const MAX_ROUNDS_PER_LEVEL = 6;

/** Tempo of normal step k in world w: one notch faster per level, each world a little quicker than the last. */
export function levelTempo(world: number, k: number): { onMs: number; gapMs: number } {
  return {
    onMs: rampedParam(520 - 10 * (world - 1), -8, 300, k + 1),
    gapMs: rampedParam(200 - 4 * (world - 1), -3, 110, k + 1),
  };
}

/** Difficulty load in hundredths of a note (the depth doc's LOAD100 model, plus tempo and length). */
export const LOAD100: Record<TwistId, number> = { reverse: 100, mirror: 100, ghost: 35, duet: -50 };
export function difficultyOf(p: Omit<EchoLevelParams, 'difficulty'>): number {
  let d = 100 * p.target + (p.pads === 6 ? 50 : 0) + 10 * p.rounds + (720 - p.onMs - p.gapMs);
  for (const t of p.twists) d += t === 'ghost' ? LOAD100.ghost * p.ghosts : LOAD100[t];
  return d;
}

function params(world: number, k: number, s: { target: number; rounds: number; pads: 4 | 6; ghosts: number; twists: TwistId[] }): EchoLevelParams {
  const { onMs, gapMs } = levelTempo(world, k);
  const rounds = Math.min(MAX_ROUNDS_PER_LEVEL, s.rounds, s.target - 1);
  const start = Math.max(2, s.target - rounds + 1);
  const p = { target: s.target, start, rounds: s.target - start + 1, pads: s.pads, onMs, gapMs, ghosts: s.twists.includes('ghost') ? s.ghosts : 0, twists: [...s.twists] };
  return { ...p, difficulty: difficultyOf(p) };
}

function kindAt(i: number, levels: number): LevelKind {
  if (i === levels) return 'boss';
  return i % 5 === 0 ? 'hard' : 'normal';
}

function buildWorld(w: number): LevelDef<EchoLevelParams>[] {
  const spec = WORLDS[w - 1]!;
  const first = WORLDS.slice(0, w - 1).reduce((n, x) => n + x.levels, 0);
  const cur = { ...spec.base, twists: spec.twist ? [spec.twist] : ([] as TwistId[]) };
  const out: LevelDef<EchoLevelParams>[] = [];
  let k = -1;
  for (let i = 1; i <= spec.levels; i++) {
    const kind = kindAt(i, spec.levels);
    let p: EchoLevelParams;
    if (kind === 'normal') {
      k++;
      const up = spec.ups[k];
      if (up === 't') cur.target++;
      else if (up === 'r') cur.rounds++;
      else if (up === 'p') cur.pads = 6;
      else if (up === 'g') cur.ghosts++;
      else if (up) {
        cur.twists = [...cur.twists, up];
        if (up === 'ghost') cur.ghosts = Math.max(1, cur.ghosts);
      }
      p = params(w, k, cur);
    } else if (kind === 'hard') {
      p = params(w, k + 1, { ...cur, target: cur.target + 1 });
    } else {
      const b = spec.boss;
      const twists = b.add ? [...cur.twists, b.add] : cur.twists;
      p = params(w, k + 1, { ...cur, twists, target: cur.target + b.target, rounds: cur.rounds + b.rounds, ghosts: cur.ghosts + (b.ghosts ?? 0) });
    }
    out.push({
      id: `w${w}-l${i}`,
      world: w,
      index: first + i,
      kind,
      params: p,
      ...(spec.twist ? { twist: spec.twist } : {}),
    });
  }
  return out;
}

export const LEVELS: readonly LevelDef<EchoLevelParams>[] = WORLDS.flatMap((_, i) => buildWorld(i + 1));

export function echoLevel(n: number): LevelDef<EchoLevelParams> {
  const l = LEVELS[Math.max(1, Math.min(LEVEL_COUNT, Math.floor(n))) - 1]!;
  return l;
}

/** The Easier version (offered by the shell after 3 fails): one note shorter, slower, one ghost fewer. Core caps it at bronze. */
export function easierSpec(p: LevelRunSpec): LevelRunSpec {
  const target = Math.max(2, p.target - 1);
  return {
    ...p,
    target,
    start: Math.min(p.start, target),
    onMs: Math.min(520, p.onMs + 60),
    gapMs: Math.min(200, p.gapMs + 20),
    ghosts: Math.max(p.twists.includes('ghost') ? 1 : 0, p.ghosts - 1),
  };
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Medal from the run's own stats: cleared + misses. Bronze clear, silver ≤ 1 slip, gold no slips. */
export function echoMedal(_level: LevelDef<EchoLevelParams>, stats: RunStats): MedalTier {
  if (num(stats.cleared) < 1) return 0;
  const misses = num(stats.misses);
  if (misses === 0) return 3;
  if (misses <= 1) return 2;
  return 1;
}

export const levels: LevelsDef<EchoLevelParams> = {
  list: LEVELS,
  medalFor: echoMedal,
  goals: (level, t) => {
    const count = level.params.target;
    return [t('goal.clear', { count }), t('goal.oneSlip', { count }), t('goal.clean', { count })];
  },
  stats: (result) => {
    const m = (result.meta ?? {}) as Record<string, unknown>;
    return {
      score: result.score,
      durationMs: result.durationMs,
      accuracy: num(result.accuracy),
      cleared: num(m.cleared),
      misses: num(m.misses),
      maxCombo: num(m.maxCombo),
      span: num(m.span),
    };
  },
  worldNames: WORLDS.map((w) => `world.${w.id}`),
  twistIntro: (id, t) => ({ title: t(`twist.${id}.title`), body: t(`twist.${id}.body`) }),
};
