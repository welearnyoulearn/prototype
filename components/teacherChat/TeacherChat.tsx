'use client'

// Teacher Chat (#558, #575) in three steps:
//   1. a row per person and subject (a student's teachers, a teacher's students, a child's teachers)
//   2. that row's separate doubt sessions, with "New doubt" for a student
//   3. one session (ChatThread)

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Bell, BellOff, ChevronRight, MessageCircle, MessagesSquare, Plus } from 'lucide-react'
import { MAX_OPEN_THREADS, MAX_STUDENT_MESSAGE, STATUS_LABEL } from '@/lib/teacherChat/rules'
import { CHAT_HANDOFF_EVENT, takeChatHandoff, type ChatHandoff } from '@/lib/teacherChat/handoff'
import type { ChatList, Contact } from '@/lib/teacherChat/contacts'
import ChatThread from './ChatThread'
import { ParentChatAlerts, TeacherChatSettings } from './ChatSettings'
import { ApiError, CHAT_API, call, messageId, usePoll, when } from './api'
import { StudentEmptyState, StudentPageIntro } from '@/app/student/components/StudentExperience'
import InfiSays from '@/app/student/components/InfiSays'
import { Sticker, subjectSticker, subjectTone } from '@/app/student/components/stickers'
import { EmptyState } from '@/components/ui/empty-state'

const LIST_POLL_MS = 30_000

type Props = { role: 'student' | 'teacher' | 'parent'; studentId?: number; studentName?: string; active: boolean }

const Dot = () => <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-600" role="img" aria-label="Online" />
const Unread = ({ n, testId }: { n: number; testId: string }) => n > 0
  ? <span className="shrink-0 rounded-full bg-[var(--look-action,var(--color-sky-700))] px-2 py-0.5 text-xs font-bold text-white" data-testid={testId}>{n} new</span>
  : null

export default function TeacherChat({ role, studentId, studentName, active }: Props) {
  const [data, setData] = useState<ChatList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [contactKey, setContactKey] = useState<string | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [asking, setAsking] = useState<{ prefill: string } | null>(null)
  // A quiz question waiting to be asked, until the list has loaded and its subject can be opened.
  const [handoff, setHandoff] = useState<ChatHandoff | null>(null)
  const url = `${CHAT_API[role]}${role === 'parent' ? `?student_id=${studentId}` : ''}`

  const load = useCallback(async () => {
    try { setData(await call<ChatList>(url)); setError(null) }
    catch (e) { setError((e as Error).message) }
  }, [url])
  usePoll(load, LIST_POLL_MS, active && openId === null)

  useEffect(() => {
    if (role !== 'student') return
    const take = () => { const h = takeChatHandoff(window.sessionStorage); if (h) setHandoff(h) }
    const first = setTimeout(take, 0)
    window.addEventListener(CHAT_HANDOFF_EVENT, take)
    return () => { clearTimeout(first); window.removeEventListener(CHAT_HANDOFF_EVENT, take) }
  }, [role])

  // Opens the quiz question's subject as soon as the list is here.
  if (handoff && data) {
    const target = data.contacts.find(c => c.canStart && c.subject.toLowerCase() === handoff.subject.toLowerCase())
      ?? data.contacts.find(c => c.canStart && c.subject === 'Class teacher')
    setHandoff(null)
    setOpenId(null)
    if (target) {
      setContactKey(target.key)
      setAsking({ prefill: handoff.message })
    } else {
      setContactKey(null)
      setError(data.setup?.reason ?? `There is no teacher to ask about ${handoff.subject} right now.`)
    }
  }

  const contact = data?.contacts.find(c => c.key === contactKey) ?? null

  if (openId !== null) {
    return <ChatThread key={openId} role={role} threadId={openId} studentId={studentId} active={active} onBack={() => { setOpenId(null); void load() }} />
  }

  async function toggleMute(c: Contact) {
    try {
      await call(`${CHAT_API[role]}/mute`, { method: 'PUT', body: { subject: c.subject, muted: !c.muted, ...(role === 'teacher' ? { student_id: c.studentId } : {}) } })
      await load()
    } catch (e) { setError((e as Error).message) }
  }

  if (contact) {
    const sessions = data!.threads.filter(t => t.studentId === contact.studentId && t.subject.toLowerCase() === contact.subject.toLowerCase())
    const title = role === 'teacher' ? `${contact.name} (${contact.className})` : contact.name ?? 'No teacher yet'
    return (
      <div className={`space-y-4 text-gray-900 ${role === 'student' ? 'sb-skin' : ''}`} data-testid="chat-sessions">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3">
          <button type="button" onClick={() => { setContactKey(null); setAsking(null) }} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-sm font-semibold" data-testid="chat-contacts-back">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
          </button>
          {role === 'student' && <Sticker name={subjectSticker(contact.subject)} size="lg" tilt={-6} />}
          <div className="min-w-[10rem] flex-1">
            <h1 className="flex items-center gap-2 text-base font-bold">{title} {contact.online && <Dot />}</h1>
            <p className="text-xs text-gray-600" data-testid="chat-contact-subject">{contact.subject}</p>
          </div>
          {role !== 'parent' && (
            <button type="button" onClick={() => toggleMute(contact)} aria-pressed={contact.muted} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold" data-testid="chat-mute">
              {contact.muted ? <BellOff className="h-4 w-4" aria-hidden="true" /> : <Bell className="h-4 w-4" aria-hidden="true" />}
              {contact.muted ? 'Phone alerts off' : 'Phone alerts on'}
            </button>
          )}
          {role === 'student' && contact.canStart && !asking && (
            <button type="button" onClick={() => setAsking({ prefill: '' })} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--look-action,var(--color-sky-700))] px-4 py-2 text-sm font-bold text-white" data-testid="chat-ask">
              <Plus className="h-4 w-4" aria-hidden="true" /> New doubt
            </button>
          )}
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700" data-testid="chat-error">{error}</p>}
        {role === 'student' && data?.setup && !data.setup.available && (
          <p className="rounded-lg border bg-white px-4 py-3 text-sm" data-testid="chat-unavailable">{data.setup.reason}</p>
        )}
        {asking && contact.canStart && (
          <AskForm key={asking.prefill} contact={contact} prefill={asking.prefill} onCancel={() => setAsking(null)}
            onStarted={id => { setAsking(null); setOpenId(id); void load() }} />
        )}
        {role === 'student' && sessions.length === 0 && !asking && contact.canStart && <InfiSays mood="wave">No question is too small. Ask your first doubt!</InfiSays>}
        {sessions.length === 0 && !asking && <p className="rounded-xl border bg-white p-4 text-sm text-gray-500" data-testid="chat-empty">No doubts here yet.</p>}
        <ul className="space-y-2">
          {sessions.map(t => (
            <li key={t.id}>
              <button type="button" onClick={() => setOpenId(t.id)} className="flex w-full items-center gap-3 rounded-xl border bg-white p-3 text-left hover:border-[var(--look-action,var(--color-sky-500))]" data-testid={`chat-row-${t.id}`}>
                <MessageCircle className="h-5 w-5 shrink-0 text-[var(--look-action,var(--color-sky-700))]" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{t.title}</span>
                  <span className="block truncate text-xs text-gray-600">{STATUS_LABEL[t.status]} · {when(t.lastMessageAt)}</span>
                </span>
                <Unread n={t.unread} testId={`chat-unread-${t.id}`} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <div className={`space-y-4 text-gray-900 ${role === 'student' ? 'sb-skin' : ''}`} data-testid="teacher-chat">
      {role === 'student' ? (
        <StudentPageIntro eyebrow="Doubts welcome" title="Ask your teacher" sticker="speech-balloon" tone="blue" description="Choose a teacher to ask a doubt. Your parents and the school can see these chats." />
      ) : <div>
        <h1 className="text-xl font-semibold">{role === 'teacher' ? 'Teacher Chat' : `${studentName ?? 'Your child'}’s teachers`}</h1>
        <p className="mt-1 text-sm text-gray-600">
          {role === 'teacher' ? 'Students who asked you, longest waiting first. Parents and the school can see these chats.'
            : 'You can read every message. Use “Report to school” if something worries you.'}
        </p>
      </div>}
      {role === 'student' && data && data.contacts.length > 0 && (() => {
        const waiting = data.contacts.reduce((n, c) => n + c.unread, 0)
        return <InfiSays mood={waiting > 0 ? 'wow' : 'happy'} testId="chat-infi">{waiting > 0 ? `${waiting} new message${waiting === 1 ? '' : 's'} for you!` : 'Stuck on something? Pick a teacher and ask away!'}</InfiSays>
      })()}

      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700" data-testid="chat-error">{error}</p>}
      {role === 'student' && data?.setup && !data.setup.available && <InfiSays mood="sleepy">Not open just yet. I’ll wait here with you!</InfiSays>}
      {!data && !error && <p className="text-sm text-gray-500" role="status">Loading…</p>}
      {role === 'student' && data?.setup && !data.setup.available && (
        <p className="rounded-lg border bg-white px-4 py-3 text-sm" data-testid="chat-unavailable">{data.setup.reason}</p>
      )}
      {role === 'teacher' && data && <TeacherChatSettings />}
      {role === 'parent' && studentId && <ParentChatAlerts studentId={studentId} />}

      {data && data.contacts.length === 0 && (role !== 'student' || data.setup?.available) && (
        role === 'student'
          ? <div data-testid="chat-empty"><StudentEmptyState sticker="speech-balloon" mood="wave" tone="blue" title="No chats yet." description="Your teachers will show here when you can ask them a doubt." /></div>
          : <EmptyState icon={MessagesSquare} className="rounded-2xl border border-border bg-card py-14 shadow-xs" title="No chats yet." data-testid="chat-empty" />
      )}
      <ul className="space-y-2">
        {data?.contacts.map(c => (
          <li key={c.key}>
            <button type="button" onClick={() => { setError(null); setContactKey(c.key) }} className="flex w-full items-center gap-3 rounded-xl border bg-white p-3 text-left hover:border-[var(--look-action,var(--color-sky-500))]" data-testid={`chat-contact-${c.key}`}>
              {role === 'student' ? <span className="sb-avatar h-14 w-14" data-tone={subjectTone(c.subject)}><Sticker name={subjectSticker(c.subject)} size="md" tilt={-6} /></span> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sm font-bold text-[var(--look-action-strong,var(--color-sky-800))]" aria-hidden="true">{(c.name ?? c.subject).charAt(0).toUpperCase()}</span>}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-bold">
                  <span className="truncate">{role === 'teacher' ? `${c.name} (${c.className})` : c.name ?? 'No teacher yet'}</span>
                  {c.online && <Dot />}
                  {c.muted && <BellOff className="h-3.5 w-3.5 shrink-0 text-gray-500" role="img" aria-label="Phone alerts off" />}
                </span>
                <span className="block truncate text-xs text-gray-600">
                  <strong className="font-semibold text-gray-800">{c.subject}</strong>
                  {c.sessions > 0 && <> · {c.sessions} {c.sessions === 1 ? 'doubt' : 'doubts'}</>}
                  {role === 'teacher' && c.waitingSince ? <> · waiting since {when(c.waitingSince)}</> : c.lastMessageAt ? <> · {when(c.lastMessageAt)}</> : null}
                </span>
              </span>
              <Unread n={c.unread} testId={`chat-contact-unread-${c.key}`} />
              <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function AskForm({ contact, prefill, onStarted, onCancel }: { contact: Contact; prefill: string; onStarted: (threadId: number) => void; onCancel: () => void }) {
  const [question, setQuestion] = useState(prefill)
  // The same id is sent again if the first try's answer was lost, so one doubt is never asked twice.
  const [retryId, setRetryId] = useState(messageId)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [support, setSupport] = useState<{ text: string; threadId: number } | null>(null)

  async function submit() {
    setBusy(true); setNotice(null)
    try {
      const res = await call<{ threadId: number; support: string | null }>(CHAT_API.student, { method: 'POST', body: { subject: contact.subject, body: question.trim(), client_message_id: retryId } })
      if (res.support) setSupport({ text: res.support, threadId: res.threadId })
      else onStarted(res.threadId)
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) { setRetryId(messageId()); setNotice(e.message) }
      else setNotice('No connection. Your question is still here — try again.')
    } finally { setBusy(false) }
  }

  if (support) {
    return (
      <div className="space-y-3 rounded-xl border border-rose-300 bg-rose-50 p-4" role="alert" data-testid="chat-support">
        <p className="text-sm font-semibold text-rose-900">{support.text}</p>
        <button type="button" onClick={() => onStarted(support.threadId)} className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-bold text-white" data-testid="chat-support-continue">Open the chat</button>
      </div>
    )
  }

  return (
    <form className="space-y-3 rounded-xl border bg-white p-4" onSubmit={e => { e.preventDefault(); void submit() }} data-testid="chat-ask-form">
      <label className="block text-sm font-bold">Your doubt for {contact.name} ({contact.subject})
        <textarea autoFocus value={question} onChange={e => setQuestion(e.target.value)} maxLength={MAX_STUDENT_MESSAGE} rows={prefill ? 10 : 4} className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm font-normal text-gray-900" data-testid="chat-question" />
      </label>
      <p className="text-xs text-gray-600">You can have {MAX_OPEN_THREADS} doubts waiting at a time.</p>
      {notice && <p role="alert" className="text-sm font-semibold text-red-700" data-testid="chat-notice">{notice}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !question.trim()} className="rounded-lg bg-[var(--look-action,var(--color-sky-700))] px-4 py-2 text-sm font-bold text-white disabled:opacity-50" data-testid="chat-ask-send">Send to teacher</button>
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-600">Cancel</button>
      </div>
    </form>
  )
}
