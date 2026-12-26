// Hand-off from a reviewed Daily Quiz question to Teacher Chat (#575). Pure and browser-safe.
// "Chat with your teacher" saves the question in sessionStorage and opens the chat screen, which takes it once and
// opens a new session for that subject with the message filled in. Nothing is sent until the student presses send.
// The quiz's own "Ask your teacher" doubts are a separate flow and are unchanged.

import { MAX_STUDENT_MESSAGE } from './rules'

export const CHAT_HANDOFF_KEY = 'wlyl-chat-handoff'
export const CHAT_HANDOFF_EVENT = 'wlyl:chat-handoff'
export const CHAT_NAV_KEY = 'teacher-chat'
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

export type QuizQuestionForChat = { subject: string; question: string; options: string[]; chosenIndex: number | null; correctIndex: number }
export type ChatHandoff = { subject: string; message: string; createdAt: string }

/** The first message, in the student's words, ready to edit. Never longer than a chat message may be. */
export function quizChatMessage(q: QuizQuestionForChat): string {
  const end = [
    '',
    q.chosenIndex === null ? 'I did not answer it.' : `I chose ${LETTERS[q.chosenIndex]}.`,
    `The right answer is ${LETTERS[q.correctIndex]}.`,
    'Can you help me understand it?',
  ].join('\n')
  const start = ['I have a doubt from my daily quiz:', q.question, ...q.options.map((o, i) => `${LETTERS[i]}. ${o}`)].join('\n')
  const room = MAX_STUDENT_MESSAGE - end.length - 1
  return `${start.length <= room ? start : `${start.slice(0, room - 1)}…`}\n${end}`
}

export function saveChatHandoff(storage: Pick<Storage, 'setItem'>, q: QuizQuestionForChat, now: Date = new Date()): boolean {
  const handoff: ChatHandoff = { subject: q.subject, message: quizChatMessage(q), createdAt: now.toISOString() }
  try { storage.setItem(CHAT_HANDOFF_KEY, JSON.stringify(handoff)) } catch { return false }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHAT_HANDOFF_EVENT))
  return true
}

/** The waiting hand-off, at most once and only if recent. */
export function takeChatHandoff(storage: Pick<Storage, 'getItem' | 'removeItem'>, now: Date = new Date()): ChatHandoff | null {
  try {
    const raw = storage.getItem(CHAT_HANDOFF_KEY)
    storage.removeItem(CHAT_HANDOFF_KEY)
    if (!raw) return null
    const h = JSON.parse(raw) as ChatHandoff
    if (typeof h.subject !== 'string' || typeof h.message !== 'string') return null
    return now.getTime() - new Date(h.createdAt).getTime() > 10 * 60_000 ? null : h
  } catch { return null }
}
