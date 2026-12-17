import test from 'node:test'
import assert from 'node:assert/strict'
import { contrastRatio, resolveTheme } from './core/theme'
import { GAME_SKINS } from './skins'

for (const [key, s] of Object.entries(GAME_SKINS)) {
  test(`${key} skin: body text reaches 4.5:1`, () => {
    const muted = resolveTheme(s).textMuted
    for (const [fg, bg] of [[s.text, s.bg], [s.text, s.surface], [muted, s.bg], [muted, s.surface], [s.onPrimary, s.primary], [s.onAccent, s.accent]]) {
      assert.ok(contrastRatio(fg, bg) >= 4.5, `${fg} on ${bg} is ${contrastRatio(fg, bg).toFixed(2)}:1`)
    }
  })
}
