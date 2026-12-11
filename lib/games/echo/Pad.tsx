import { memo, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { GlyphIcon, HandIcon } from './glyphs';
import { PADS } from './palette';

export interface PadHandlers {
  ref: (pad: number, el: HTMLDivElement | null) => void;
  down: (pad: number, e: PointerEvent<HTMLDivElement>) => void;
  up: (pad: number) => void;
  click: (pad: number) => void;
  key: (pad: number, e: KeyboardEvent<HTMLDivElement>) => void;
}

/**
 * One pad: base (idle colour + glyph), gloss + idle sheen, glow, lit overlay (lit tint + ring + dark glyph), the hollow
 * ghost-note ring and a dim overlay.
 * Lit / pressed / dip / reveal states are toggled with classList by Echo.tsx, never through React state.
 */
export const Pad = memo(function Pad({
  pad,
  label,
  disabled,
  coachHand,
  popIn,
  blocked = false,
  h,
}: {
  pad: number;
  label: string;
  disabled: boolean;
  coachHand: boolean;
  popIn: boolean;
  /** Duet: this pad can't be written now (dimmed, striped, ignored). */
  blocked?: boolean;
  h: PadHandlers;
}) {
  const c = PADS[pad]!;
  const style = {
    '--idle': c.idle,
    '--lit': c.lit,
    '--gi': c.idleGlyph,
    '--gl': c.litGlyph,
    '--ring': `${c.ring}px`,
    '--i': pad,
  } as CSSProperties;
  return (
    <div
      ref={(el) => h.ref(pad, el)}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-disabled={disabled}
      data-pad={pad}
      className={`echo-pad${popIn ? ' pop' : ''}${blocked ? ' blocked' : ''}`}
      style={style}
      onPointerDown={(e) => h.down(pad, e)}
      onPointerUp={() => h.up(pad)}
      onPointerCancel={() => h.up(pad)}
      onPointerLeave={() => h.up(pad)}
      onClick={() => h.click(pad)}
      onKeyDown={(e) => h.key(pad, e)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="echo-pad__inner">
        <div className="echo-pad__glow" />
        <div className="echo-pad__base">
          <GlyphIcon glyph={c.glyph} className="echo-glyph" />
        </div>
        <div className="echo-pad__gloss" />
        <div className="echo-pad__sheen" />
        <div className="echo-pad__lit">
          <GlyphIcon glyph={c.glyph} className="echo-glyph" />
        </div>
        <div className="echo-pad__hollow" />
        <div className="echo-pad__dim" />
        <div className="echo-pad__ripples" />
      </div>
      {coachHand && <HandIcon className="echo-coach-hand" />}
    </div>
  );
});
