'use client'

import { useState } from 'react'
import { Sticker, type StickerName, type StickerSize } from './stickers'

/** A sticker that plays when it is touched. Only for fun, so it is hidden from screen readers and the keyboard. */
export default function PlaySticker({ name, move = 'hop', size, tilt, className = '', inline = false }: {
  name: StickerName; move?: 'hop' | 'fly' | 'wave'; size?: StickerSize; tilt?: number; className?: string; inline?: boolean
}) {
  const [plays, setPlays] = useState(0)
  return (
    <span aria-hidden="true" onClick={() => setPlays(n => n + 1)} className={`sb-play ${className}`} data-testid={`sticker-play-${name}`}>
      <span key={plays} className="sb-play-move" data-move={plays > 0 ? move : undefined}>
        <Sticker name={name} size={size} tilt={tilt} className={inline ? 'sb-sticker-inline' : ''} />
      </span>
    </span>
  )
}
