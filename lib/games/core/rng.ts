/** mulberry32: tiny, fast, good-enough seeded PRNG. Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash. Stable across platforms and JS engines. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** YYYY-MM-DD in the device's local time. */
export function localDateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Seed for a game's daily challenge on a local date key. Same for every player on that date. */
export function dailySeed(gameId: string, dateKey: string): number {
  return hashString(`${gameId}|daily|${dateKey}`);
}

/** A fresh random seed for classic mode. */
export function randomSeed(): number {
  return (Math.random() * 4294967296) >>> 0;
}

function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000);
}

/** Whole calendar days from date key `a` to `b` (b - a). Immune to DST because keys are calendar dates. */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

/** Daily #1 is this local date (shared by every game, matches number-recall's DAILY_EPOCH). */
export const DAILY_EPOCH = '2026-11-01';

/** "Echo #42": 1 on DAILY_EPOCH, +1 per day (never below 1). */
export function dailyNumber(dateKey: string): number {
  return Math.max(1, daysBetween(DAILY_EPOCH, dateKey) + 1);
}

/** Milliseconds until the next local midnight. */
export function msUntilNextLocalDay(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next.getTime() - now.getTime());
}

/** Integer in [min, max], inclusive. */
export function int(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pick<T>(rng: () => number, arr: readonly T[]): T {
  if (arr.length === 0) throw new Error('pick() from empty array');
  return arr[Math.floor(rng() * arr.length)] as T;
}

/** Fisher–Yates; returns a new array, input untouched. */
export function shuffle<T>(rng: () => number, arr: readonly T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}
