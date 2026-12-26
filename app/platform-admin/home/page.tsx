'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { LATE_HOURS, TICKET_TEAM_LABEL, type TicketTeam } from '@/lib/support/rules'
import { useStaff } from '../components/StaffContext'

// Platform Admin → Home, for founders and managers: only what needs them. The teams do the rest from their own screens.

type School = { id: number; name: string }
type Data = {
  decisions: { id: number; no: string; subject: string; school_name: string; team: TicketTeam; priority: string; note: string | null }[]
  teams: { team: TicketTeam; open: number; unowned: number; late: number }[]
  plans: (School & { end_date: string; request: 'open' | 'contacted' | null; ended: boolean })[]
  setup: (School & { created_at: string })[]
  schools: { active: number; added: number }
}
const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })
const SHOWN = 6

function Card({ title, count, empty, id, children }: { title: string; count: number; empty: string; id: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-white p-5 shadow-xs" data-testid={`home-${id}`}>
      <h2 className="font-semibold text-gray-900">{title}{count > 0 && ` (${count})`}</h2>
      {count ? children : <p className="mt-2 text-sm text-gray-500">{empty}</p>}
    </section>
  )
}

export default function HomePage() {
  const { can } = useStaff()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    fetch('/api/platform/overview', { cache: 'no-store' }).then(async r => { if (!r.ok) throw new Error(); const d = await r.json() as Data; if (live) setData(d) })
      .catch(() => { if (live) setError('Could not load your page. Refresh to try again.') })
    return () => { live = false }
  }, [])
  if (!data) return <p className="p-6 text-sm text-gray-500" role={error ? 'alert' : 'status'}>{error || 'Loading…'}</p>
  const { decisions, teams, plans, setup, schools } = data

  return (
    <div className="max-w-6xl space-y-5 p-6" data-testid="staff-home">
      <div><h1 className="text-xl font-bold text-gray-900">Home</h1>
        <p className="mt-1 text-sm text-gray-500">{schools.active} active schools, {schools.added} added this month.</p></div>

      <Card id="decisions" title="Waiting for your decision" count={decisions.length} empty="Nothing is waiting for you.">
        <ul className="mt-3 divide-y divide-gray-100">{decisions.map(d => (
          <li key={d.id}><Link href={`/platform-admin/support?ticket=${d.id}`} data-testid={`home-decision-${d.id}`} className="block rounded-lg px-2 py-3 hover:bg-gray-50">
            <span className="flex flex-wrap items-center gap-2"><b className="text-gray-900">{d.subject}</b>{d.priority === 'urgent' && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-medium text-white">Urgent</span>}</span>
            <span className="block text-sm text-gray-500">{d.no} · {d.school_name} · {TICKET_TEAM_LABEL[d.team]} team</span>
            {d.note && <span className="mt-1 line-clamp-2 block text-sm text-gray-800">{d.note}</span>}
          </Link></li>))}</ul>
      </Card>

      <section className="rounded-2xl border border-border bg-white p-5 shadow-xs" data-testid="home-teams">
        <h2 className="font-semibold text-gray-900">Tickets by team</h2>
        <p className="text-sm text-gray-500">Late means no progress for {LATE_HOURS.normal} hours, or {LATE_HOURS.urgent} hours when urgent.</p>
        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-80 text-left text-sm">
          <thead className="text-gray-500"><tr><th className="py-2 font-medium">Team</th><th className="py-2 text-right font-medium">Open</th><th className="py-2 text-right font-medium">No owner</th><th className="py-2 text-right font-medium">Late</th></tr></thead>
          <tbody className="divide-y divide-gray-100 tabular-nums">{teams.map(t => (
            <tr key={t.team} data-testid={`home-team-${t.team}`}><td className="py-2"><Link href={`/platform-admin/support?team=${t.team}`} className="text-primary hover:underline">{TICKET_TEAM_LABEL[t.team]}</Link></td>
              <td className="py-2 text-right">{t.open}</td><td className="py-2 text-right">{t.unowned}</td><td className={`py-2 text-right ${t.late ? 'font-semibold text-red-700' : ''}`}>{t.late}</td></tr>))}</tbody>
        </table></div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card id="plans" title="Plans ending in 30 days or ended" count={plans.length} empty="No plan ends in the next 30 days.">
          <ul className="mt-3 space-y-2 text-sm">{plans.slice(0, SHOWN).map(p => (
            <li key={p.id} className="flex flex-wrap justify-between gap-x-3"><Link href={`/platform-admin/schools/${p.id}`} className="text-primary hover:underline">{p.name}</Link>
              <span className={p.ended ? 'text-red-700' : 'text-gray-600'}>{p.ended ? 'Ended' : 'Ends'} {day(p.end_date)} · {p.request === 'contacted' ? 'contacted' : p.request === 'open' ? 'asked to renew' : 'not asked yet'}</span></li>))}</ul>
          {can('renewals') && <Link href="/platform-admin/renewals" className="mt-3 inline-block text-sm text-primary hover:underline">Open renewals</Link>}
        </Card>
        <Card id="setup" title="Schools not set up yet" count={setup.length} empty="Every school has teachers and students.">
          <p className="mt-1 text-sm text-gray-500">No teachers or no students added.</p>
          <ul className="mt-3 space-y-2 text-sm">{setup.slice(0, SHOWN).map(s => (
            <li key={s.id} className="flex flex-wrap justify-between gap-x-3"><Link href={`/platform-admin/schools/${s.id}`} className="text-primary hover:underline">{s.name}</Link><span className="text-gray-600">Added {day(s.created_at)}</span></li>))}</ul>
          <Link href="/platform-admin" className="mt-3 inline-block text-sm text-primary hover:underline">Open schools</Link>
        </Card>
      </div>
    </div>
  )
}
