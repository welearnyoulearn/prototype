'use client'

import { useEffect } from 'react'
import { STREAK_MILESTONES } from '@/lib/quizRewardsRules'
import PlaySticker from './PlaySticker'
import { Sticker } from './stickers'
import { celebrate } from './celebrate'
import { QUIZ_STICKERS } from './quizStickers'

/** The flame grows at the same streaks that earn a badge, and goes out at zero. */
export function StreakFlame({ streak }: { streak: number }) {
  const reached = STREAK_MILESTONES.filter(m => streak >= m.days).length
  const next = STREAK_MILESTONES[reached]
  const from = reached ? STREAK_MILESTONES[reached - 1].days : 0
  const left = next ? next.days - streak : 0
  return (
    <div className="sb-card flex items-center gap-5 p-4 sm:p-5" data-tone="orange" data-testid="streak-flame" data-level={streak === 0 ? 'out' : reached + 1}>
      <span className="sb-flame" aria-hidden="true"><Sticker name="fire" size="hero" /></span>
      <div className="min-w-0 flex-1">
        <p className="sb-display text-2xl">{streak === 0 ? 'Light your flame!' : `${streak} school day${streak === 1 ? '' : 's'} in a row`}</p>
        <p className="mt-1 text-sm font-semibold">
          {streak === 0 ? 'Finish a daily quiz on time to start a streak.'
            : next ? `${left} more to reach ${next.days} days. Your flame grows bigger!`
            : 'The biggest flame there is. Amazing!'}
        </p>
        {next && (
          <span className="sb-meter mt-3" data-tone="yellow" role="img" aria-label={`${streak} of ${next.days} days`}>
            <span className="sb-meter-rail" aria-hidden="true"><span data-empty={streak === from} style={{ width: `${((streak - from) / (next.days - from)) * 100}%` }} /></span>
          </span>
        )}
      </div>
    </div>
  )
}

const SEEN_KEY = 'wlyl-quiz-stickers-seen'

/** Celebrates a badge the first time this device shows it; the first visit only remembers what is already there. */
function useNewStickers(studentId: number, earned: string) {
  useEffect(() => {
    const key = `${SEEN_KEY}:${studentId}`
    try {
      const before = localStorage.getItem(key)
      localStorage.setItem(key, earned)
      if (before === null) return
      const fresh = QUIZ_STICKERS.find(s => earned.split(',').includes(s.type) && !before.split(',').includes(s.type))
      if (fresh) celebrate(`New sticker: ${fresh.label}!`)
    } catch { /* storage switched off: no celebration, nothing else changes */ }
  }, [studentId, earned])
}

export function StickerAlbum({ studentId, badges }: { studentId: number; badges: { type: string; label: string; emoji: string; desc: string }[] }) {
  useNewStickers(studentId, badges.map(b => b.type).join(','))
  return (
    <div className="sb-card sb-tape p-5 pt-7" data-testid="sticker-album">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="sb-display text-2xl">My sticker album</h4>
        <p className="sb-hand">{badges.length} of {QUIZ_STICKERS.length} collected</p>
      </div>
      <ul className="sb-album" aria-label="Badges">
        {QUIZ_STICKERS.map((s, i) => {
          const badge = badges.find(b => b.type === s.type)
          return badge ? (
            <li key={s.type} title={badge.desc} className="sb-album-slot" data-got="true" data-tone={s.tone} data-testid={`quiz-badge-${s.type}`} style={{ rotate: `${i % 2 ? 1.5 : -1.5}deg` }}>
              <PlaySticker name={s.sticker} size="xl" />
              <strong>{badge.emoji} {badge.label}</strong>
              <span>{badge.desc}</span>
            </li>
          ) : (
            <li key={s.type} className="sb-album-slot" data-testid={`quiz-badge-locked-${s.type}`}>
              <Sticker name={s.sticker} size="xl" />
              <strong>{s.label}</strong>
              <span>{s.how}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
