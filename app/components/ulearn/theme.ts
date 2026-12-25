// Ulearn palette — now the WLYL tokens (app/tokens.css), so the
// syllabus screens follow the portal they are shown in. Screens style with
// inline values, so these are CSS variables rather than Tailwind classes.

export const INK = 'var(--foreground)'
export const TEAL = 'var(--primary)'
export const GOLD = 'var(--warning)'
export const CREAM = 'var(--muted)'
export const CORAL = 'var(--destructive)'
export const GREEN = 'var(--success)'
export const PURPLE = 'var(--muted-foreground)'

// Neutral borders / surfaces used throughout the prototype cards.
export const BORDER = 'var(--border)'
export const SURFACE = 'var(--muted)'

// Per-role accent, matching the prototype's role switcher.
export const ROLE_COLOR = {
  platform: TEAL,
  school: TEAL,
  teacher: TEAL,
  student: GREEN,
  parent: TEAL,
} as const

export type UlearnRole = keyof typeof ROLE_COLOR

// Status pill colours (taught / unlocked / locked).
export const STATUS_STYLE = {
  taught: { bg: 'var(--success-soft)', fg: 'var(--success)', label: 'Taught' },
  unlocked: { bg: 'var(--warning-soft)', fg: 'var(--warning)', label: 'Unlocked' },
  locked: { bg: 'var(--muted)', fg: 'var(--muted-foreground)', label: 'Locked' },
} as const

export type TopicStatus = keyof typeof STATUS_STYLE
