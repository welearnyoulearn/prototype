'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ROLES, can as roleCan, type StaffRole } from '@/lib/staff/roles'
import { useStaff } from '../components/StaffContext'
import { DESK_STATUS_LABEL, ESCALATION_LABEL, ESCALATION_LEVELS, SUPPORT_ROLES, TICKET_CATEGORY_LABEL, TICKET_TEAMS, TICKET_TEAM_LABEL, nextLevel, type EscalationLevel, type TicketTeam, type SupportRole, type TicketCategory, type TicketMessage, type TicketPriority, type TicketStatus } from '@/lib/support/rules'
import { Loading } from '@/components/ui/loading'
import { EmptyState } from '@/components/ui/empty-state'
import { Inbox } from 'lucide-react'

// Platform Admin → Support Tickets: the queue, one ticket with who to contact, and reported AI answers.

type Row = { id: number; no: string; subject: string; category: TicketCategory; status: TicketStatus; priority: TicketPriority; role: SupportRole; raised_by: string; source: 'web' | 'app'; handled_by: string | null; created_at: string; updated_at: string; school_name: string; team: TicketTeam; escalated_to: EscalationLevel | null; assigned_to: number | null; assigned_name: string | null }
type Person = { id: number; full_name: string | null; status: string; platform_role: StaffRole | null }
type Change = { status?: TicketStatus; priority?: TicketPriority; team?: TicketTeam; assigned_to?: number | null; escalated_to?: EscalationLevel | null }
type Detail = Row & {
  description: string; asked: { q: string; a: string }[] | null; messages: TicketMessage[]; phone: string | null; email: string | null; school_phone: string | null; school_email: string | null
  grade: string | null; section: string | null; roll_number: string | null; parent_name: string | null; parent_phone: string | null; parent_email: string | null
}
type AiReport = { kind: 'help' | 'student'; id: number; source: string; role: string; question: string | null; content: string; reason: string; note: string | null; created_at: string; school_name: string | null }
type Tab = 'active' | 'resolved' | 'closed' | 'all' | 'ai'
const TABS: { key: Tab; label: string }[] = [{ key: 'active', label: 'To do' }, { key: 'resolved', label: 'Resolved' }, { key: 'closed', label: 'Closed' }, { key: 'all', label: 'All' }, { key: 'ai', label: 'Reported AI answers' }]
const ROLE_LABEL: Record<SupportRole, string> = { 'school-admin': 'School office', teacher: 'Teacher', parent: 'Parent', student: 'Student' }
const STATUS_STYLE: Record<TicketStatus, string> = {
  open: 'bg-red-50 text-red-700', in_progress: 'bg-blue-50 text-blue-700', waiting: 'bg-amber-50 text-amber-800', resolved: 'bg-green-50 text-green-700', closed: 'bg-gray-100 text-gray-600',
}
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
const Status = ({ s }: { s: TicketStatus }) => <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[s]}`} data-testid="desk-status">{DESK_STATUS_LABEL[s]}</span>

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const d = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) throw new Error(d.error ?? 'Something went wrong')
  return d
}
const patch = (body: object): RequestInit => ({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const text = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

const SELECT = 'h-9 rounded-md border border-input bg-white px-3 text-sm'

// useSearchParams needs a Suspense boundary for the production build.
export default function SupportDesk() {
  return <Suspense><Desk /></Suspense>
}

function Desk() {
  const { can, role: myRole } = useStaff()
  // Links from Home open a ticket or a team directly.
  const link = useSearchParams()
  const seesAll = can('tickets.all')
  const [view, setView] = useState('')
  const [team, setTeam] = useState(link.get('team') ?? '')
  const [people, setPeople] = useState<Person[]>([])
  const [tab, setTab] = useState<Tab>('active')
  const [role, setRole] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [counts, setCounts] = useState<Partial<Record<TicketStatus, number>>>({})
  const [reports, setReports] = useState<AiReport[] | null>(null)
  const [openId, setOpenId] = useState<number | null>(Number(link.get('ticket')) || null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      if (tab === 'ai') setReports((await call<{ reports: AiReport[] }>('/api/platform/ai-reports')).reports)
      else {
        const d = await call<{ tickets: Row[]; counts: typeof counts }>(`/api/platform/tickets?${new URLSearchParams({ status: tab, role, q, view, team })}`)
        setRows(d.tickets); setCounts(d.counts)
      }
      setError('')
    } catch (e) { setError(text(e)) }
  }, [tab, role, q, view, team])
  useEffect(() => { call<Person[]>('/api/platform/admins').then(p => setPeople(p.filter(x => x.status === 'active' && roleCan(x.platform_role, 'tickets')))).catch(() => {}) }, [])
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t) }, [load])

  async function reviewed(r: AiReport) {
    try { await call('/api/platform/ai-reports', patch({ kind: r.kind, id: r.id })); await load() } catch (e) { setError(text(e)) }
  }
  const todo = (counts.open ?? 0) + (counts.in_progress ?? 0) + (counts.waiting ?? 0)

  return (
    <div className="max-w-6xl p-6" data-testid="support-desk">
      <h1 className="text-xl font-bold text-gray-900">Support Tickets</h1>
      <p className="mt-1 text-sm text-gray-500">Problems raised from WLYL Help by schools, teachers, parents and students. Answer here, or call them, then resolve the ticket.{!seesAll && ' You see your team’s tickets and the ones given to you.'}</p>
      <div className="mt-5 flex flex-wrap gap-2" role="tablist">
        {TABS.filter(t => t.key !== 'ai' || can(['tickets.all', 'content'])).map(t => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} data-testid={`desk-tab-${t.key}`} onClick={() => { setTab(t.key); setOpenId(null); setRows(null) }}
            className={`rounded-full border px-3 py-1.5 text-sm ${tab === t.key ? 'border-primary bg-primary text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{t.label}{t.key === 'active' && todo ? ` (${todo})` : ''}</button>
        ))}
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {tab === 'ai' ? (
        !reports ? <Loading inline /> : !reports.length ? <p className="mt-6 text-sm text-gray-500" data-testid="ai-reports-empty">No reported answers to check.</p> : (
          <ul className="mt-5 space-y-3">{reports.map(r => (
            <li key={`${r.kind}-${r.id}`} className="rounded-2xl border border-border bg-white p-4 text-sm shadow-xs" data-testid={`ai-report-${r.kind}-${r.id}`}>
              <p className="text-gray-500"><b className="capitalize text-gray-900">{r.reason}</b> · {r.source === 'help' ? 'Help chat' : r.source === 'tutor' ? 'AI tutor' : 'Quiz hint'} · {r.role} · {r.school_name ?? 'No school'} · {when(r.created_at)}</p>
              {r.question && <p className="mt-2 font-medium">{r.question}</p>}
              <p className="mt-1 whitespace-pre-wrap">{r.content}</p>
              {r.note && <p className="mt-1 text-gray-600">Note: {r.note}</p>}
              <Button size="sm" variant="outline" className="mt-3" onClick={() => void reviewed(r)} data-testid={`ai-report-done-${r.kind}-${r.id}`}>Mark as checked</Button>
            </li>))}</ul>
        )
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-3">
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Ticket number, school, name or title" aria-label="Find a ticket" className="max-w-sm bg-white" data-testid="desk-search" />
            <select value={role} onChange={e => setRole(e.target.value)} aria-label="Who raised it" data-testid="desk-role" className={SELECT}>
              <option value="">Everyone</option>{SUPPORT_ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
            <select value={view} onChange={e => setView(e.target.value)} aria-label="Whose tickets" data-testid="desk-view" className={SELECT}>
              <option value="">Any owner</option><option value="mine">Mine</option><option value="unassigned">Nobody’s yet</option><option value="escalated">All passed up</option>{myRole && ESCALATION_LEVELS.some(l => l === myRole) && <option value="for_me">Passed up to me</option>}
            </select>
            {seesAll && <select value={team} onChange={e => setTeam(e.target.value)} aria-label="Team" data-testid="desk-team-filter" className={SELECT}>
              <option value="">All teams</option>{TICKET_TEAMS.map(t => <option key={t} value={t}>{TICKET_TEAM_LABEL[t]}</option>)}
            </select>}
          </div>
          <div className={`mt-4 grid items-start gap-4 ${openId ? 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : ''}`}>
            {!rows ? <Loading inline /> : !rows.length ? <EmptyState icon={Inbox} className="rounded-2xl border border-border bg-card py-14 shadow-xs" title="No tickets here." data-testid="desk-empty" /> : (
              <ul className={`space-y-2 ${openId ? 'hidden lg:block' : ''}`}>{rows.map(r => (
                <li key={r.id}>
                  <button type="button" onClick={() => setOpenId(r.id)} data-testid={`desk-ticket-${r.id}`} className={`w-full rounded-xl border bg-white p-4 text-left hover:border-primary/25 ${openId === r.id ? 'border-primary' : 'border-gray-200'}`}>
                    <span className="flex flex-wrap items-center gap-2 text-sm"><b>{r.no}</b><Status s={r.status} />{r.priority === 'urgent' && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-medium text-white">Urgent</span>}<Escalated to={r.escalated_to} /><span className="ml-auto text-xs text-gray-500">{when(r.updated_at)}</span></span>
                    <span className="mt-1 block font-medium text-gray-900">{r.subject}</span>
                    <span className="block text-sm text-gray-500">{r.school_name} · {ROLE_LABEL[r.role]}: {r.raised_by} · {TICKET_CATEGORY_LABEL[r.category]}</span>
                    <span className="block text-sm text-gray-500">{TICKET_TEAM_LABEL[r.team]} team · {r.assigned_name ?? 'Nobody yet'}</span>
                  </button>
                </li>))}</ul>
            )}
            {openId && <TicketPanel key={openId} id={openId} people={people} onClose={() => setOpenId(null)} onChanged={load} />}
          </div>
        </>
      )}
    </div>
  )
}

function Escalated({ to }: { to: EscalationLevel | null }) {
  return to && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900" data-testid="desk-escalated">With {ESCALATION_LABEL[to].toLowerCase()}</span>
}

function Contact({ label, name, phone, email }: { label: string; name: string; phone: string | null; email: string | null }) {
  return (
    <div><p className="text-xs text-gray-500">{label}</p><p className="font-medium">{name}</p>
      {phone && <a href={`tel:${phone.replace(/\s+/g, '')}`} className="block text-primary hover:underline">{phone}</a>}
      {email && <a href={`mailto:${email}`} className="block break-all text-primary hover:underline">{email}</a>}
      {!phone && !email && <p className="text-gray-500">No contact saved</p>}
    </div>
  )
}

function TicketPanel({ id, people, onClose, onChanged }: { id: number; people: Person[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const me = useStaff()
  const [t, setT] = useState<Detail | null>(null)
  const [message, setMessage] = useState('')
  const [internal, setInternal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    call<{ ticket: Detail }>(`/api/platform/tickets/${id}`).then(d => { if (live) setT(d.ticket) }).catch(e => { if (live) setError(text(e)) })
    return () => { live = false }
  }, [id])

  async function save(change: Change, withMessage = true) {
    setBusy(true); setError('')
    try {
      const m = withMessage ? message.trim() : ''
      // Passing it up always goes with a private note.
      const d = await call<{ ticket: Detail | null }>(`/api/platform/tickets/${id}`, patch({ ...change, ...(m && { message: m, internal: internal || !!change.escalated_to }) }))
      // Handed to another team: it is no longer this person's to see.
      if (!d.ticket) { onClose(); return await onChanged() }
      setT(d.ticket)
      if (m) { setMessage(''); setInternal(false) }
      await onChanged()
    } catch (e) { setError(text(e)) } finally { setBusy(false) }
  }

  if (!t) return <div className="rounded-2xl border border-border bg-white p-5 text-sm shadow-xs">{error || 'Loading…'}</div>
  const child = t.role === 'student'
  const up = nextLevel(t.escalated_to)
  return (
    <section className="rounded-2xl border border-border bg-white p-5 shadow-xs" data-testid="desk-detail">
      <div className="flex flex-wrap items-center gap-2"><b>{t.no}</b><Status s={t.status} /><Escalated to={t.escalated_to} />
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose} data-testid="desk-close-panel">Close panel</Button></div>
      <h2 className="mt-1 text-lg font-semibold">{t.subject}</h2>
      <p className="text-sm text-gray-500">{TICKET_CATEGORY_LABEL[t.category]} · from the {t.source === 'app' ? 'mobile app' : 'website'} · {when(t.created_at)}{t.handled_by ? ` · handled by ${t.handled_by}` : ''}</p>
      <div className="mt-4 grid gap-4 rounded-lg bg-gray-50 p-4 text-sm sm:grid-cols-2" data-testid="desk-contact">
        {child ? <Contact label={`Parent of ${t.raised_by}${t.grade ? `, Class ${t.grade}-${t.section}` : ''}${t.roll_number ? ` (${t.roll_number})` : ''}`} name={t.parent_name ?? 'Parent'} phone={t.parent_phone} email={t.parent_email} />
          : <Contact label={ROLE_LABEL[t.role]} name={t.raised_by} phone={t.phone} email={t.email} />}
        <Contact label="School" name={t.school_name} phone={t.school_phone} email={t.school_email} />
        {child && <p className="text-xs text-gray-600 sm:col-span-2">This was raised by a student. Contact the parent or the school, not the child.</p>}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3 text-sm">
        <label>Team<select className={`mt-1 block ${SELECT}`} disabled={busy} value={t.team} onChange={e => void save({ team: e.target.value as TicketTeam }, false)} data-testid="desk-team">
          {TICKET_TEAMS.map(x => <option key={x} value={x}>{TICKET_TEAM_LABEL[x]}</option>)}</select></label>
        <label>Owner<select className={`mt-1 block max-w-64 ${SELECT}`} disabled={busy} value={t.assigned_to ?? ''} onChange={e => void save({ assigned_to: Number(e.target.value) || null }, false)} data-testid="desk-owner">
          <option value="">Nobody yet</option>
          {t.assigned_to && !people.some(p => p.id === t.assigned_to) && <option value={t.assigned_to}>{t.assigned_name}</option>}
          {people.map(p => <option key={p.id} value={p.id}>{p.full_name ?? 'WLYL team'}{p.platform_role ? ` – ${ROLES[p.platform_role].label}` : ''}</option>)}</select></label>
        {t.assigned_to !== me.id && t.status !== 'closed' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void save({ assigned_to: me.id }, false)} data-testid="desk-take">Take it</Button>}
        {me.can('demo') && <Link href={`/platform-admin/demo?role=${t.role}`} className="py-2 text-primary hover:underline" data-testid="desk-demo">Try it in the demo school</Link>}
      </div>
      <ol className="mt-4 space-y-3 text-sm">
        <Message name={t.raised_by} at={t.created_at} body={t.description} />
        {t.messages.map(m => <Message key={m.id} name={m.name} at={m.created_at} body={m.body} team={m.from === 'support'} internal={m.internal} />)}
      </ol>
      {!!t.asked?.length && (
        <details className="mt-4 rounded-lg border border-gray-200 p-3 text-sm"><summary className="cursor-pointer font-medium">What they asked the help chat ({t.asked.length})</summary>
          {t.asked.map((a, i) => <div key={i} className="mt-2"><p className="font-medium">{a.q}</p><p className="whitespace-pre-wrap text-gray-600">{a.a || 'No answer found'}</p></div>)}</details>
      )}
      <label className="mt-5 block text-sm font-medium">{internal ? 'Private note' : 'Reply'}
        <Textarea rows={3} maxLength={3000} disabled={busy} value={message} onChange={e => setMessage(e.target.value)} className="mt-1" data-testid="desk-message" /></label>
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={internal} onChange={e => setInternal(e.target.checked)} data-testid="desk-internal" />Private note for the WLYL team only</label>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="desk-error">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {t.status !== 'closed' || internal ? <Button size="sm" disabled={busy || !message.trim()} onClick={() => void save({})} data-testid="desk-send">{internal ? 'Save note' : 'Send reply'}</Button> : null}
        {t.status !== 'closed' && !internal && <>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void save({ status: 'waiting' })} data-testid="desk-ask">Send and wait for answer</Button>
          {t.status !== 'resolved' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void save({ status: 'resolved' })} data-testid="desk-resolve">Send and mark solved</Button>}
        </>}
        {t.status === 'open' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ status: 'in_progress' }, false)} data-testid="desk-start">Start work</Button>}
        {t.status === 'closed' ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void save({ status: 'in_progress' }, false)} data-testid="desk-reopen">Reopen</Button>
          : <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ status: 'closed' }, false)} data-testid="desk-close">Close ticket</Button>}
        {t.status !== 'closed' && up && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ escalated_to: up })} data-testid="desk-escalate">Pass up to {ESCALATION_LABEL[up].toLowerCase()}</Button>}
        {t.escalated_to && me.can('tickets.all') && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ escalated_to: null }, false)} data-testid="desk-deescalate">Give back to the team</Button>}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ priority: t.priority === 'urgent' ? 'normal' : 'urgent' }, false)} data-testid="desk-priority">{t.priority === 'urgent' ? 'Not urgent' : 'Mark urgent'}</Button>
      </div>
    </section>
  )
}

function Message({ name, at, body, team, internal }: { name: string; at: string; body: string; team?: boolean; internal?: boolean }) {
  return (
    <li className={`rounded-lg p-3 ${internal ? 'border border-dashed border-amber-400 bg-amber-50' : team ? 'ml-6 bg-primary-soft' : 'mr-6 bg-gray-100'}`}>
      <p className="text-xs text-gray-500">{name} · {when(at)}{internal ? ' · Private note' : ''}</p>
      <p className="mt-0.5 whitespace-pre-wrap break-words">{body}</p>
    </li>
  )
}
