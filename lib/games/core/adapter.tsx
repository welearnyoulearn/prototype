'use client'
import { useCallback, useMemo, type ComponentType } from 'react'
import { gameTranslator, type GameStringBundle } from './i18n'
import { I18nProvider } from './i18n/react'
import type { GameProps, HudState, WlylGameProps } from './types'

/**
 * Wraps a game copied from brain-arcade (which takes core's GameProps) as a WLYL game: adds its English translator
 * and a classic/daily run, and fills the HUD label with the game's `scoreLabel`.
 */
export function fromArcade(Game: ComponentType<GameProps>, strings: GameStringBundle): ComponentType<WlylGameProps> {
  const t = gameTranslator(strings)
  function ArcadeGame(props: WlylGameProps) {
    const { setHud, mode } = props
    const run = useMemo(() => ({ kind: mode, rules: mode, levelTry: 0, assist: false }), [mode])
    const labelledHud = useCallback((h: HudState) => setHud({ label: t('scoreLabel'), ...h }), [setHud])
    return (
      <I18nProvider t={t}>
        <Game {...props} setHud={labelledHud} t={t} run={run} practice={false} />
      </I18nProvider>
    )
  }
  return ArcadeGame
}
