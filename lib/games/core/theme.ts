// Pure colour maths (WCAG 2.x contrast), copied from brain-arcade core. lib/games/skins.ts checks every skin with it.
// Every colour the shell puts text on, or uses as text, goes through here (WCAG 2.x contrast).

/** Structural copy of GameTheme (types.ts) so this file stays import-free. */
export interface ThemeColors {
  bg: string;
  surface: string;
  primary: string;
  accent: string;
  text: string;
  textMuted: string;
  success: string;
  danger: string;
  onPrimary?: string;
  onAccent?: string;
}

/** Minimum contrast for any text the shell draws (WCAG large / bold text, UI components). */
export const MIN_CONTRAST = 3;
export const NEAR_WHITE = '#FFFFFF';

function rgb(hex: string): [number, number, number] | null {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG relative luminance, 0 (black) .. 1 (white). Unparseable colours count as white. */
export function luminance(hex: string): number {
  const c = rgb(hex);
  if (!c) return 1;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 .. 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Text colour for a filled background: near-white when it reaches 3:1, else whichever of white / dark text reads better. */
export function readableOn(background: string, darkText: string): string {
  const white = contrastRatio(NEAR_WHITE, background);
  if (white >= MIN_CONTRAST) return NEAR_WHITE;
  return contrastRatio(darkText, background) > white ? darkText : NEAR_WHITE;
}

/** `color` when it reaches 3:1 on every background it sits on, else `fallback` (the theme's text colour). */
export function textOr(color: string, backgrounds: string[], fallback: string): string {
  return backgrounds.every((b) => contrastRatio(color, b) >= MIN_CONTRAST) ? color : fallback;
}

export interface ResolvedTheme {
  /** Text on a primary fill (buttons, level badge). */
  onPrimary: string;
  /** Text on an accent fill (daily pill, LEVEL UP badge). */
  onAccent: string;
  /** Text on a danger fill (destructive buttons). */
  onDanger: string;
  /** Colours used AS text on bg / surface — each is the theme colour if readable, else `text`. */
  primaryText: string;
  accentText: string;
  dangerText: string;
  successText: string;
  textMuted: string;
}

export function resolveTheme(t: ThemeColors): ResolvedTheme {
  const page = [t.bg, t.surface];
  return {
    onPrimary: t.onPrimary ?? readableOn(t.primary, t.text),
    onAccent: t.onAccent ?? readableOn(t.accent, t.text),
    onDanger: readableOn(t.danger, t.text),
    primaryText: textOr(t.primary, page, t.text),
    accentText: textOr(t.accent, page, t.text),
    // Low timer / done tick: drawn on surface only.
    dangerText: textOr(t.danger, [t.surface], t.text),
    successText: textOr(t.success, [t.surface], t.text),
    textMuted: textOr(t.textMuted, page, t.text),
  };
}

/** CSS custom properties for the app root: the raw palette plus the resolved text colours. */
export function themeCssVars(t: ThemeColors): Record<string, string> {
  const r = resolveTheme(t);
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(t)) if (typeof v === 'string') vars[`--${k}`] = v;
  vars['--textMuted'] = r.textMuted;
  vars['--on-primary'] = r.onPrimary;
  vars['--on-accent'] = r.onAccent;
  vars['--on-danger'] = r.onDanger;
  vars['--primary-text'] = r.primaryText;
  vars['--accent-text'] = r.accentText;
  vars['--danger-text'] = r.dangerText;
  vars['--success-text'] = r.successText;
  return vars;
}

export interface ContrastCheck {
  pair: string;
  fg: string;
  bg: string;
  /** Contrast of what the shell renders (after fallbacks). */
  ratio: number;
  ok: boolean;
  /** The colour the theme asked for (white for fills without an override) and its contrast. */
  wanted: string;
  rawRatio: number;
  /** The theme's own colour didn't reach 3:1 here, so the shell substituted `fg`. */
  fallback: boolean;
}

/** Every text/background pair the shell actually renders, after resolution. Used by lib/games/skins.test.ts. */
export function themeContrastChecks(t: ThemeColors): ContrastCheck[] {
  const r = resolveTheme(t);
  const check = (pair: string, fg: string, bg: string, wanted = fg): ContrastCheck => {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const ratio = r2(contrastRatio(fg, bg));
    return {
      pair, fg, bg, ratio, ok: ratio >= MIN_CONTRAST,
      wanted, rawRatio: r2(contrastRatio(wanted, bg)), fallback: fg.toLowerCase() !== wanted.toLowerCase(),
    };
  };
  return [
    check('text on bg', t.text, t.bg),
    check('text on surface', t.text, t.surface),
    check('textMuted on bg', r.textMuted, t.bg, t.textMuted),
    check('textMuted on surface', r.textMuted, t.surface, t.textMuted),
    check('onPrimary on primary', r.onPrimary, t.primary, t.onPrimary ?? NEAR_WHITE),
    check('onAccent on accent', r.onAccent, t.accent, t.onAccent ?? NEAR_WHITE),
    check('onDanger on danger', r.onDanger, t.danger, NEAR_WHITE),
    check('primary as text on bg', r.primaryText, t.bg, t.primary),
    check('primary as text on surface', r.primaryText, t.surface, t.primary),
    check('accent as text on bg', r.accentText, t.bg, t.accent),
    check('accent as text on surface', r.accentText, t.surface, t.accent),
    check('danger as text on surface', r.dangerText, t.surface, t.danger),
    check('success as text on surface', r.successText, t.surface, t.success),
  ];
}
