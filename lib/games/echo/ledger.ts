/**
 * Echo's own small persisted record (`arcade:echo:echo-ledger`), plus a read of the shell's progress to tell a
 * daily Practice run apart from the counted one (GameProps has no `practice` flag yet).
 *
 * The GDD's daily-integrity checkpoint flow is NOT here: core now uses the daily attempt the moment the run
 * mounts, hides Restart in a counted daily and records the last HUD score on Quit or app kill (GDD 13, C4).
 */

export interface EchoLedger {
  v: 1;
  /** How many times the pad-unlock intro has played, ever (full intro for the first 3). */
  unlockIntros: number;
}

export const LEDGER_KEY = 'echo-ledger';

export function emptyLedger(): EchoLedger {
  return { v: 1, unlockIntros: 0 };
}

/** Bad or missing data → the empty ledger. */
export function normalizeLedger(raw: unknown): EchoLedger {
  if (!raw || typeof raw !== 'object') return emptyLedger();
  const n = Number((raw as { unlockIntros?: unknown }).unlockIntros);
  return { v: 1, unlockIntros: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 };
}

export function recordUnlockIntro(l: EchoLedger): EchoLedger {
  return { ...l, unlockIntros: l.unlockIntros + 1 };
}
