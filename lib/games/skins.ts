// The two looks a game page can wear. `web`: the student portal's sticker style (app/student-ui.css --sb-* tokens).
// `app`: the Student app palette (wlyl-student-mobile src/global.css), picked with ?skin=app inside its WebView.
import { resolveTheme } from './core/theme'

export type GameSkinKey = 'web' | 'app'

export interface GameSkin {
  bg: string
  surface: string
  primary: string
  onPrimary: string
  accent: string
  onAccent: string
  text: string
  textMuted: string
  success: string
  danger: string
  radius: string
  shadow: string
  border: string
}

export const GAME_SKINS: Record<GameSkinKey, GameSkin> = {
  web: {
    bg: '#faf5e8',        // --sb-cream
    surface: '#fffdf7',   // --sb-paper
    primary: '#1b1611',   // --sb-ink
    onPrimary: '#fffdf7',
    accent: '#ffd23f',    // --sb-yellow
    onAccent: '#1b1611',
    text: '#1b1611',
    textMuted: '#6b604f', // --sb-muted
    success: '#1d7a46',
    danger: '#c8352a',
    radius: '22px',       // --sb-radius
    shadow: '4px 4px 0 #1b1611',
    border: '2.5px solid #1b1611',
  },
  app: {
    bg: '#fbf6ec',
    surface: '#ffffff',
    primary: '#5b3fa0',
    onPrimary: '#ffffff',
    accent: '#f5a623',    // sun
    onAccent: '#2a1a00',  // on-sun
    text: '#1a1430',
    textMuted: '#5d5675',
    success: '#0f7a57',
    danger: '#f2665a',    // coral
    radius: '20px',
    shadow: '0 1px 2px rgb(40 24 90 / 0.05), 0 6px 18px rgb(40 24 90 / 0.06)',
    border: '0 solid transparent',
  },
}

export function gameSkin(key: string | null | undefined): GameSkin {
  return key === 'app' ? GAME_SKINS.app : GAME_SKINS.web
}

/** CSS custom properties for the `.wlyl-game` root: the skin plus core's resolved text colours (contrast-safe). */
export function skinCssVars(s: GameSkin): Record<string, string> {
  const r = resolveTheme(s)
  return {
    '--game-bg': s.bg,
    '--game-surface': s.surface,
    '--game-primary': s.primary,
    '--game-on-primary': s.onPrimary,
    '--game-accent': s.accent,
    '--game-text': s.text,
    '--game-text-muted': r.textMuted,
    '--game-success': s.success,
    '--game-danger': s.danger,
    '--game-radius': s.radius,
    '--game-shadow': s.shadow,
    '--game-border': s.border,
    '--on-accent': s.onAccent,
    '--on-danger': r.onDanger,
    '--primary-text': r.primaryText,
    '--accent-text': r.accentText,
    '--danger-text': r.dangerText,
    '--success-text': r.successText,
  }
}
