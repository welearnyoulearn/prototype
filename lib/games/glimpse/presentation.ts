/** Pure display helpers: status text, HUD, fx cues, ghost, records, share/detail text. All text goes through `t`. */
import type { GameMode, GameResult, HudState, Vars } from '@/lib/games/core';
import { DAILY_GOAL_LEVEL, int0, MAX_LIVES, missingCells, type ClearInfo, type GlimpseState } from './logic';

/** The bit of the translator these helpers need (a full `Translator` fits). */
export type T = ((key: string, vars?: Vars) => string) & { readonly locale?: string };

/** The one in-game sentence (GDD 2.2.2). Twist rounds of a level run say what to do differently. */
export function statusText(s: GlimpseState, t: T): string {
  const twist = s.plan?.twist ?? null;
  switch (s.phase) {
    case 'ready':
      if (twist) return t(`st.ready.${twist}`);
      if (s.celebrate === 'best') return t('st.newBest');
      if (s.celebrate === 'record') return t('st.levelRecord');
      if (s.event === 'grow') return t('st.grow');
      if (s.event === 'milestone') return t('st.milestone', { n: s.level });
      if (s.event === 'tighten') return t(s.spec.missesToFail === 2 ? 'st.tighten2' : 'st.tighten1');
      if (s.attempt >= 1 && s.views === 0) return t('st.tryThis');
      return t('st.watch');
    case 'show':
      return twist ? t(`st.ready.${twist}`) : t('st.watch');
    case 'transform':
      return t(s.plan?.transform?.kind === 'flip' ? 'st.flipping' : 'st.turning');
    case 'recall':
      if (s.found.length > 0) return t('st.left', { count: s.spec.tiles - s.found.length });
      return twist && twist !== 'shapes' ? t(`st.tap.${twist}`) : t('st.yourTurn');
    case 'cleared': {
      const c = s.lastClear;
      if (!c || c.tier === 'nice') return t('st.nice');
      if (c.tier === 'phew') return t('st.phew');
      // t() formats numbers per locale: ×1.5 (en), ×1,5 (de).
      let text = t(s.spec.tiles >= 11 ? 'st.flawless' : 'st.perfect', { m: c.multiplier });
      if (c.combo >= 4) text += t('st.max');
      if (c.healed) text += ' +♥';
      return text;
    }
    case 'failed':
      return missingCells(s).length <= 2 ? t('st.soClose') : t('st.tryAgain');
    case 'over':
      return s.run?.won ? t('st.levelClear') : t('st.over');
  }
}

/** The glyph shown with the transform (also the only cue under reduced motion). Not text: aria-hidden. */
export function transformGlyph(s: GlimpseState): string | null {
  const x = s.plan?.transform;
  if (!x) return null;
  if (x.kind === 'rot') return x.turns === 1 ? '\u21BB 90\u00B0' : x.turns === 3 ? '\u21BA 90\u00B0' : '\u21BB 180\u00B0';
  return x.axis === 'v' ? '\u21C6' : x.axis === 'h' ? '\u21C5' : '\u2921';
}

export function isCelebrationStatus(s: GlimpseState): boolean {
  return s.phase === 'ready' && s.celebrate != null;
}

export function nextGoal(g: number): number {
  return Math.ceil((g * 1.15) / 250) * 250;
}

/** First of best, nextGoal(best), nextGoal(nextGoal(best)) … that is ≥ score. */
export function ghostTarget(score: number, best: number): number {
  let g = best;
  while (score > g) g = nextGoal(g);
  return g;
}

export function hudFor(s: GlimpseState, t: T): HudState {
  if (s.run) {
    const total = s.run.slots.length;
    const done = s.run.won ? total : s.run.slot;
    return { score: s.score, label: t('hud.round', { n: Math.min(total, s.run.slot + 1), total }), lives: { left: s.lives, max: MAX_LIVES }, progress: done / total };
  }
  const hud: HudState = { score: s.score, label: t('hud.level', { n: s.level }), lives: { left: s.lives, max: MAX_LIVES } };
  if (s.best && s.best > 0) hud.progress = Math.min(1, s.score / ghostTarget(s.score, s.best));
  return hud;
}

/** Every round climbs to note 12 (long rounds are scaled). */
export function noteIndex(foundIndex: number, tiles: number): number {
  return tiles <= 13 ? foundIndex : Math.round((foundIndex * 12) / (tiles - 1));
}

export type ClearCue = { kind: 'correct' } | { kind: 'combo'; step: number } | { kind: 'levelUp' };

export function clearCue(c: ClearInfo, tiles: number): ClearCue {
  if (c.tier !== 'perfect') return { kind: 'correct' };
  if (tiles >= 11 || c.healed) return { kind: 'levelUp' };
  return { kind: 'combo', step: Math.min(tiles, 14) };
}

export function readyCue(s: GlimpseState): 'newBest' | 'levelUp' | null {
  if (s.phase !== 'ready') return null;
  if (s.celebrate === 'best') return 'newBest';
  if (s.celebrate === 'record' || s.event === 'grow' || s.event === 'milestone') return 'levelUp';
  return null;
}

// ---------------------------------------------------------------- records (per-level ghost)

export interface ModeRecords { bestLevel: number; splits: number[]; splitsScore: number | null }
export interface GlimpseRecords { classic: ModeRecords; daily: ModeRecords }

const emptyMode = (): ModeRecords => ({ bestLevel: 0, splits: [], splitsScore: null });
export const EMPTY_RECORDS: GlimpseRecords = Object.freeze({ classic: emptyMode(), daily: emptyMode() });

function normalizeMode(raw: unknown): ModeRecords | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const splits = Array.isArray(r.splits) ? r.splits.map((x) => (Number.isFinite(x) ? Math.floor(x as number) : 0)) : [];
  const splitsScore = typeof r.splitsScore === 'number' && Number.isFinite(r.splitsScore) ? r.splitsScore : null;
  return { bestLevel: int0(r.bestLevel), splits, splitsScore };
}

export function normalizeRecords(raw: unknown): GlimpseRecords {
  if (!raw || typeof raw !== 'object') return EMPTY_RECORDS;
  const r = raw as Record<string, unknown>;
  const classic = normalizeMode(r.classic);
  const daily = normalizeMode(r.daily);
  if (!classic || !daily) return EMPTY_RECORDS;
  return { classic, daily };
}

export function updateRecords(rec: GlimpseRecords, mode: GameMode, best: number | null, s: GlimpseState): GlimpseRecords {
  const cur = best == null ? emptyMode() : rec[mode];
  const next: ModeRecords = { ...cur, bestLevel: Math.max(cur.bestLevel, s.highestCleared) };
  if (best == null || s.score > best) {
    next.splits = [...s.splits];
    next.splitsScore = s.score;
  }
  return { ...rec, [mode]: next };
}

/** Score ahead (+) / behind (−) your best run at this level; null when there is no comparable split. */
export function ghostDelta(s: GlimpseState, rec: ModeRecords): number | null {
  if (!s.best || s.best <= 0 || s.bestPassed || rec.splitsScore !== s.best) return null;
  const split = rec.splits[s.level - 1];
  return split == null ? null : s.score - split;
}

/** The sub-slot text under the status, or null to show the miss pips. */
export function subLine(s: GlimpseState, rec: ModeRecords, format: (n: number) => string, t: T): string | null {
  if (s.phase === 'ready' && s.celebrate === 'best' && s.best) return t('sub.nextGoal', { score: format(ghostTarget(s.score, s.best)) });
  if (s.phase === 'ready' && s.celebrate === 'record') return t('sub.bestWas', { n: s.recordLevel });
  if (s.phase === 'cleared') {
    const d = ghostDelta(s, rec);
    if (d == null) return null;
    if (d > 0) return t('sub.ahead', { d: format(d) });
    if (d < 0) return t('sub.behind', { d: format(-d) });
    return t('sub.level');
  }
  return null;
}

// ---------------------------------------------------------------- layout (GDD 7.1)

/** Space above the grid: status (two lines, so long translations never push the grid off screen) + 6 + sub 20 + 14. */
export const STACK_ABOVE_GRID = 100;
const BASE_GAP: Record<number, number> = { 3: 12, 4: 10, 5: 8, 6: 8 };

/**
 * Grid geometry for a content box of `w` × `h` CSS px. The gap shrinks on tiny boxes (split screen) so it is
 * never more than a sixth of a tile, and the tile size is never negative.
 */
export function gridLayout(w: number, h: number, size: number): { side: number; gap: number; tile: number; radius: number } {
  const side = Math.max(0, Math.floor(Math.min(w, h - STACK_ABOVE_GRID, 400)));
  let gap = BASE_GAP[size] ?? 8;
  if (size === 6 && (side - 40) / 6 < 52) gap = 6;
  if (size === 6 && side < 300) gap = 4; // 320 px phones: 44 px tiles don't fit, so give them every pixel
  gap = Math.min(gap, Math.floor(side / (size * 7)));
  const tile = side > 0 ? (side - gap * (size - 1)) / size : 0;
  return { side, gap, tile, radius: Math.min(20, Math.max(8, Math.round(tile * 0.2))) };
}

// ---------------------------------------------------------------- result hooks (share, Results lines, analytics)

const EMOJI: Record<string, string> = { P: '\u{1F48E}', C: '\u{2705}', F: '\u{274C}' };
/** At most 3 rows of 10: long expert runs keep their ending (the interesting part) behind an ellipsis. */
const SHARE_ROW = 10;
const SHARE_MAX = 30;

export interface ShareInput {
  result: GameResult;
  mode: GameMode;
  practice?: boolean;
  dailyNumber: number | null;
  scoreText: string;
}

/**
 * Wordle-style, spoiler-free: one glyph per round (💎 Perfect, ✅ cleared with misses, ❌ lost a heart).
 *   Glimpse Daily #42
 *   💎💎💎💎💎💎✅💎✅💎
 *   ❌💎💎❌❌✅❌
 *   🧠 Cleared level 13 · 4,340 pts
 */
export function shareTextFor(ctx: ShareInput, t: T): string {
  const r = ctx.result;
  let glyphs = String(r.meta?.rounds ?? '').split('').filter((c) => c in EMOJI).map((c) => EMOJI[c]!);
  if (glyphs.length > SHARE_MAX) glyphs = ['\u{2026}', ...glyphs.slice(-(SHARE_MAX - 1))];
  const rows: string[] = [];
  for (let i = 0; i < glyphs.length; i += SHARE_ROW) rows.push(glyphs.slice(i, i + SHARE_ROW).join(''));
  const level = int0(r.level);
  const daily = ctx.mode === 'daily' && !ctx.practice && ctx.dailyNumber != null;
  const head = daily ? t('share.daily', { n: String(ctx.dailyNumber) }) : 'Glimpse';
  const tail = '\u{1F9E0} ' + (level > 0 ? t('share.cleared', { level, score: ctx.scoreText }) : t('share.pts', { score: ctx.scoreText }));
  return [head, ...rows, tail, ...(daily ? [] : [t('share.beat')])].join('\n');
}

export function resultDetailFor(r: GameResult, t: T): string | null {
  const L = int0(r.level);
  if (L < 1) return null;
  const rec = int0(r.meta?.recordLevel);
  const base = t('detail.base', { level: L, tiles: int0(r.meta?.maxTiles) });
  if (rec > 0 && L > rec) return base + t('detail.newRecord');
  if (rec > 0) return base + t('detail.bestLevel', { level: rec });
  return base;
}

export const dailyGoal = (t: T) => ({
  label: t('dailyGoal', { level: DAILY_GOAL_LEVEL }),
  met: (r: GameResult) => (r.level ?? 0) >= DAILY_GOAL_LEVEL,
});

/** Results lines: "Cleared level 13 · span 11 tiles …" and, in a daily, the target (🎯) or ✅ once met. */
export function resultLinesFor(ctx: { result: GameResult; mode: GameMode }, t: T): string[] {
  const lines: string[] = [];
  const detail = resultDetailFor(ctx.result, t);
  if (detail) lines.push(detail);
  if (ctx.mode === 'daily') {
    const g = dailyGoal(t);
    lines.push(`${g.met(ctx.result) ? '\u{2705}' : '\u{1F3AF}'} ${g.label}`);
  }
  return lines;
}

/** game_end / daily_end extras (GDD D7): round strip, where hearts were lost, rewinds (pattern shopping), heals, span. */
export function analyticsMetaFor(r: GameResult): Record<string, string | number> {
  const m = r.meta ?? {};
  const failLevels = Array.isArray(m.failLevels) ? m.failLevels.map(int0).join(',') : '';
  return { rounds: String(m.rounds ?? ''), failLevels, rewinds: int0(m.rewinds), heals: int0(m.heals), maxTiles: int0(m.maxTiles) };
}
