import { useCallback, useLayoutEffect, useRef } from 'react';
import { createGameClock, type ClockDeps, type GameClock } from './clock';

/** Tiles fade back in after a pause; the clock restarts only after this many real ms. */
export const RESUME_FADE_MS = 200;

/** Tests swap `.current` for a fake before rendering. */
export const clockDeps: { current: ClockDeps } = {
  current: {
    now: () => performance.now(),
    raf: (cb) => requestAnimationFrame(cb),
    caf: (id) => cancelAnimationFrame(id),
  },
};

/**
 * One game clock per mount (StrictMode-safe: created in the effect, disposed in its cleanup).
 * Freezes synchronously on `paused` or `document.hidden`; a re-pause cancels a pending resume.
 * Call it before the component's own mount effect so the clock exists when the run starts.
 */
export function useGameClock(paused: boolean, onFrame: (now: number) => void) {
  const clockRef = useRef<GameClock | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const frameRef = useRef(onFrame);
  frameRef.current = onFrame;
  const resumeRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sync = useCallback(() => {
    const c = clockRef.current;
    if (!c) return;
    if (pausedRef.current || document.hidden) {
      if (resumeRef.current) {
        clearTimeout(resumeRef.current);
        resumeRef.current = null;
      }
      c.setRunning(false);
      return;
    }
    if (c.running() || resumeRef.current) return;
    resumeRef.current = setTimeout(() => {
      resumeRef.current = null;
      if (!pausedRef.current && !document.hidden) c.setRunning(true);
    }, RESUME_FADE_MS);
  }, []);

  useLayoutEffect(() => {
    const c = createGameClock(clockDeps.current, (now) => frameRef.current(now));
    clockRef.current = c;
    if (!pausedRef.current && !document.hidden) c.setRunning(true); // the first start has no fade
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      if (resumeRef.current) clearTimeout(resumeRef.current);
      resumeRef.current = null;
      c.dispose();
      clockRef.current = null;
    };
  }, [sync]);
  useLayoutEffect(sync, [paused, sync]);
  return clockRef;
}
