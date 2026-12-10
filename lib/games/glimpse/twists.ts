/**
 * Glimpse twists (pure): the round model of `.ops/depth/glimpse.md` §2–3, ported 1:1 from the reference sim
 * (`.ops/depth/glimpse-sim/depth.mjs`) for the five Slice 1 twists: Shapes, Turn, Decoys, Mirror, Negative.
 * A round is a plan: what lights up (and how), what happens after the flash, and which cells must be tapped.
 * Plans are a pure function of (space, slot, attempt, views, twist, L, variant). Twists are used by the Levels path
 * only; Endless and the Daily keep the frozen v1 rounds of logic.ts.
 */
import { baseSpec, makePattern, mulberry32, viewSeed } from './logic';

export type TwistId = 'shapes' | 'rotate' | 'decoys' | 'mirror' | 'negative';
export type Variant = 0 | 1 | 2;

/** World order = teaching order. */
export const TWISTS: readonly TwistId[] = ['shapes', 'rotate', 'decoys', 'mirror', 'negative'];

export type Transform = { kind: 'rot'; turns: 1 | 2 | 3 } | { kind: 'flip'; axis: 'v' | 'h' | 'd' };

export interface RoundPlan {
  twist: TwistId | null; // null = base round
  L: number; // nominal level (difficulty, clear bonus)
  variant: Variant;
  size: number; // grid n (3..6)
  lit: readonly number[]; // sorted cells lit in the normal style during the flash
  decoys: readonly number[]; // sorted cells drawn as hollow decoys during the flash (Decoys only)
  showMs: number; // exposure, timed after paint
  transform: Transform | null; // applied after the flash (Turn, Mirror)
  transformMs: number; // 0 without a transform
  targets: readonly number[]; // sorted; what must be tapped
}

/** Salt of the second (twist extras) stream (frozen). */
export const TWIST_SALT = 0x5bd1e995;
export const MAX_REDRAWS = 32;
export const ROTATE_MS = 700;
export const HALF_TURN_MS = 900;
export const FLIP_MS = 600;

const sortNum = (a: readonly number[]) => [...a].sort((x, y) => x - y);
const sameSet = (p: readonly number[], q: readonly number[]) => p.length === q.length && p.every((v, i) => v === q[i]);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const lvl = (L: number) => Math.max(1, Math.floor(L) || 1);

function edgeNbrs(c: number, n: number): number[] {
  const r = Math.floor(c / n);
  const k = c % n;
  const out: number[] = [];
  if (r > 0) out.push(c - n);
  if (r < n - 1) out.push(c + n);
  if (k > 0) out.push(c - 1);
  if (k < n - 1) out.push(c + 1);
  return out;
}

/** makePattern without the final sort: the draw order. */
export function makeSequence(rng: () => number, cells: number, count: number): number[] {
  if (count < 0 || count > cells) throw new RangeError(`count ${count} out of 0..${cells}`);
  const a = Array.from({ length: cells }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng() * (cells - i));
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
  return a.slice(0, count);
}

/** Sizes of the shapes for k tiles: 1–4 parts, as even as possible, larger first. */
export function shapeParts(k: number): number[] {
  const c = k <= 3 ? 1 : k <= 8 ? 2 : k <= 12 ? 3 : 4;
  const base = Math.floor(k / c);
  const extra = k % c;
  return Array.from({ length: c }, (_, i) => base + (i < extra ? 1 : 0));
}

/** k cells in 1–4 shapes (dominoes … tetrominoes) that never touch edge to edge. Falls back to makePattern. */
export function makeShapes(rng: () => number, n: number, k: number): number[] {
  const parts = shapeParts(k);
  for (let tryNo = 0; tryNo < 32; tryNo++) {
    const occupied = new Set<number>();
    const blocked = new Set<number>();
    let ok = true;
    for (const m of parts) {
      const free: number[] = [];
      for (let c = 0; c < n * n; c++) if (!blocked.has(c)) free.push(c);
      if (!free.length) {
        ok = false;
        break;
      }
      const shape = [free[Math.floor(rng() * free.length)]!];
      while (shape.length < m) {
        const fr = new Set<number>();
        for (const c of shape) for (const nb of edgeNbrs(c, n)) if (!shape.includes(nb) && !blocked.has(nb)) fr.add(nb);
        const frontier = sortNum([...fr]);
        if (!frontier.length) {
          ok = false;
          break;
        }
        shape.push(frontier[Math.floor(rng() * frontier.length)]!);
      }
      if (!ok) break;
      for (const c of shape) {
        occupied.add(c);
        blocked.add(c);
        for (const nb of edgeNbrs(c, n)) blocked.add(nb);
      }
    }
    if (ok) return sortNum([...occupied]);
  }
  return makePattern(rng, n * n, k);
}

export interface TwistSpec { n: number; targets: number; decoys: number; showMs: number; transformMs: number }

/** Round parameters for a twist at nominal level L, variant v, attempt (≥ 1 = eased: L − 1, +200 ms). */
export function twistSpec(twist: TwistId | null, L0: number, v: Variant = 0, attempt = 0): TwistSpec {
  const eased = attempt >= 1;
  const L = eased ? Math.max(1, lvl(L0) - 1) : lvl(L0);
  const plus = eased ? 200 : 0;
  const b = baseSpec(L);
  const shifted = (d: number) => baseSpec(Math.max(1, L - d));
  switch (twist) {
    case null: {
      // Same as the classic retry rule: one fewer tile (never below the level before), +200 ms.
      const s = baseSpec(lvl(L0));
      const tiles = eased ? Math.max(baseSpec(lvl(L0) - 1).tiles, s.tiles - 1) : s.tiles;
      return { n: s.size, targets: tiles, decoys: 0, showMs: s.showMs + plus, transformMs: 0 };
    }
    case 'shapes': {
      const k = Math.min(16, Math.floor(0.45 * b.size * b.size), b.tiles + Math.ceil(b.tiles / 4));
      return { n: b.size, targets: k, decoys: 0, showMs: b.showMs + plus, transformMs: 0 };
    }
    case 'rotate':
    case 'mirror': {
      const s = shifted(2);
      return { n: s.size, targets: s.tiles, decoys: 0, showMs: s.showMs + 200 + plus, transformMs: twist === 'rotate' ? ROTATE_MS : FLIP_MS };
    }
    case 'decoys': {
      const s = shifted(1);
      const ratio = [0.5, 0.75, 1][v]!;
      const d = Math.min(Math.ceil(s.tiles * ratio), Math.floor(0.6 * s.size * s.size) - s.tiles);
      return { n: s.size, targets: s.tiles, decoys: d, showMs: s.showMs + 100 + plus, transformMs: 0 };
    }
    case 'negative': {
      const k = clamp(b.tiles - 2, 2, Math.floor(0.3 * b.size * b.size));
      return { n: b.size, targets: k, decoys: 0, showMs: b.showMs + 200 + plus, transformMs: 0 };
    }
  }
}

/** Where `cell` lands after `t` on an n×n grid. One clockwise turn: (r, c) → (c, n−1−r). */
export function applyTransform(cell: number, n: number, t: Transform | null): number {
  if (!t) return cell;
  const r = Math.floor(cell / n);
  const c = cell % n;
  if (t.kind === 'rot') {
    let rr = r;
    let cc = c;
    for (let i = 0; i < t.turns; i++) {
      const nr = cc;
      cc = n - 1 - rr;
      rr = nr;
    }
    return rr * n + cc;
  }
  if (t.axis === 'v') return r * n + (n - 1 - c); // left ↔ right
  if (t.axis === 'h') return (n - 1 - r) * n + c; // top ↔ bottom
  return c * n + r; // main diagonal
}

/** Which corner (0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left) the top-left corner ends up in. */
export function cornerAfter(t: Transform | null): 0 | 1 | 2 | 3 {
  if (!t) return 0;
  if (t.kind === 'rot') return t.turns;
  return t.axis === 'v' ? 1 : t.axis === 'h' ? 3 : 0;
}

export function transformMsFor(t: Transform | null): number {
  if (!t) return 0;
  if (t.kind === 'rot') return t.turns === 2 ? HALF_TURN_MS : ROTATE_MS;
  return FLIP_MS;
}

/** Primary draw for one slot, never equal to an earlier (attempt, view) draw of the same slot. */
function drawPrimary(space: number, slot: number, attempt: number, views: number, gen: (rng: () => number, a: number) => number[]): number[] {
  const seen: number[][] = [];
  let p: number[] = [];
  for (let a = 0; a <= attempt; a++) {
    const vMax = a === attempt ? views : 0;
    for (let v = 0; v <= vMax; v++) {
      const rng = mulberry32(viewSeed(space, slot, a, v));
      p = gen(rng, a);
      for (let k = 0; k < MAX_REDRAWS && seen.some((q) => sameSet(p, q)); k++) p = gen(rng, a);
      seen.push(p);
    }
  }
  return p;
}

export interface PlanCtx {
  space: number; // seed space (a level run: the run's seed)
  slot: number; // round index, 1-based
  attempt?: number;
  views?: number;
  twist: TwistId | null;
  L: number;
  v?: Variant;
}

export function planRound(ctx: PlanCtx): RoundPlan {
  const { space, slot, attempt = 0, views = 0, twist, L, v = 0 } = ctx;
  const sp = (a: number) => twistSpec(twist, L, v, a);
  const spec = sp(attempt);
  const n = spec.n;
  const cells = n * n;
  const rng2 = mulberry32(viewSeed((space ^ TWIST_SALT) >>> 0, slot, attempt, views));
  const plan = (lit: readonly number[], targets: readonly number[], decoys: readonly number[] = [], transform: Transform | null = null): RoundPlan => ({
    twist, L: lvl(L), variant: v, size: n, lit, decoys, showMs: spec.showMs, transform, transformMs: transformMsFor(transform), targets,
  });
  switch (twist) {
    case null: {
      const P = drawPrimary(space, slot, attempt, views, (rng, a) => makePattern(rng, cells, sp(a).targets));
      return plan(P, P);
    }
    case 'shapes': {
      const P = drawPrimary(space, slot, attempt, views, (rng, a) => makeShapes(rng, n, sp(a).targets));
      return plan(P, P);
    }
    case 'rotate':
    case 'mirror': {
      const P = drawPrimary(space, slot, attempt, views, (rng, a) => makePattern(rng, cells, sp(a).targets));
      const t: Transform =
        twist === 'rotate'
          ? { kind: 'rot', turns: v === 0 ? (rng2() < 0.5 ? 1 : 3) : ((1 + Math.floor(rng2() * 3)) as 1 | 2 | 3) }
          : { kind: 'flip', axis: v === 0 ? 'v' : v === 1 ? (rng2() < 0.5 ? 'v' : 'h') : (['v', 'h', 'd'] as const)[Math.floor(rng2() * 3)]! };
      return plan(P, sortNum(P.map((c) => applyTransform(c, n, t))), [], t);
    }
    case 'decoys': {
      const all = drawPrimary(space, slot, attempt, views, (rng, a) => makePattern(rng, cells, sp(a).targets + sp(a).decoys));
      const di = new Set(makeSequence(rng2, all.length, spec.decoys));
      const targets = all.filter((_, i) => !di.has(i));
      return plan(targets, targets, all.filter((_, i) => di.has(i)));
    }
    case 'negative': {
      const holes = drawPrimary(space, slot, attempt, views, (rng, a) => makePattern(rng, cells, sp(a).targets));
      return plan(Array.from({ length: cells }, (_, i) => i).filter((c) => !holes.includes(c)), holes);
    }
  }
}

// ---------------------------------------------------------------- demo scripts (3×3, cells 0–8 row-major)

export interface DemoScript { lit: readonly number[]; decoys?: readonly number[]; transform?: Transform; targets: readonly number[] }

/** The intro card's demo for each twist (glimpse.md §3.0). Plays itself; nothing to fail. */
export const DEMO_SCRIPTS: Record<TwistId, DemoScript> = {
  shapes: { lit: [0, 1, 5, 8], targets: [0, 1, 5, 8] },
  rotate: { lit: [0, 1], transform: { kind: 'rot', turns: 1 }, targets: [2, 5] },
  decoys: { lit: [0, 8], decoys: [4], targets: [0, 8] },
  mirror: { lit: [0, 3], transform: { kind: 'flip', axis: 'v' }, targets: [2, 5] },
  negative: { lit: [0, 2, 3, 4, 5, 7, 8], targets: [1, 6] },
};
