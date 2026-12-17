/**
 * Small-step difficulty for Endless (classic) rounds: the value at round `n` (1-based) is `base + per × (n − 1)`,
 * clamped at `cap`. `per` may be negative (a shrinking time limit); `cap` is then the floor.
 * `rampedParam(1200, -40, 600, n)` → 1200 ms on round 1, 1160 on round 2 … never below 600.
 */
export function rampedParam(base: number, per: number, cap: number, n: number): number {
  const v = base + per * Math.max(0, n - 1)
  return per >= 0 ? Math.min(cap, v) : Math.max(cap, v)
}
