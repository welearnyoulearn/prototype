import { Star } from 'lucide-react'
import { QUIZ_POINTS } from '@/lib/dailyQuizRules'
import { STREAK_MILESTONES, WEEKLY_IMPROVED } from '@/lib/quizRewardsRules'

const { done, doneLate, perCorrect, correctCap, perfect, perfectMinQuestions } = QUIZ_POINTS

// The numbers come from the rules that award the points, so this note can't disagree with them.
const WAYS: [string, string][] = [
  ['Finish the quiz on time', `+${done}`],
  ['Each right answer', `+${perCorrect}, up to ${correctCap}`],
  [`All answers right (${perfectMinQuestions} questions or more)`, `+${perfect}`],
  ...STREAK_MILESTONES.map(m => [`${m.days} quizzes in a row`, `+${m.points}`] as [string, string]),
  [`Get ${WEEKLY_IMPROVED.minGainPct}% better than last week (${WEEKLY_IMPROVED.minQuizzes} quizzes or more each week)`, `+${WEEKLY_IMPROVED.points}`],
]

/** How a student earns reward points in the Daily Quiz, under their result. */
export default function EarnPointsNote() {
  return (
    <section className="rounded-2xl border-2 border-gray-300 bg-white p-4 text-left" data-testid="quiz-earn-points">
      <h3 className="flex items-center gap-2 font-extrabold"><Star className="h-5 w-5 shrink-0 text-amber-500" aria-hidden="true" /> How to earn reward points</h3>
      <ul className="mt-2 divide-y text-sm">
        {WAYS.map(([way, points]) => (
          <li key={way} className="flex items-baseline justify-between gap-3 py-1.5"><span>{way}</span><span className="shrink-0 font-extrabold tabular-nums">{points}</span></li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-gray-600">A quiz taken late earns {doneLate} points for finishing, and none for right answers.</p>
    </section>
  )
}
