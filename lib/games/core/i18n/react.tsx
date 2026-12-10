'use client'
import { createContext, useContext, type ReactNode } from 'react'
import { gameTranslator } from './index'
import type { Translator } from './translate'

const I18nContext = createContext<Translator>(gameTranslator())

export function I18nProvider({ t, children }: { t: Translator; children: ReactNode }) {
  return <I18nContext.Provider value={t}>{children}</I18nContext.Provider>
}

/** Translator for the current game: game strings first, then core strings. */
export function useT(): Translator {
  return useContext(I18nContext)
}
