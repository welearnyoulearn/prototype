// Pause-aware game clock (GDD 10.5). Pure: the time source and frame scheduler are injected, so tests drive it.
export interface ClockDeps { now(): number; raf(cb: () => void): number; caf(id: number): void }
export interface GameClock {
  /** Un-paused game ms since start. */
  now(): number;
  /** Game ms at a past performance.now()-domain timestamp, e.g. PointerEvent.timeStamp. Never before the last resume. */
  clockAt(perfTs: number): number;
  /** Run fn when game time reaches now() + ms. Fires from the frame loop, so ≤ 1 frame late. Returns cancel. */
  after(ms: number, fn: () => void): () => void;
  setRunning(on: boolean): void;
  running(): boolean;
  dispose(): void;
}
export const MAX_STEP_MS = 100;   // a frame gap longer than this (WebView suspended without an event) counts as 100 ms

/** onFrame runs once per animation frame while the clock runs (after due timers): draw the fuse there. */
export function createGameClock(d: ClockDeps, onFrame?: (now: number) => void): GameClock {
  let acc = 0, last = d.now(), on = false, frame = 0, resumeAcc = 0, dead = false;
  let gapReal = 0, gapGame = 0;   // the latest advance: real ms elapsed, game ms counted for them (capped)
  const timers: { at: number; fn: () => void }[] = [];
  const advance = () => {
    const t = d.now(), dt = Math.max(0, t - last);
    if (dt > 0) { gapReal = dt; gapGame = on ? Math.min(dt, MAX_STEP_MS) : 0; acc += gapGame; }
    last = t;
  };
  const loop = () => {
    frame = 0; advance();
    while (on && timers.length && timers[0]!.at <= acc) timers.shift()!.fn();
    if (on) onFrame?.(acc);
    if (on && !dead && !frame) frame = d.raf(loop);
  };
  return {
    now: () => { advance(); return acc; },
    clockAt: (ts) => {
      advance();
      const back = Math.max(0, last - ts);
      // Inside a capped gap (a hitch), real time maps onto the few game ms counted for it: never before the gap's start.
      const at = back <= gapReal ? acc - gapGame + Math.min(gapGame, gapReal - back) : acc - gapGame - (back - gapReal);
      return Math.max(resumeAcc, at);
    },
    after(ms, fn) {
      advance();
      const t = { at: acc + Math.max(0, ms), fn };
      const i = timers.findIndex((x) => x.at > t.at);
      timers.splice(i < 0 ? timers.length : i, 0, t);
      return () => { const k = timers.indexOf(t); if (k >= 0) timers.splice(k, 1); };
    },
    setRunning(next) {
      if (dead || next === on) return;
      advance(); on = next;
      if (on) { resumeAcc = acc; last = d.now(); if (!frame) frame = d.raf(loop); }
      else if (frame) { d.caf(frame); frame = 0; }
    },
    running: () => on,
    dispose() { dead = true; on = false; if (frame) d.caf(frame); frame = 0; timers.length = 0; },
  };
}
