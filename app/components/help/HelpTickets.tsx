'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Plus } from 'lucide-react'
import { AUTO_CLOSE_DAYS, categoriesFor, TICKET_CATEGORY_LABEL, TICKET_STATUS_LABEL, type SupportRole, type TicketStatus, type TicketSummary, type TicketView } from '@/lib/support/rules'
import type { ChatTurn } from './HelpChat'
import Infi from '@/app/student/components/Infi'

const card = 'rounded-xl border border-[var(--look-line,#e3e8e3)] bg-white'
const primary = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[var(--look-action,#245b46)] px-5 text-sm font-semibold text-white hover:bg-[var(--look-action-strong,#1d4a39)] disabled:opacity-60'
const secondary = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[var(--look-line,#cfdcd4)] bg-white px-5 text-sm font-semibold hover:bg-[var(--look-wash,#eef4f0)] disabled:opacity-60'
const input = 'mt-1 w-full rounded-lg border border-[var(--look-line,#cfdcd4)] bg-white px-3 py-2.5 text-base outline-none focus:border-[var(--look-action,#245b46)]'
const STATUS_STYLE: Record<TicketStatus, string> = {
  open: 'bg-[var(--look-note-soft,#e8f0fb)] text-[var(--look-note,#1f4f8f)]', in_progress: 'bg-[var(--look-note-soft,#e8f0fb)] text-[var(--look-note,#1f4f8f)]', waiting: 'bg-[var(--look-warn-soft,#fdf0d5)] text-[var(--look-warn,#7a4b00)]', resolved: 'bg-[var(--look-good-soft,#dff3e6)] text-[var(--look-good,#1c5b39)]', closed: 'bg-[var(--look-wash,#eceeec)] text-[var(--look-text,#4c5751)]',
}
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const Status = ({ s }: { s: TicketStatus }) => <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[s]}`} data-testid="ticket-status">{TICKET_STATUS_LABEL[s]}</span>

async function call<T>(url: string, body?: object): Promise<T> {
  const res = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const d = await res?.json().catch(() => null) as (T & { error?: string }) | null
  if (!res?.ok || !d) throw new Error(d?.error ?? 'Could not reach WLYL. Check your internet and try again.')
  return d
}
const text = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

/** Support tickets to the WLYL team. `open` is a ticket id, 'new' for the form, or null for the list. */
export default function HelpTickets({ role, open, onOpen, chat }: { role: SupportRole; open: string | null; onOpen: (ticket: string | null) => void; chat: ChatTurn[] }) {
  if (open === 'new') return <NewTicket role={role} chat={chat} onDone={onOpen} />
  if (open) return <Ticket key={open} role={role} id={open} onBack={() => onOpen(null)} />
  return <List role={role} onOpen={onOpen} />
}

function List({ role, onOpen }: { role: SupportRole; onOpen: (t: string) => void }) {
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    call<{ tickets: TicketSummary[] }>(`/api/support/tickets?role=${role}`).then(d => { setTickets(d.tickets); setError('') }).catch(e => setError(text(e)))
  }, [role])
  useEffect(load, [load])
  return (
    <section data-testid="help-tickets">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl font-semibold">{role === 'school-admin' ? 'Your school’s tickets' : 'My tickets'}</h1>
        <button type="button" onClick={() => onOpen('new')} data-testid="ticket-new" className={primary}><Plus className="size-4" aria-hidden />Raise a ticket</button>
      </div>
      {error ? <div role="alert" className={`${card} p-5`}><p>{error}</p><button type="button" onClick={load} data-testid="tickets-retry" className="mt-2 font-semibold text-[var(--look-action,#245b46)] underline">Try again</button></div>
        : !tickets ? <div className="h-24 animate-pulse rounded-xl bg-[var(--look-wash,#e9eeea)]" role="status" aria-label="Loading tickets" />
        : !tickets.length ? <p className={`${card} p-6 text-[var(--look-text,#5d6b63)]`} data-testid="tickets-empty">{role === 'student' && <Infi mood="happy" size={96} className="mb-2" />}No tickets yet. If the guides and the chat don’t solve your problem, raise a ticket and we will help you.</p>
        : <ul className="space-y-3">{tickets.map(t => (
            <li key={t.id}>
              <button type="button" onClick={() => onOpen(String(t.id))} data-testid={`ticket-${t.id}`} className={`${card} flex w-full flex-wrap items-center gap-x-4 gap-y-2 p-4 text-left hover:border-[var(--look-line-active,#9fbcad)]`}>
                <span className="min-w-0 flex-1 basis-48"><span className="block text-sm font-semibold text-[var(--look-action,#245b46)]">{t.no}</span><span className="block font-semibold">{t.subject}</span>
                  <span className="block text-sm text-[var(--look-text,#5d6b63)]">{TICKET_CATEGORY_LABEL[t.category]} · {when(t.updated_at)}{role === 'school-admin' ? ` · ${t.raised_by}` : ''}</span></span>
                <Status s={t.status} />
              </button>
            </li>))}</ul>}
    </section>
  )
}

function NewTicket({ role, chat, onDone }: { role: SupportRole; chat: ChatTurn[]; onDone: (t: string | null) => void }) {
  const asked = chat.filter(t => !t.loading && !t.support).slice(-10).map(t => ({ q: t.q, a: (t.answer ?? (t.steps ? `Guide: ${t.steps.title}` : '')).slice(0, 2000) }))
  const [f, setF] = useState({ category: '', subject: (asked.at(-1)?.q ?? '').slice(0, 120), description: '', phone: '', urgent: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<TicketSummary | null>(null)
  const set = (p: Partial<typeof f>) => setF(v => ({ ...v, ...p }))

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try { setMade((await call<{ ticket: TicketSummary }>('/api/support/tickets', { role, ...f, asked })).ticket) }
    catch (err) { setError(text(err)) } finally { setBusy(false) }
  }

  if (made) return (
    <section className={`${card} p-6 text-center sm:p-10`} data-testid="ticket-created" aria-live="polite">
      {role === 'student' && <Infi mood="cheer" size={110} className="mx-auto mb-3" />}
      <CheckCircle2 className="mx-auto size-10 text-[var(--look-action,#245b46)]" aria-hidden />
      <h1 className="mt-3 text-xl font-semibold">We have your ticket</h1>
      <p className="mt-2 text-3xl font-bold tracking-tight text-[var(--look-action,#245b46)]" data-testid="ticket-number">{made.no}</p>
      <p className="mx-auto mt-2 max-w-md text-[var(--look-text,#5d6b63)]">This is your ticket number. The WLYL team will look into it and reply here. You will get a notification.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={() => onDone(String(made.id))} data-testid="ticket-open-created" className={primary}>See my ticket</button>
        <button type="button" onClick={() => onDone(null)} data-testid="ticket-all" className={secondary}>All tickets</button>
      </div>
    </section>
  )

  return (
    <form onChange={() => setError('')} onSubmit={send} className={`${card} space-y-4 p-5 sm:p-8`} data-testid="ticket-form">
      <button type="button" onClick={() => onDone(null)} data-testid="ticket-form-back" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[var(--look-action,#245b46)] hover:underline"><ArrowLeft className="size-4" aria-hidden />My tickets</button>
      <h1 className="!mt-1 text-xl font-semibold">Raise a ticket to the WLYL team</h1>
      <label className="block font-medium">What is it about?
        <select required value={f.category} onChange={e => set({ category: e.target.value })} data-testid="ticket-category" className={input}>
          <option value="" disabled>Choose one</option>
          {categoriesFor(role).map(c => <option key={c} value={c}>{TICKET_CATEGORY_LABEL[c]}</option>)}
        </select>
      </label>
      <label className="block font-medium">Problem in one line
        <input required minLength={5} maxLength={120} value={f.subject} onChange={e => set({ subject: e.target.value })} data-testid="ticket-subject" className={input} />
      </label>
      <label className="block font-medium">What happened?
        <textarea required minLength={10} maxLength={3000} rows={5} value={f.description} onChange={e => set({ description: e.target.value })} data-testid="ticket-description" className={input} placeholder="Which screen, what you did, and what you saw" />
      </label>
      {role !== 'student' && (
        <label className="block font-medium">Phone number to call you on <span className="font-normal text-[var(--look-text,#5d6b63)]">(optional)</span>
          <input type="tel" maxLength={20} value={f.phone} onChange={e => set({ phone: e.target.value })} data-testid="ticket-phone" className={input} />
          <span className="mt-1 block text-sm font-normal text-[var(--look-text,#5d6b63)]">Leave it empty and we will use the contact your school has for you.</span>
        </label>
      )}
      {role === 'school-admin' && (
        <label className="flex items-center gap-2.5 font-medium"><input type="checkbox" checked={f.urgent} onChange={e => set({ urgent: e.target.checked })} data-testid="ticket-urgent" className="size-5 accent-[#245b46]" />Urgent: this is stopping work at school</label>
      )}
      <p className="text-sm text-[var(--look-text,#5d6b63)]">{asked.length ? 'We will send your chat with this ticket, so you don’t have to repeat it. ' : ''}Never write a password or OTP here.</p>
      {error && <p role="alert" className="rounded-lg bg-[var(--look-bad-soft,#fdeceb)] px-3 py-2 text-sm text-[var(--look-bad,#8f1d16)]" data-testid="ticket-error">{error}</p>}
      <button type="submit" disabled={busy} data-testid="ticket-submit" className={primary}>{busy ? 'Sending…' : 'Raise ticket'}</button>
    </form>
  )
}

function Ticket({ role, id, onBack }: { role: SupportRole; id: string; onBack: () => void }) {
  const url = `/api/support/tickets/${encodeURIComponent(id)}`
  const [t, setT] = useState<TicketView | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    call<{ ticket: TicketView }>(`${url}?role=${role}`).then(d => { if (live) setT(d.ticket) }).catch(e => { if (live) setError(text(e)) })
    return () => { live = false }
  }, [url, role])

  async function act(body: { action: 'reply'; message: string } | { action: 'close' }) {
    setBusy(true); setError('')
    try { setT((await call<{ ticket: TicketView }>(url, { role, ...body })).ticket); setMessage('') }
    catch (e) { setError(text(e)) } finally { setBusy(false) }
  }

  return (
    <article className={`${card} p-5 sm:p-8`} data-testid="ticket-view">
      <button type="button" onClick={onBack} data-testid="ticket-back" className="mb-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[var(--look-action,#245b46)] hover:underline"><ArrowLeft className="size-4" aria-hidden />My tickets</button>
      {!t ? (error ? <p role="alert">{error === 'Not found' ? 'This ticket could not be found.' : error}</p> : <div className="h-40 animate-pulse rounded-xl bg-[var(--look-wash,#e9eeea)]" role="status" aria-label="Loading ticket" />) : (
        <>
          <div className="flex flex-wrap items-center gap-3"><p className="font-semibold text-[var(--look-action,#245b46)]">{t.no}</p><Status s={t.status} /></div>
          <h1 className="mt-1 text-xl font-semibold">{t.subject}</h1>
          <p className="mt-1 text-sm text-[var(--look-text,#5d6b63)]">{TICKET_CATEGORY_LABEL[t.category]} · raised {when(t.created_at)}{role === 'school-admin' ? ` by ${t.raised_by}` : ''}</p>
          <ol className="mt-5 space-y-3">
            <Bubble mine name={role === 'school-admin' ? t.raised_by : 'You'} at={t.created_at} body={t.description} />
            {t.messages.map(m => <Bubble key={m.id} mine={m.from === 'user'} name={m.from === 'user' && role !== 'school-admin' ? 'You' : m.name} at={m.created_at} body={m.body} />)}
          </ol>
          {t.status === 'resolved' && (
            <div className="mt-5 rounded-xl bg-[var(--look-good-soft,#dff3e6)] p-4" data-testid="ticket-confirm">
              <p className="font-semibold text-[var(--look-good,#1c5b39)]">Is your problem solved?</p>
              <p className="mt-0.5 text-sm text-[var(--look-good,#1c5b39)]">If not, write below what is still wrong and we will look again. With no reply, this ticket closes after {AUTO_CLOSE_DAYS} days.</p>
              <button type="button" disabled={busy} onClick={() => void act({ action: 'close' })} data-testid="ticket-confirm-solved" className={`${primary} mt-3`}>Yes, close the ticket</button>
            </div>
          )}
          {error && <p role="alert" className="mt-4 rounded-lg bg-[var(--look-bad-soft,#fdeceb)] px-3 py-2 text-sm text-[var(--look-bad,#8f1d16)]">{error}</p>}
          {t.status === 'closed' ? <p className="mt-5 text-sm text-[var(--look-text,#5d6b63)]" data-testid="ticket-closed">This ticket is closed. If you need more help, raise a new one.</p> : (
            <form className="mt-5" onSubmit={e => { e.preventDefault(); if (message.trim()) void act({ action: 'reply', message }) }}>
              <label className="block font-medium">Add a message<textarea rows={3} maxLength={3000} disabled={busy} value={message} onChange={e => setMessage(e.target.value)} data-testid="ticket-reply" className={input} /></label>
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="submit" disabled={busy || !message.trim()} data-testid="ticket-reply-send" className={primary}>Send</button>
                {t.status !== 'resolved' && <button type="button" disabled={busy} onClick={() => void act({ action: 'close' })} data-testid="ticket-close" className={secondary}>It’s solved, close the ticket</button>}
              </div>
            </form>
          )}
        </>
      )}
    </article>
  )
}

function Bubble({ mine, name, at, body }: { mine?: boolean; name: string; at: string; body: string }) {
  return (
    <li className={`w-fit max-w-[92%] rounded-2xl px-4 py-3 ${mine ? 'ml-auto bg-[var(--look-wash,#eef4f0)]' : 'bg-[var(--look-wash,#f3f1ea)]'}`}>
      <p className="text-xs font-semibold text-[var(--look-text,#5d6b63)]">{name} · {when(at)}</p>
      <p className="mt-0.5 whitespace-pre-wrap break-words leading-7">{body}</p>
    </li>
  )
}
