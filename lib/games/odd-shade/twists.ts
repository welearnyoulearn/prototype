/**
 * Twist boards for the Levels path (.ops/depth/odd-shade.md section 2, Slice 1): Patch, Pair, Shape, Which Way,
 * Ramp and Grain, plus 'core' (a classic board drawn with a level's palette). Pure, like logic.ts.
 *
 * Classic and the Daily never come through here: they keep `makeBoard`, so their boards stay byte-identical.
 * Twist boards use their own seed salt (`twistBoardSeed`), so they can never perturb a classic board.
 * Every twist carries its information in OKLab lightness or in geometry (Shape), so every colour-vision type
 * sees the same puzzle.
 */
import { mulberry32 } from '@/lib/games/core';
import {
  C_MAX,
  HUES,
  L_MAX,
  L_MIN,
  boardDeltaU,
  boardSeed,
  fitChroma,
  linearToHex,
  oklchToLinearRgb,
  stageParams,
  type Board,
  type Hue,
} from './logic';

export type TwistId = 'core' | 'patch' | 'pair' | 'shape' | 'way' | 'ramp' | 'grain';
export type Tier = 1 | 2;
export type Rule = 'any' | 'all';
/** What a board asks for, decided by the level (the content is drawn per try). */
export interface BoardSpec {
  eq: number;
  twist: TwistId;
  tier: Tier;
}
export interface GenOpts {
  /** The world's 4 `HUES` indices, stepped +1 per board and +2 per attempt (never the same hue twice in a row). */
  palette: readonly number[];
  /** The Easier version: every board 6 levels easier, fuses ×1.25. */
  easier: boolean;
}
/** Reveal/caption keys (`os.cap.<key>` in strings.ts, except lighter/darker which reuse `os.lighter`/`os.darker`). */
export type CaptionKey = 'lighter' | 'darker' | 'smaller' | 'pairMix' | 'flowLighter' | 'flowDarker';

interface TwistDef {
  rule: [Rule, Rule];
  dPct: [number, number];
  fPct: [number, number];
  gMin: number;
  gMax: number;
  floorU: [number, number];
  capU: number;
}
/** depth doc 2.0 table (dPct/fPct are knobs). */
export const TWISTS: Readonly<Record<TwistId, TwistDef>> = {
  core: { rule: ['any', 'any'], dPct: [100, 100], fPct: [100, 100], gMin: 2, gMax: 7, floorU: [180, 180], capU: 2000 },
  patch: { rule: ['any', 'any'], dPct: [60, 75], fPct: [100, 100], gMin: 4, gMax: 7, floorU: [180, 180], capU: 2000 },
  pair: { rule: ['all', 'all'], dPct: [100, 100], fPct: [160, 160], gMin: 3, gMax: 7, floorU: [180, 180], capU: 2000 },
  shape: { rule: ['any', 'any'], dPct: [100, 100], fPct: [100, 110], gMin: 3, gMax: 7, floorU: [180, 180], capU: 2000 },
  way: { rule: ['any', 'any'], dPct: [115, 115], fPct: [125, 125], gMin: 3, gMax: 7, floorU: [180, 180], capU: 1100 },
  ramp: { rule: ['any', 'any'], dPct: [130, 140], fPct: [120, 120], gMin: 4, gMax: 7, floorU: [180, 180], capU: 1200 },
  grain: { rule: ['any', 'any'], dPct: [155, 180], fPct: [110, 120], gMin: 3, gMax: 7, floorU: [258, 328], capU: 1400 },
};
export const EASIER_EQ = 6, EASIER_FUSE_PCT = 125;
export const FUSE_FOR_GRID: Readonly<Record<number, number>> = { 2: 3000, 3: 3000, 4: 4000, 5: 4000, 6: 5000, 7: 6000 };
/** Grain jitter per tier: non-odd tiles sit within ±j·ΔL of the base. */
export const GRAIN_J: readonly [number, number] = [0.3, 0.45];

const roundDiv = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b));
const round10 = (x: number) => 10 * Math.round(x / 10);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hex = (L: number, C: number, h: number) => linearToHex(oklchToLinearRgb(L, C, h));

export function twistBoardSeed(seed: number, boardNo: number, attempt: number): number {
  return boardSeed((seed ^ 0x2545f491) >>> 0, boardNo, attempt);
}

/** A base lightness with room for `down` below and `up` above (exactly one draw). */
export function pickBase(r: () => number, hue: Hue, down: number, up: number): number {
  let lo = Math.max(L_MIN + down, hue.lMin), hi = Math.min(L_MAX - up, hue.lMax);
  if (lo > hi) {
    lo = L_MIN + down;
    hi = L_MAX - up;
  }
  return lo + r() * (hi - lo);
}

/** Chebyshev distance between two cells of an n×n grid. */
export const cheb = (a: number, b: number, n: number) =>
  Math.max(Math.abs((a % n) - (b % n)), Math.abs(Math.floor(a / n) - Math.floor(b / n)));

/** A second cell at Chebyshev ≥ 2 from `a` (≤ 32 draws, then the farthest cell, lowest index on ties). */
function farCell(r: () => number, a: number, n: number): number {
  const cells = n * n;
  for (let k = 0; k < 32; k++) {
    const b = Math.floor(r() * cells);
    if (cheb(a, b, n) >= 2) return b;
  }
  let best = 0;
  for (let i = 1; i < cells; i++) if (cheb(a, i, n) > cheb(a, best, n)) best = i;
  return best;
}

/** Sizes shared by every twist: grid, fuse and ΔL for this spec, board and attempt (depth doc 1.6). */
export function twistParams(spec: BoardSpec, attempt: number, easier: boolean) {
  const def = TWISTS[spec.twist], ti = spec.tier - 1;
  const eqEff = Math.max(1, spec.eq - (easier ? EASIER_EQ : 0));
  const sp = stageParams(eqEff);
  const n = clamp(sp.grid, def.gMin, def.gMax);
  const fuse0 = n === sp.grid ? sp.limitMs : FUSE_FOR_GRID[n]!;
  const limitMs = round10((fuse0 * def.fPct[ti]!) / 100 * (easier ? EASIER_FUSE_PCT / 100 : 1));
  const dU = clamp(roundDiv(boardDeltaU(eqEff, attempt) * def.dPct[ti]!, 100), def.floorU[ti]!, def.capU);
  return { eqEff, n, limitMs, dU, rule: def.rule[ti]! };
}

/** Shape's size step: a tile `shrinkPct` % smaller (≈ ΔL × 150 %, 3–18 %). */
export const shrinkPct = (dU: number) => clamp(roundDiv(dU * 3, 200), 3, 18);

/** Board `boardNo` (1-based) of a level, try `attempt`, as `spec` asks. Pure. */
export function makeTwistBoard(seed: number, boardNo: number, attempt: number, spec: BoardSpec, gen: GenOpts): Board {
  const { n, limitMs, dU, rule } = twistParams(spec, attempt, gen.easier);
  const r = mulberry32(twistBoardSeed(seed, boardNo, attempt));
  const cells = n * n, d = dU / 1e4;
  const hueIndex = gen.palette[(boardNo - 1 + 2 * attempt) % gen.palette.length]!;
  const hue = HUES[hueIndex]!;
  const tier = spec.tier;

  // Per-tile lightness (null = base), targets, and twist extras; colours are fitted once at the end.
  let targets: number[];
  let sign: 1 | -1;
  let baseL: number;
  let tileL: number[] | null = null; // every tile's L when tiles differ beyond base/odd
  let oddL: number;
  let caption: CaptionKey;
  let oddScale: number | undefined;
  let decoy: number | undefined;
  let prompt: 1 | -1 | undefined;
  let recolour = false;

  const sgn = (): 1 | -1 => (r() < 0.5 ? -1 : 1);
  switch (spec.twist) {
    case 'core': {
      targets = [Math.floor(r() * cells)];
      sign = sgn();
      baseL = pickBase(r, hue, sign < 0 ? d : 0, sign > 0 ? d : 0);
      oddL = baseL + sign * d;
      caption = sign > 0 ? 'lighter' : 'darker';
      recolour = true;
      break;
    }
    case 'patch': {
      if (tier === 1) {
        const a = Math.floor(r() * (n - 1) * (n - 1));
        const c = a % (n - 1), row = Math.floor(a / (n - 1));
        const tl = row * n + c;
        targets = [tl, tl + 1, tl + n, tl + n + 1];
      } else {
        const horizontal = r() < 0.5;
        const a = Math.floor(r() * n * (n - 2));
        if (horizontal) {
          const c = a % (n - 2), row = Math.floor(a / (n - 2));
          const s = row * n + c;
          targets = [s, s + 1, s + 2];
        } else {
          const c = a % n, row = Math.floor(a / n);
          const s = row * n + c;
          targets = [s, s + n, s + 2 * n];
        }
      }
      sign = sgn();
      baseL = pickBase(r, hue, sign < 0 ? d : 0, sign > 0 ? d : 0);
      oddL = baseL + sign * d;
      caption = sign > 0 ? 'lighter' : 'darker';
      recolour = true;
      break;
    }
    case 'pair': {
      const a = Math.floor(r() * cells);
      const b = farCell(r, a, n);
      targets = [a, b];
      sign = sgn();
      if (tier === 1) {
        baseL = pickBase(r, hue, sign < 0 ? d : 0, sign > 0 ? d : 0);
        oddL = baseL + sign * d;
        caption = sign > 0 ? 'lighter' : 'darker';
      } else {
        baseL = pickBase(r, hue, d, d);
        oddL = baseL + sign * d;
        tileL = Array.from({ length: cells }, () => baseL);
        tileL[a] = oddL;
        tileL[b] = baseL - sign * d;
        caption = 'pairMix';
      }
      break;
    }
    case 'shape': {
      targets = [Math.floor(r() * cells)];
      sign = sgn();
      const form = tier === 2 && r() < 0.5 ? 'shade' : 'size';
      if (form === 'size') {
        baseL = pickBase(r, hue, 0, 0);
        oddL = baseL;
        oddScale = 1 - shrinkPct(dU) / 100;
        caption = 'smaller';
      } else {
        baseL = pickBase(r, hue, sign < 0 ? d : 0, sign > 0 ? d : 0);
        oddL = baseL + sign * d;
        caption = sign > 0 ? 'lighter' : 'darker';
        recolour = true;
      }
      break;
    }
    case 'way': {
      prompt = r() < 0.5 ? 1 : -1;
      const a = Math.floor(r() * cells);
      const b = farCell(r, a, n);
      const decoyU = tier === 1 ? dU : Math.min(2000, roundDiv(dU * 180, 100));
      const dd = decoyU / 1e4;
      targets = [a];
      decoy = b;
      sign = prompt;
      baseL = pickBase(r, hue, prompt > 0 ? dd : d, prompt > 0 ? d : dd);
      oddL = baseL + prompt * d;
      tileL = Array.from({ length: cells }, () => baseL);
      tileL[a] = oddL;
      tileL[b] = baseL - prompt * dd;
      caption = prompt > 0 ? 'lighter' : 'darker';
      break;
    }
    case 'ramp': {
      const centre = (n - 1) / 2;
      // Radial boards never put the odd on the lone centre tile of an odd grid: it has no ring-mates to compare.
      const mid = tier === 2 && n % 2 === 1 ? centre * n + centre : -1;
      let odd = Math.floor(r() * (mid >= 0 ? cells - 1 : cells));
      if (mid >= 0 && odd >= mid) odd++;
      const ringMax = Math.floor(centre);
      let tAt: (i: number) => number;
      let tMax: number;
      let dir = 1;
      if (tier === 1) {
        const way = Math.floor(r() * 4);
        tMax = n - 1;
        tAt = (i) => {
          const c = i % n, row = Math.floor(i / n);
          return way === 0 ? c : way === 1 ? n - 1 - c : way === 2 ? row : n - 1 - row;
        };
      } else {
        dir = r() < 0.5 ? 1 : -1;
        tMax = ringMax;
        tAt = (i) => ringMax - Math.floor(Math.max(Math.abs((i % n) - centre), Math.abs(Math.floor(i / n) - centre)));
      }
      sign = sgn();
      const spanMaxU = 2 * (2400 - dU);
      const gU = Math.min(roundDiv(dU * 80, 100), Math.floor(spanMaxU / tMax));
      const span = (gU * tMax) / 1e4;
      const lo = L_MIN + span / 2 + d, hi = L_MAX - span / 2 - d;
      const Lc = lo + r() * Math.max(0, hi - lo);
      tileL = Array.from({ length: cells }, (_, i) => Lc + (dir * gU) / 1e4 * (tAt(i) - tMax / 2));
      tileL[odd] = tileL[odd]! + sign * d;
      targets = [odd];
      baseL = Lc;
      oddL = tileL[odd]!;
      caption = sign > 0 ? 'flowLighter' : 'flowDarker';
      break;
    }
    case 'grain': {
      const odd = Math.floor(r() * cells);
      sign = sgn();
      const j = GRAIN_J[tier - 1]!;
      const lo = L_MIN + d * (1 + j), hi = L_MAX - d * (1 + j);
      baseL = lo + r() * (hi - lo);
      oddL = baseL + sign * d;
      tileL = new Array<number>(cells);
      for (let i = 0; i < cells; i++) tileL[i] = i === odd ? oddL : baseL + j * d * (r() * 2 - 1);
      targets = [odd];
      caption = sign > 0 ? 'lighter' : 'darker';
      break;
    }
  }

  const all = tileL ?? [baseL, oddL];
  const Lmin = Math.min(...all), Lmax = Math.max(...all);
  const chroma = fitChroma(Lmin, Lmax, C_MAX, hue.h);
  const revealL = clamp(baseL + sign * Math.min(0.24, 3 * d), 0.2, 0.95);
  const revealC = fitChroma(revealL, revealL, chroma, hue.h);
  const board: Board = {
    stage: boardNo,
    attempt,
    grid: n,
    cells,
    oddIndex: targets[0]!,
    hueIndex,
    h: hue.h,
    baseL,
    oddL,
    sign,
    chroma,
    delta: d,
    limitMs,
    base: hex(baseL, chroma, hue.h),
    odd: hex(oddL, chroma, hue.h),
    reveal: recolour ? hex(revealL, revealC, hue.h) : hex(oddL, chroma, hue.h),
    twist: spec.twist,
    tier,
    rule,
    targets,
    caption,
  };
  if (tileL) board.colors = tileL.map((L) => hex(L, chroma, hue.h));
  if (oddScale !== undefined) board.oddScale = oddScale;
  if (decoy !== undefined) board.decoy = decoy;
  if (prompt !== undefined) board.prompt = prompt;
  return board;
}

/** The tiles a board asks for (classic boards: just the odd one). */
export const boardTargets = (b: Board): readonly number[] => b.targets ?? [b.oddIndex];
/** Whether a reveal may recolour the target(s) to `board.reveal` (single-colour lightness targets only). */
export const canRecolour = (b: Board) => b.reveal !== b.odd;
