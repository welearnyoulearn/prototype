'use client'

import { useState } from 'react'
import { skyTime, type SkyTime } from './HomeSky'
import Infi, { type InfiMood } from './Infi'

// What Infi says on the home page. The first line is the page's own welcome; each tap brings the next.
const LINES: { mood: InfiMood; text: string }[] = [
  { mood: 'wave', text: 'Ready to make today count? Pick a quest below and keep your learning moving.' },
  { mood: 'happy', text: 'Hoot hoot! I’m Infi, your study buddy.' },
  { mood: 'think', text: 'Stuck on something? Asking a question is a superpower.' },
  { mood: 'wow', text: 'Did you know? Owls can turn their heads almost all the way round!' },
  { mood: 'cheer', text: 'A little learning every day adds up. You’ve got this!' },
]

const TIME_LINES: Record<SkyTime, { mood: InfiMood; text: string }> = {
  morning: { mood: 'happy', text: 'Fresh day, fresh brain. Let’s go!' },
  afternoon: { mood: 'cheer', text: 'Halfway through the day. You’re doing great!' },
  evening: { mood: 'happy', text: 'Time to wind down and catch up.' },
  night: { mood: 'sleepy', text: 'Infi’s up late too. Don’t stay up too long!' },
}

export default function InfiBuddy({ birthdayName, festivalTitle }: { birthdayName?: string; festivalTitle?: string }) {
  const [line, setLine] = useState(0)
  const lines = [...LINES, TIME_LINES[skyTime()]]
  if (festivalTitle) lines.push({ mood: 'cheer', text: `${festivalTitle} 🎉` })
  if (birthdayName) lines.unshift({ mood: 'cheer', text: `Happy birthday, ${birthdayName}! 🎂 Have a wonderful day!` })
  const { mood, text } = lines[line]
  return (
    <div className="mt-6 flex max-w-xl items-center gap-5">
      <button type="button" onClick={() => setLine(n => (n + 1) % lines.length)} className="infi-tap" aria-label="Infi the owl. Tap to hear something new." data-testid="student-infi">
        <Infi key={mood} mood={mood} size={112} />
      </button>
      <p key={line} className="infi-bubble" data-tail="left" aria-live="polite" data-testid="student-infi-says">{text}</p>
    </div>
  )
}
