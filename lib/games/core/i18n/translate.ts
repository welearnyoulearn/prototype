import { formatNumber } from './format';
import type { Locale } from './locales';

/** Plural forms, picked with Intl.PluralRules from `vars.count`. `other` is required. */
export interface PluralMessage {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

/** A string with optional `{var}` placeholders, or plural forms. */
export type Message = string | PluralMessage;

export type Vars = Record<string, string | number>;

/** A dictionary of messages. Values that are arrays (e.g. game `howTo`) are read with `t.list`. */
export type Dict = Readonly<Record<string, Message | readonly string[] | undefined>>;

export interface Translator {
  /** Translate `key`; `{name}` placeholders are filled from `vars` (numbers are locale-formatted). */
  (key: string, vars?: Vars): string;
  /** A string-list entry (e.g. a game's `howTo`), [] if missing. */
  list(key: string): string[];
  /** True if some dictionary has the key. */
  has(key: string): boolean;
  readonly locale: Locale;
  readonly dir: 'ltr' | 'rtl';
}

const pluralCache = new Map<Locale, Intl.PluralRules>();
function pluralRules(locale: Locale): Intl.PluralRules {
  let r = pluralCache.get(locale);
  if (!r) {
    r = new Intl.PluralRules(locale);
    pluralCache.set(locale, r);
  }
  return r;
}

export function selectPlural(msg: PluralMessage, count: number, locale: Locale): string {
  if (count === 0 && msg.zero != null) return msg.zero;
  const cat = pluralRules(locale).select(count) as keyof PluralMessage;
  return msg[cat] ?? msg.other;
}

/** Fill `{name}` placeholders. Unknown placeholders are left as-is so mistakes are visible. */
export function interpolate(template: string, vars: Vars | undefined, locale: Locale): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => {
    const v = vars[name];
    if (v == null) return m;
    return typeof v === 'number' ? formatNumber(v, locale) : v;
  });
}

export function renderMessage(msg: Message, vars: Vars | undefined, locale: Locale): string {
  const template = typeof msg === 'string' ? msg : selectPlural(msg, Number(vars?.count ?? 0), locale);
  return interpolate(template, vars, locale);
}

function isMessage(v: unknown): v is Message {
  return typeof v === 'string' || (!!v && typeof v === 'object' && !Array.isArray(v) && 'other' in v);
}

/**
 * Build a translator that looks keys up in `layers` in order (first hit wins), then returns the key itself.
 * The shell uses: [game[locale], core[locale], game.en, core.en].
 */
export function createTranslator(locale: Locale, layers: (Dict | undefined)[], dir: 'ltr' | 'rtl' = 'ltr'): Translator {
  const dicts = layers.filter((d): d is Dict => d != null);
  const lookup = (key: string): Message | readonly string[] | undefined => {
    for (const d of dicts) {
      const v = d[key];
      if (v != null && v !== '') return v; // an empty translation counts as missing
    }
    return undefined;
  };
  const t = ((key: string, vars?: Vars) => {
    const v = lookup(key);
    return isMessage(v) ? renderMessage(v, vars, locale) : key;
  }) as Translator;
  t.list = (key) => {
    const v = lookup(key);
    return Array.isArray(v) ? [...(v as readonly string[])] : [];
  };
  t.has = (key) => lookup(key) != null;
  Object.defineProperty(t, 'locale', { value: locale });
  Object.defineProperty(t, 'dir', { value: dir });
  return t;
}

/** Placeholder names used in a message (all plural forms). */
export function placeholders(msg: Message | readonly string[]): string[] {
  const texts = typeof msg === 'string' ? [msg] : Array.isArray(msg) ? (msg as string[]) : Object.values(msg as PluralMessage);
  const out = new Set<string>();
  for (const s of texts) for (const m of String(s).matchAll(/\{(\w+)\}/g)) if (m[1]) out.add(m[1]);
  return [...out].sort();
}
