'use client'

import { useState } from 'react'
import DailyQuiz from '@/components/dailyQuiz/DailyQuiz'
import QuizProgress from '@/components/dailyQuiz/QuizProgress'
import { DoubtHelp, StudentDoubtsPanel } from '@/components/dailyQuiz/Doubts'
import { StudentPageIntro } from './StudentExperience'
import QuizChatButton from '@/components/teacherChat/QuizChatButton'

/**
 * Student portal → Daily quiz (#433), with points, streak and the class leaderboard (#434) and, when the
 * school has Student Doubts, Ask your teacher on every reviewed question and "My doubts" (#435, #450).
 */
export default function StudentDailyQuiz({ studentId, doubtsEnabled, tutorEnabled = false, chatEnabled = false }: { studentId: number; doubtsEnabled: boolean; tutorEnabled?: boolean; chatEnabled?: boolean }) {
  // Bumped when a quiz is finished or a doubt raised, so the panels below reload.
  const [finished, setFinished] = useState(0)
  const [doubtsChanged, setDoubtsChanged] = useState(0)
  return (
    <div className="space-y-6">
      <StudentPageIntro
        eyebrow="Every school day"
        title="Daily quiz"
        description="One question from each subject, from what your teachers covered this week. Finish it before the quiz closes. You see the right answers and explanations as soon as you finish."
        sticker="brain"
        tone="mint"
      />
      <DailyQuiz
        experience="student"
        query=""
        onFinished={() => setFinished(n => n + 1)}
        renderReviewActions={doubtsEnabled || chatEnabled ? (q, attempt) => (
          <>
            {doubtsEnabled && <DoubtHelp q={q} attempt={attempt} tutorEnabled={tutorEnabled} onDoubtRaised={() => setDoubtsChanged(n => n + 1)} />}
            {chatEnabled && <QuizChatButton q={q} />}
          </>
        ) : undefined}
        footer={
          <>
            {doubtsEnabled && <StudentDoubtsPanel refreshKey={doubtsChanged} onClarified={() => setFinished(n => n + 1)} />}
            <QuizProgress key={finished} experience="student" query="" studentId={studentId} />
          </>
        }
      />
    </div>
  )
}
