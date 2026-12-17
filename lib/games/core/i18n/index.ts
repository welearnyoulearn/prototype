import { en as coreEn } from './en'
import { createTranslator, type Dict, type Message, type Translator } from './translate'
import type { Locale } from './locales'

export * from './locales'
export * from './format'
export { createTranslator, interpolate, renderMessage, selectPlural, type Dict, type Message, type PluralMessage, type Translator, type Vars } from './translate'

/** A game's strings. `tagline`, `howTo` and `scoreLabel` are required; add any keys the component uses with `t()`. */
export interface GameStrings {
  tagline: string
  howTo: readonly string[]
  scoreLabel: string
  [key: string]: Message | readonly string[]
}

/** English only. */
export type GameStringBundle = { en: GameStrings }

/** Translator for one game: the game's strings first, then the shared core strings, then the key itself. */
export function gameTranslator(strings?: GameStringBundle, locale: Locale = 'en'): Translator {
  return createTranslator(locale, [strings?.en as Dict | undefined, coreEn])
}
