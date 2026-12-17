/**
 * Game-time scheduler (GDD §9.5). Time only moves when `tick(dt)` is called, so pausing is simply "don't tick":
 * a peek, mismatch hold or celebration resumes with exactly its remaining time. No setTimeout anywhere.
 */
export interface Scheduler {
  /** Current game time (ms). */
  readonly now: number;
  /** Run `fn` once game time has advanced by `delayMs`. Returns an id for `cancel`. */
  at(delayMs: number, fn: () => void): number;
  cancel(id: number | null | undefined): void;
  clear(): void;
  /** Advance game time and run every callback that became due, in due-time order. */
  tick(dtMs: number): void;
}

interface Job {
  id: number;
  due: number;
  fn: () => void;
}

export function createScheduler(): Scheduler {
  let now = 0;
  let nextId = 1;
  let jobs: Job[] = [];
  return {
    get now() {
      return now;
    },
    at(delayMs, fn) {
      const id = nextId++;
      jobs.push({ id, due: now + Math.max(0, delayMs), fn });
      return id;
    },
    cancel(id) {
      if (id != null) jobs = jobs.filter((j) => j.id !== id);
    },
    clear() {
      jobs = [];
    },
    tick(dtMs) {
      const target = now + Math.max(0, dtMs);
      // Callbacks may schedule or cancel others. While one runs, `now` is its due time, so follow-ups are
      // anchored to when it was due (not to the frame that noticed it) and chains never drift.
      for (;;) {
        let pick: Job | null = null;
        for (const j of jobs) if (j.due <= target && (!pick || j.due < pick.due || (j.due === pick.due && j.id < pick.id))) pick = j;
        if (!pick) break;
        const id = pick.id;
        jobs = jobs.filter((j) => j.id !== id);
        now = Math.max(now, pick.due);
        pick.fn();
      }
      now = target;
    },
  };
}
