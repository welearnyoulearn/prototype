'use client'

import { useState } from 'react'
import Infi, { type InfiMood } from './Infi'

// What Infi says on the home page. The first line is the page's own welcome; each tap brings the next.
const LINES: { mood: InfiMood; text: string }[] = [
  { mood: 'wave', text: 'Ready to make today count? Pick a quest below and keep your learning moving.' },
  { mood: 'happy', text: 'Hoot hoot! I’m Infi, your study buddy.' },
  { mood: 'think', text: 'Stuck on something? Asking a question is a superpower.' },
  { mood: 'wow', text: 'Did you know? Owls can turn their heads almost all the way round!' },
  { mood: 'cheer', text: 'A little learning every day adds up. You’ve got this!' },
]

export default function InfiBuddy() {
  const [line, setLine] = useState(0)
  const { mood, text } = LINES[line]
  return (
    <div className="mt-6 flex max-w-xl items-center gap-5">
      <button type="button" onClick={() => setLine(n => (n + 1) % LINES.length)} className="infi-tap" aria-label="Infi the owl. Tap to hear something new." data-testid="student-infi">
        <Infi key={mood} mood={mood} size={112} />
      </button>
      <p key={line} className="infi-bubble" data-tail="left" aria-live="polite" data-testid="student-infi-says">{text}</p>
    </div>
  )
}
