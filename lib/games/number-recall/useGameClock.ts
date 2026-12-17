import { useEffect, useMemo, useRef } from 'react';

export interface GameClock {
  /** Unpaused game time in ms. */
  now(): number;
  /** Run `fn` after `ms` of unpaused game time (frozen while paused). */
  after(ms: number, fn: () => void): void;
  cancelAll(): void;
  /** The per-frame callback (one at a time). Runs only while not paused. */
  onFrame(fn: (t: number) => void): void;
}

/**
 * rAF game clock (GDD §10.1): advances only while not paused and the page is visible, with each frame's dt
 * clamped to 100 ms so a background gap never fires a burst of timers. Delayed cues use `after`.
 */
export function useGameClock(paused: boolean): GameClock {
  const t = useRef(0);
  const last = useRef<number | null>(null);
  const pausedRef = useRef(paused);
  const jobs = useRef<{ at: number; seq: number; fn: () => void }[]>([]);
  const seq = useRef(0);
  const frame = useRef<(t: number) => void>(() => {});

  useEffect(() => {
    pausedRef.current = paused;
    last.current = null; // resync on (un)pause
  }, [paused]);

  useEffect(() => {
    let raf = 0;
    const resync = () => {
      last.current = null;
    };
    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop);
      const prev = last.current;
      last.current = ts;
      if (prev === null || pausedRef.current || document.hidden) return;
      t.current += Math.min(Math.max(0, ts - prev), 100);
      const due = jobs.current.filter((j) => j.at <= t.current).sort((a, b) => a.at - b.at || a.seq - b.seq);
      if (due.length) jobs.current = jobs.current.filter((j) => j.at > t.current);
      due.forEach((j) => j.fn());
      frame.current(t.current);
    };
    document.addEventListener('visibilitychange', resync);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', resync);
      jobs.current = [];
    };
  }, []);

  return useMemo(
    () => ({
      now: () => t.current,
      after: (ms: number, fn: () => void) => {
        jobs.current.push({ at: t.current + ms, seq: seq.current++, fn });
      },
      cancelAll: () => {
        jobs.current = [];
      },
      onFrame: (fn: (t: number) => void) => {
        frame.current = fn;
      },
    }),
    [],
  );
}
