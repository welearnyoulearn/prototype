/** Board geometry shared by the Classic board (FlipPairs.tsx) and the Levels board (FlipLevel.tsx). */

const MIN_PX = 12;
const VPAD = 12;
export interface Layout {
  w: number;
  h: number;
  gap: number;
  glyph: number;
}

/**
 * Card size for a board (GDD §7.1): 3:4 cards, ≥ 48 px wide where the screen allows. `areaW`/`areaH` are the
 * measured `.fp-area` (the header row is outside it); `reserveH` keeps room under the board (the first-run hint).
 */
export function boardLayout(areaW: number, areaH: number, cols: number, rows: number, reserveH = 0): Layout {
  const availW = Math.max(0, areaW);
  const availH = Math.max(0, areaH - 2 * VPAD - reserveH);
  const size = (gap: number) =>
    Math.floor(Math.min((availW - gap * (cols - 1)) / cols, ((availH - gap * (rows - 1)) / rows) * 0.75, 120));
  let gap = cols <= 4 ? 10 : cols === 5 ? 8 : 6;
  let w = size(gap);
  if (w < 48) {
    gap = 4;
    w = size(gap);
  }
  // No minimum size: in split screen or a tiny window the board shrinks to fit rather than spilling over the
  // header and off the screen (≥ 44 px wide on every real phone in portrait; see the boardLayout tests).
  w = Math.max(MIN_PX, w);
  const h = Math.max(MIN_PX, Math.min(Math.round((w * 4) / 3), Math.floor((availH - gap * (rows - 1)) / rows)));
  return { w, h, gap, glyph: Math.round(w * 0.58) };
}
