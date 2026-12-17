/** Pad colours (GDD Appendix B). Lit = a lightness change, and every glyph keeps ≥ 3:1 in both states (tested). */

export type Glyph = 'circle' | 'triangle' | 'square' | 'diamond' | 'star' | 'plus';

export interface PadColors {
  /** string-key suffix: 'color.<name>' */
  name: 'blue' | 'orange' | 'green' | 'pink' | 'yellow' | 'sky';
  glyph: Glyph;
  idle: string;
  lit: string;
  idleGlyph: string;
  litGlyph: string;
  /** white inner ring when lit, px */
  ring: number;
}

export const PADS: readonly PadColors[] = [
  { name: 'blue', glyph: 'circle', idle: '#1C7ED6', lit: '#A5D8FF', idleGlyph: '#FFFFFF', litGlyph: '#1864AB', ring: 4 },
  { name: 'orange', glyph: 'triangle', idle: '#E8590C', lit: '#FFC9A3', idleGlyph: '#FFFFFF', litGlyph: '#B23B05', ring: 4 },
  { name: 'green', glyph: 'square', idle: '#0CA678', lit: '#96F2D7', idleGlyph: '#FFFFFF', litGlyph: '#087F5B', ring: 4 },
  { name: 'pink', glyph: 'diamond', idle: '#D6336C', lit: '#FFC2D9', idleGlyph: '#FFFFFF', litGlyph: '#A61E4D', ring: 4 },
  { name: 'yellow', glyph: 'star', idle: '#F59F00', lit: '#FFF9DB', idleGlyph: '#4D3800', litGlyph: '#7A5600', ring: 6 },
  { name: 'sky', glyph: 'plus', idle: '#1098AD', lit: '#C5F6FA', idleGlyph: '#FFFFFF', litGlyph: '#0B7285', ring: 6 },
];

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.x relative luminance of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
