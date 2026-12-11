import { DEFAULT_LOCALE, type Locale } from './locales';

/**
 * Locale-aware number/time formatting via Intl. Digits are always Latin (0-9) — also in Arabic and Hindi —
 * so scores render in the Fredoka number font and look the same on every leaderboard.
 */

let current: Locale = DEFAULT_LOCALE;

/** The active UI locale (set by the shell's I18nProvider). Used as the default by the formatters. */
export function currentLocale(): Locale {
  return current;
}

export function setCurrentLocale(locale: Locale): void {
  current = locale;
}

const cache = new Map<string, Intl.NumberFormat>();

function nf(locale: Locale, opts: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(opts)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { numberingSystem: 'latn', ...opts });
    cache.set(key, f);
  }
  return f;
}

/** 1234 → "1,234" (en) · "1.234" (de) · "1 234" (fr/ru). */
export function formatNumber(n: number, locale: Locale = current): string {
  return nf(locale, { maximumFractionDigits: 2 }).format(n);
}

/** Fixed decimals, e.g. timers: formatDecimal(4.5, 1, 'de') → "4,5". */
export function formatDecimal(n: number, digits: number, locale: Locale = current): string {
  return nf(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

function unit(n: number, u: 'hour' | 'minute' | 'second', locale: Locale): string {
  return nf(locale, { style: 'unit', unit: u, unitDisplay: 'short', maximumFractionDigits: 0 }).format(n);
}

/** Human duration: "45 sec", "2 min 5 sec", "1 hr 3 min" (localized units). */
export function formatDuration(ms: number, locale: Locale = current): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${unit(h, 'hour', locale)} ${unit(m, 'minute', locale)}` : unit(h, 'hour', locale);
  if (m > 0) return s > 0 ? `${unit(m, 'minute', locale)} ${unit(s, 'second', locale)}` : unit(m, 'minute', locale);
  return unit(s, 'second', locale);
}

/** Clock-style countdown "h:mm:ss" with Latin digits, e.g. time until the next daily. */
export function formatCountdown(ms: number, locale: Locale = current): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = nf(locale, { minimumIntegerDigits: 2, useGrouping: false });
  const h = nf(locale, { useGrouping: false }).format(Math.floor(total / 3600));
  return `${h}:${two.format(Math.floor((total % 3600) / 60))}:${two.format(total % 60)}`;
}
