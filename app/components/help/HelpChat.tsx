'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Flag, SendHorizontal, Sparkles, Ticket } from 'lucide-react'
import Infi from '@/app/student/components/Infi'
import type { SupportRole } from '@/lib/support/rules'

export type ChatTurn = {
  id: number; q: string; loading: boolean; failed: boolean
  answer: string | null                                           // written by the AI from the guides
  steps: { slug: string; title: string; text: string } | null      // no AI answer: the closest guide's own steps
  support: string | null                                          // the person may be in distress
  guides: { slug: string; title: string }[]
}

const REASONS = [['wrong', 'It is wrong'], ['inappropriate', 'Not suitable'], ['harmful', 'It is harmful'], ['other', 'Something else']] as const
const bubble = 'max-w-[90%] rounded-2xl px-4 py-3 leading-7'

export default function HelpChat({ role, turns, onAsk, onOpenGuide, onTicket, suggestions }: {
  role: SupportRole; turns: ChatTurn[]; onAsk: (q: string) => Promise<void>; onOpenGuide: (slug: string) => void; onTicket: () => void; suggestions: string[]
}) {
  const [text, setText] = useState('')
  const [solved, setSolved] = useState<number | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)
  const busy = !!last?.loading
  useEffect(() => { if (last) end.current?.scrollIntoView({ block: 'nearest' }) }, [last])

  function send(e: React.FormEvent) {
    e.preventDefault()
    const q = text.trim()
    if (q.length < 3 || busy) return
    setText('')
    void onAsk(q)
  }

  return (
    <section className="rounded-2xl border border-[var(--look-line,#e3e8e3)] bg-white" data-testid="help-chat">
      <div className="space-y-4 p-4 sm:p-6" aria-live="polite">
        {role === 'student' && <Infi mood={busy ? 'think' : last && solved === last.id ? 'cheer' : 'wave'} size={96} className="-mb-2" />}
        <p className={`${bubble} bg-[var(--look-wash,#eef4f0)]`}><b className="mb-0.5 flex items-center gap-1.5 text-sm text-[var(--look-action,#245b46)]"><Sparkles className="size-4" aria-hidden />WLYL Help</b>Hello! Ask me how to do anything in WLYL. If I can’t solve it, you can raise a ticket and our team will help you.</p>
        {!turns.length && (
          <div className="flex flex-wrap gap-2">
            {suggestions.map(s => <button key={s} type="button" onClick={() => void onAsk(s)} data-testid={`help-chat-try-${s.replace(/\s+/g, '-')}`} className="min-h-10 rounded-full border border-[var(--look-line,#cfdcd4)] px-4 text-sm font-medium text-[var(--look-action,#245b46)] hover:bg-[var(--look-wash,#eef4f0)]">{s}</button>)}
          </div>
        )}
        {turns.map(t => (
          <div key={t.id} className="space-y-3">
            <p className={`${bubble} ml-auto w-fit bg-[var(--look-action,#245b46)] text-white`}>{t.q}</p>
            <div className={`${bubble} bg-[var(--look-wash,#eef4f0)]`} data-testid="help-chat-answer">
              {t.loading ? <p className="animate-pulse text-[var(--look-text,#5d6b63)]">Looking in our guides…</p>
                : t.support ? <p>{t.support}</p>
                : t.answer ? <p className="whitespace-pre-line">{t.answer}</p>
                : t.steps ? <><p className="font-semibold">{t.steps.title}</p><p className="mt-1 whitespace-pre-line">{t.steps.text}</p></>
                : <p>{t.failed ? 'I could not reach WLYL just now. Check your internet and ask again.' : 'I don’t have an answer for that yet. Try other words, or raise a ticket and our team will help you.'}</p>}
              {t.guides.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-[var(--look-line,#d5e2da)] pt-2 text-sm">
                  {t.guides.map(g => <li key={g.slug}><button type="button" onClick={() => onOpenGuide(g.slug)} data-testid={`help-chat-guide-${g.slug}`} className="inline-flex min-h-8 items-center gap-1 text-left font-medium text-[var(--look-action,#245b46)] hover:underline"><ArrowRight className="size-3.5 shrink-0" aria-hidden />{g.title}</button></li>)}
                </ul>
              )}
              {t.answer && <Report role={role} question={t.q} answer={t.answer} />}
            </div>
          </div>
        ))}
        {last && !last.loading && !last.support && (
          solved === last.id ? <p className="text-sm font-medium text-[var(--look-action,#245b46)]" data-testid="help-chat-solved">Glad that helped. Ask me anything else.</p> : (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="mr-1 text-[var(--look-text,#5d6b63)]">Did this solve it?</span>
              <button type="button" onClick={() => setSolved(last.id)} data-testid="help-chat-yes" className="min-h-10 rounded-lg border border-[var(--look-line,#cfdcd4)] px-4 font-semibold hover:bg-[var(--look-wash,#eef4f0)]">Yes, thanks</button>
              <button type="button" onClick={onTicket} data-testid="help-chat-raise-ticket" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--look-line,#cfdcd4)] px-4 font-semibold hover:bg-[var(--look-wash,#eef4f0)]"><Ticket className="size-4" aria-hidden />No, raise a ticket</button>
            </div>
          )
        )}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-[var(--look-line,#e3e8e3)] p-3">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Your question</span>
          <input value={text} onChange={e => setText(e.target.value)} maxLength={200} placeholder="Type your question" data-testid="help-chat-input" className="h-11 w-full rounded-lg border border-[var(--look-line,#cfdcd4)] bg-white px-3 text-base outline-none placeholder:text-[var(--look-text,#6b7a71)] focus:border-[var(--look-action,#245b46)]" />
        </label>
        <button type="submit" disabled={busy || text.trim().length < 3} aria-label="Send" data-testid="help-chat-send" className="grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--look-action,#245b46)] text-white hover:bg-[var(--look-action-strong,#1d4a39)] disabled:opacity-60"><SendHorizontal className="size-5" aria-hidden /></button>
      </form>
      <p className="px-4 pb-3 text-xs text-[var(--look-text,#5d6b63)]">Answers come from WLYL’s own guides. AI can make mistakes. Don’t type passwords here.</p>
    </section>
  )
}

function Report({ role, question, answer }: { role: SupportRole; question: string; answer: string }) {
  const [state, setState] = useState<'idle' | 'choose' | 'sent' | 'failed'>('idle')
  async function send(reason: string) {
    const ok = await fetch('/api/help/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, question, answer, reason }) }).then(r => r.ok).catch(() => false)
    setState(ok ? 'sent' : 'failed')
  }
  if (state === 'sent') return <p className="mt-2 text-sm text-[var(--look-text,#5d6b63)]">Thank you. Our team will check this answer.</p>
  if (state === 'idle') return <button type="button" onClick={() => setState('choose')} data-testid="help-chat-report" className="mt-2 inline-flex min-h-8 items-center gap-1 text-xs text-[var(--look-text,#5d6b63)] hover:underline"><Flag className="size-3.5" aria-hidden />Report this answer</button>
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <span>{state === 'failed' ? 'Could not send. Try again:' : 'What is wrong with it?'}</span>
      {REASONS.map(([k, label]) => <button key={k} type="button" onClick={() => void send(k)} data-testid={`help-chat-report-${k}`} className="min-h-9 rounded-full border border-[var(--look-line,#cfdcd4)] bg-white px-3 hover:bg-[var(--look-wash,#f7faf8)]">{label}</button>)}
    </div>
  )
}
