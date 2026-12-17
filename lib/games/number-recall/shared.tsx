import type { CSSProperties } from 'react';

/** Shared by Classic and Levels boards. */

export function boardSize(wSlot: number, hSlot: number, cols: number, rows: number): { tile: number; gap: number; tooSmall: boolean } {
  const W = Math.min(wSlot, 480);
  const fit = (gap: number) => Math.floor(Math.min((W - (cols - 1) * gap) / cols, (hSlot - 16 - (rows - 1) * gap) / rows));
  let gap = cols === 4 ? 10 : 8;
  let tile = fit(gap);
  if (tile < 56) {
    gap = 6;
    tile = fit(gap);
  }
  tile = Math.min(tile, 96);
  // GAME_CONTRACT: tap targets ≥ 44 px absolute minimum (the GDD's 40 px floor only hits split-screen windows)
  return { tile, gap, tooSmall: tile < 44 };
}

/** The meta row floats at the top of the game area (outside the measured chrome). */
export const META_H = 24;
/** Stable across renders: Confetti re-randomises its pieces whenever the array identity changes. */
export const CONFETTI_COLORS = ['var(--game-primary)', 'var(--game-accent)', 'var(--nr-gold)', 'var(--game-success)'];
/** A click within this long of a pointerdown on the same tile is that tap's trailing click. */
export const CLICK_DEDUPE_MS = 1000;

/** The word over a clear's points as the combo grows (null below ×3). */
export function callout(combo: number): string | null {
  return combo >= 6 ? 'pop.call.6' : combo >= 4 ? 'pop.call.4' : combo >= 3 ? 'pop.call.3' : null;
}

const SPARKS = 14;

/** A one-shot ring of sparks from the board's centre (a clear). Transform/opacity only; static under reduced motion. */
export function Burst() {
  return (
    <div className="nr-burst" aria-hidden="true">
      <span className="nr-burst-ring" />
      {Array.from({ length: SPARKS }, (_, i) => {
        const a = (i / SPARKS) * Math.PI * 2 + (i % 2) * 0.2;
        const dist = 90 + (i % 3) * 26;
        const style = {
          '--dx': `${Math.round(Math.cos(a) * dist)}px`,
          '--dy': `${Math.round(Math.sin(a) * dist)}px`,
          '--sd': `${(i % 4) * 18}ms`,
        } as CSSProperties;
        return <span key={i} className={`nr-spark s${i % 4}`} style={style} />;
      })}
    </div>
  );
}
