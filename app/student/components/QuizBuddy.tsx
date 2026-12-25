'use client'

import { useEffect, useState } from 'react'
import Infi from './Infi'

/** Infi beside a quiz in progress. Reacts to how far the student is, and never hints whether an answer is right. */
export default function QuizBuddy({ answered, total }: { answered: number; total: number }) {
  const left = total - answered
  const text = left === 0 ? 'All done! Check once, then finish.'
    : answered === 0 ? 'You’ve got this! Take your time.'
    : left === 1 ? 'Just one more to go!'
    : answered === Math.ceil(total / 2) ? 'Halfway there. Keep going!'
    : ['Nice, saved!', 'Good going!', 'One more done!'][answered % 3]
  return (
    <div className="flex items-center gap-4" data-testid="quiz-buddy">
      <Reaction key={answered} done={left === 0} start={answered === 0} />
      <p key={text} className="infi-bubble infi-bubble-sm" data-tail="left">{text}</p>
    </div>
  )
}

/** A quick smile for each answer, then back to thinking. */
function Reaction({ done, start }: { done: boolean; start: boolean }) {
  const [thinking, setThinking] = useState(false)
  useEffect(() => {
    if (done) return
    const t = setTimeout(() => setThinking(true), 1600)
    return () => clearTimeout(t)
  }, [done])
  return <Infi mood={done ? 'cheer' : thinking ? 'think' : start ? 'wave' : 'happy'} size={72} />
}
