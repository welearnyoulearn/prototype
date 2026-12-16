'use client'

// /student/community/chat/[id] — chat with an approved friend. New messages are polled every 5 s with ?after=;
// chat is open 6 am–9 pm IST. Text only, through the same live safety check as posts.
import { use, useEffect, useRef, useState } from 'react'
import type { AuthorDTO } from '@/lib/community/service'
import {
  AuthorLine, CareCard, ErrorNote, Loading, ReportButton, Shell, VerdictNote, api, lookFrom, useVerdict, withLook, type SearchParams,
} from '../../kit'

type Message = { id: number; mine: boolean; body: string; createdAt: string }
type Chat = { messages: Message[]; friend: AuthorDTO; open: boolean }

export default function CommunityChatPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const { id } = use(params)
  const look = lookFrom(use(searchParams))
  const [friend, setFriend] = useState<AuthorDTO | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [open, setOpen] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [care, setCare] = useState('')
  const { blocked } = useVerdict(text)
  const lastId = useRef(0)
  const endRef = useRef<HTMLDivElement>(null)

  function merge(incoming: Message[]) {
    if (!incoming.length) return
    lastId.current = Math.max(lastId.current, ...incoming.map(m => m.id))
    setMessages(prev => [...prev, ...incoming.filter(m => !prev.some(p => p.id === m.id))])
  }

  // First load, then every 5 s only what is new.
  useEffect(() => {
    let cancelled = false
    async function poll() {
      const after = lastId.current ? `?after=${lastId.current}` : ''
      const r = await api<Chat>(`/api/student/community/chats/${encodeURIComponent(id)}${after}`)
      if (cancelled) return
      if (r.ok) { setFriend(r.data.friend); setOpen(r.data.open); merge(r.data.messages); setLoadError('') }
      else if (!lastId.current) setLoadError(r.error)
    }
    void poll()
    const timer = setInterval(() => { void poll() }, 5000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [id])

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [messages.length])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (blocked || !open) return
    setBusy(true); setError(''); setCare('')
    // 201 { message: Message } or 200 { care: true, message: string }
    const r = await api<{ care?: true; message?: Message | string }>(
      `/api/student/community/chats/${encodeURIComponent(id)}`, { method: 'POST', body: { body: text } })
    setBusy(false)
    if (!r.ok) {
      if (r.code === 'QUIET_HOURS') setOpen(false)
      else setError(r.error)
      return
    }
    setText('')
    if (r.data.care) { setCare(typeof r.data.message === 'string' ? r.data.message : ''); return }
    if (r.data.message && typeof r.data.message !== 'string') merge([r.data.message])
  }

  return (
    <Shell look={look} title={friend ? friend.name : 'Chat'} sub={friend ? [friend.school, friend.city].filter(Boolean).join(' · ') : undefined}
      back={{ href: withLook('/student/community/friends', look), label: 'Friends' }}>
      <ErrorNote text={loadError} testId="community-chat-load-error" />
      {!friend && !loadError && <Loading label="Opening chat…" />}
      {friend && (
        <div className="cm-stack">
          <div className="cm-card"><AuthorLine author={friend} /></div>
          <p className="cm-small cm-muted m-0">Be kind. Never share your phone number, address or photos. Messages can be reported.</p>
          <div className="cm-bubbles" aria-live="polite" data-testid="community-chat-messages">
            {messages.length === 0 && <p className="cm-muted" data-testid="community-chat-empty">Say hello 👋</p>}
            {messages.map(m => (
              <div key={m.id} className="cm-bubble" data-mine={m.mine ? '' : undefined} data-testid={`community-message-${m.id}`}>
                {m.body}
                {!m.mine && <div className="mt-1"><ReportButton targetType="message" targetId={m.id} /></div>}
              </div>
            ))}
            <div ref={endRef} />
          </div>
          {!open && <p className="cm-note" role="status" data-testid="community-chat-quiet">Chat opens at 6 am. It is open from 6 am to 9 pm.</p>}
          {care && <CareCard message={care} onClose={() => setCare('')} />}
          <form onSubmit={send} className="cm-stack" aria-label="Send a message">
            <label className="cm-field">Message
              <textarea className="cm-input" rows={2} maxLength={500} value={text} onChange={e => setText(e.target.value)} disabled={!open} required data-testid="community-chat-body" />
            </label>
            <VerdictNote text={text} testId="community-chat-verdict" />
            <ErrorNote text={error} testId="community-chat-error" />
            <button type="submit" className="cm-btn" disabled={busy || blocked || !open || !text.trim()} data-testid="community-chat-send">{busy ? 'Sending…' : 'Send'}</button>
          </form>
        </div>
      )}
    </Shell>
  )
}
