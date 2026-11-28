'use client'

// Under a reviewed quiz question: opens Teacher Chat with a new doubt about it filled in (#575).

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { MessagesSquare } from 'lucide-react'
import type { AttemptQuestion } from '@/lib/dailyQuiz'
import { CHAT_NAV_KEY, saveChatHandoff } from '@/lib/teacherChat/handoff'

export default function QuizChatButton({ q }: { q: AttemptQuestion }) {
  const router = useRouter()
  const [failed, setFailed] = useState(false)
  if (q.correctIndex === undefined) return null

  function open() {
    const saved = saveChatHandoff(window.sessionStorage, { subject: q.subject, question: q.stem, options: q.options, chosenIndex: q.chosenIndex, correctIndex: q.correctIndex! })
    if (!saved) { setFailed(true); return }
    router.push(`/student?tab=${CHAT_NAV_KEY}`)
  }

  return (
    <div className="w-full">
      <button type="button" onClick={open} className="inline-flex items-center gap-1.5 rounded-full border-2 border-emerald-600 px-3 py-1.5 text-sm font-bold text-emerald-700 hover:bg-emerald-50" data-testid={`quiz-chat-teacher-${q.position}`}>
        <MessagesSquare className="h-4 w-4" aria-hidden="true" /> Chat with your teacher
      </button>
      {failed && <p role="alert" className="mt-1 text-sm font-semibold text-red-600">Couldn’t open the chat here. Open “Ask your teacher” from the menu.</p>}
    </div>
  )
}
