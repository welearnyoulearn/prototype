'use client'

import Infi from './Infi'
import { OUTFITS } from './infiOutfits'
import { useWornOutfit, wear } from './outfitStore'
import { QUIZ_STICKERS } from './quizStickers'
import { Sticker } from './stickers'

/** Dress Infi: every badge already won brings an outfit, and the others show which badge to go for. */
export default function InfiWardrobe({ badges }: { badges: { type: string }[] }) {
  const worn = useWornOutfit()
  const won = (badge: string) => badges.some(b => b.type === badge)
  const count = OUTFITS.filter(o => won(o.badge)).length
  return (
    <div className="sb-card p-5" data-tone="violet" data-testid="infi-wardrobe">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="sb-display text-2xl">Infi’s wardrobe</h4>
        <p className="sb-hand">{count} of {OUTFITS.length} outfits</p>
      </div>
      <p className="mt-1 text-sm font-semibold">{count === 0 ? 'Win a badge and Infi gets something new to wear.' : 'Every badge brings an outfit. Tap one to dress Infi!'}</p>
      <ul className="sb-album">
        <li>
          <button type="button" className="sb-album-slot sb-outfit" data-got="true" data-tone="paper" aria-pressed={worn === null} onClick={() => wear(null)} data-testid="outfit-none">
            <Infi size={96} mood={worn === null ? 'happy' : 'idle'} outfit={null} /><strong>Just Infi</strong><span>{worn === null ? 'Wearing now' : 'Tap to wear'}</span>
          </button>
        </li>
        {OUTFITS.map(o => {
          const sticker = QUIZ_STICKERS.find(s => s.type === o.badge)
          const on = worn === o.key
          return (
            <li key={o.key}>
              {won(o.badge) ? (
                <button type="button" className="sb-album-slot sb-outfit" data-got="true" data-tone={sticker?.tone} aria-pressed={on} onClick={() => wear(o.key)} data-testid={`outfit-${o.key}`}>
                  <Infi size={96} mood={on ? 'cheer' : 'idle'} outfit={o.key} /><strong>{o.label}</strong><span>{on ? 'Wearing now' : 'Tap to wear'}</span>
                </button>
              ) : (
                <div className="sb-album-slot sb-outfit" data-testid={`outfit-locked-${o.key}`}>
                  <Infi size={96} outfit={o.key} /><strong>{o.label}</strong>
                  {sticker && <span className="flex items-center gap-1"><Sticker name={sticker.sticker} size="xs" />Win {sticker.label}</span>}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
