import type { Glyph } from './palette';

/** The six pad glyphs (24×24, filled with currentColor). Each pad keeps its glyph in every state. */
export function GlyphIcon({ glyph, className }: { glyph: Glyph; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
      {glyph === 'circle' && <circle cx="12" cy="12" r="8.5" />}
      {glyph === 'triangle' && <path d="M12 3.2 21.4 19.6H2.6Z" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />}
      {glyph === 'square' && <rect x="4" y="4" width="16" height="16" rx="2.5" />}
      {glyph === 'diamond' && <path d="M12 1.8 22.2 12 12 22.2 1.8 12Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />}
      {glyph === 'star' && (
        <path
          d="m12 2.2 2.95 6.1 6.7.85-4.9 4.65 1.25 6.65L12 17.2l-5.99 3.25 1.25-6.65-4.9-4.65 6.7-.85Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      )}
      {glyph === 'plus' && <path d="M9 2.5h6v6.5h6.5v6H15v6.5H9V15H2.5V9H9Z" />}
    </svg>
  );
}

type P = { className?: string };

export const EyeIcon = ({ className }: P) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Z" fill="currentColor" opacity=".22" />
    <path d="M12 5C6.5 5 2.7 9.2 1.5 12c1.2 2.8 5 7 10.5 7s9.3-4.2 10.5-7C21.3 9.2 17.5 5 12 5Z" fill="none" stroke="currentColor" strokeWidth="2" />
    <circle cx="12" cy="12" r="3.6" fill="currentColor" />
  </svg>
);

export const HandIcon = ({ className }: P) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
    <path d="M9.2 2.5c-1 0-1.8.8-1.8 1.8v8.9l-1.1-1.3a1.9 1.9 0 0 0-2.7-.2 1.9 1.9 0 0 0-.3 2.5l3.6 5.3A5.6 5.6 0 0 0 11.5 22h2.6a5.5 5.5 0 0 0 5.5-5.5v-5.2c0-1-.8-1.8-1.8-1.8-.4 0-.8.1-1.1.4a1.8 1.8 0 0 0-2.7-.9 1.8 1.8 0 0 0-2.9-.8V4.3c0-1-.8-1.8-1.9-1.8Z" />
  </svg>
);

export const LockIcon = ({ className }: P) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
    <path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3Z" />
  </svg>
);

export const ClockIcon = ({ className }: P) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.4" />
    <path d="M12 7v5.5l3.5 2" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

export const RetryIcon = ({ className }: P) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M4 3.5v4.8h4.8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const SparkIcon = ({ className }: P) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
    <path d="M12 2c.6 4.6 2.9 7.2 8 8-5.1.8-7.4 3.4-8 8-.6-4.6-2.9-7.2-8-8 5.1-.8 7.4-3.4 8-8Z" />
    <path d="M19 15c.3 2 1.2 3 3 3.3-1.8.3-2.7 1.3-3 3.2-.3-1.9-1.2-2.9-3-3.2 1.8-.3 2.7-1.3 3-3.3Z" />
  </svg>
);

export const NoteIcon = ({ className }: P) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
    <path d="M10 3.5 20 2v13.2a3.2 3.2 0 1 1-2-3V6.4l-6 .9v9.9a3.2 3.2 0 1 1-2-3Z" />
  </svg>
);

export const MedalBadge = ({ className, color }: P & { color: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M7 1.5h4l2 6.5H9Z M17 1.5h-4l-2 6.5h4Z" fill="currentColor" opacity=".55" />
    <circle cx="12" cy="15" r="7.5" fill={color} />
    <circle cx="12" cy="15" r="4.6" fill="none" stroke="#ffffff" strokeWidth="1.6" opacity=".8" />
  </svg>
);

/** Twist badges (level runs): Backwards, Ghost notes, Duet, Mirror. */
export const TwistIcon = ({ twist, className }: P & { twist: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    {twist === 'reverse' && (
      <>
        <path d="M20 12H5" />
        <path d="m10 6-6 6 6 6" />
      </>
    )}
    {twist === 'ghost' && <circle cx="12" cy="12" r="8" strokeDasharray="3.2 3" />}
    {twist === 'duet' && (
      <>
        <path d="M8 4v11" />
        <circle cx="6" cy="16.5" r="2.6" fill="currentColor" stroke="none" />
        <path d="M16 9v8M12 13h8" />
      </>
    )}
    {twist === 'mirror' && (
      <>
        <path d="M12 3v18" strokeDasharray="2.5 2.5" />
        <path d="m7 8-4 4 4 4M17 8l4 4-4 4" />
      </>
    )}
  </svg>
);
