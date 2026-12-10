import { memo, type CSSProperties } from 'react';
import { Glyph, JokerFace, KeyFace, Padlock } from './glyphs';

export type CardView = 'down' | 'up' | 'matched';

export interface CardProps {
  index: number;
  glyph: number;
  view: CardView;
  selected: boolean;
  slip: boolean;
  w: number;
  h: number;
  glyphSize: number;
  /** Deal-in delay (ms). */
  deal: number;
  /** Time-up reveal delay (ms). */
  reveal: number;
  label: string;
  /** Levels: a key or joker face instead of a glyph. */
  face?: 'glyph' | 'key' | 'joker';
  /** Levels: a padlock on the back (Keys). */
  locked?: boolean;
  /** Levels: the padlock just dropped (the key pair was matched). */
  unlocking?: boolean;
  /** Levels: a coral ring (the cards a swap just moved). */
  ring?: boolean;
  /** Levels: bump to replay the "locked" wiggle. */
  wiggle?: number;
  /** Levels: the key cards glow during the demo's peek. */
  glow?: boolean;
}

const CHECK = 'M5 12.5 9.5 17 19 7.5';

/**
 * One card. Layers: button (deal-in) › pop (match pop + fade) › shake (slip shake, wiggle, press) › inner (rotateY
 * flip) › back / face. Each layer animates only transform or opacity, so a 6×6 board stays cheap on low-end
 * WebViews; the gloss, rim and shadows are static. The empty slot underneath shows once a matched card has faded.
 */
export const Card = memo(function Card({
  index,
  glyph,
  view,
  selected,
  slip,
  w,
  h,
  glyphSize,
  deal,
  reveal,
  label,
  face = 'glyph',
  locked = false,
  unlocking = false,
  ring = false,
  wiggle = 0,
  glow = false,
}: CardProps) {
  const matched = view === 'matched';
  const style = { width: w, height: h, '--deal': `${deal}ms`, '--rev': `${reveal}ms`, '--sheen': `${(index * 1370) % 7000}ms` } as CSSProperties;
  const cls = [
    'fp-card',
    view,
    selected && 'sel',
    slip && 'slip',
    locked && 'locked',
    ring && 'ring',
    glow && 'glow',
    face !== 'glyph' && `face-${face}`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={cls}
      data-index={index}
      data-g={face === 'glyph' ? glyph : face}
      aria-label={matched ? undefined : label}
      aria-hidden={matched || undefined}
      tabIndex={matched ? -1 : 0}
      style={style}
    >
      <span className="fp-slot" />
      <span className="fp-pop">
        <span className="fp-shake" key={wiggle} data-wiggle={wiggle > 0 || undefined}>
          <span className="fp-inner">
            <span className="fp-back">
              <span className="fp-sheen" />
              {(locked || unlocking) && (
                <span className={`fp-lock${unlocking ? ' drop' : ''}`}>
                  <Padlock size={Math.round(w * 0.42)} />
                </span>
              )}
            </span>
            <span className="fp-face">
              {face === 'key' ? <KeyFace size={glyphSize} /> : face === 'joker' ? <JokerFace size={glyphSize} /> : <Glyph g={glyph} size={glyphSize} />}
              {matched && (
                <svg className="fp-check" viewBox="0 0 24 24" aria-hidden="true">
                  <path d={CHECK} />
                </svg>
              )}
            </span>
          </span>
        </span>
      </span>
      {matched && <span className="fp-sparks" aria-hidden="true" />}
    </button>
  );
});
