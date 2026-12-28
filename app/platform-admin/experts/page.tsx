'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/use-confirm'

// Platform Admin → Experts (#666, #671): WLYL checks each psychologist, tutor and career counsellor before families can
// book them. Add → send the invite link → check a photo ID, the degree, the experience, the RCI register (psychologists)
// and the police verification certificate → add the Cashfree vendor id → Approve. Only that each check was done is kept:
// never an ID number or a copy. Payments lists refunds due first, then payouts that failed.

type Expert = {
  id: number; kind: 'psychologist' | 'tutor' | 'career_counsellor'; name: string; email: string; phone: string | null; qualification: string | null
  subjects: string[]; rciNumber: string | null; rciVerified: boolean; policeVerified: boolean; rulesAccepted: boolean
  sessionFeePaise: number | null; vendorId: string | null; commissionPct: number; status: 'pending' | 'approved' | 'suspended'
  teachesAtSchoolId: number | null; teachesAtSchool: string | null; note: string | null; title: string; signedUp: boolean; inviteOpen: boolean
  blockers: string[]; approvalBlockers: string[]
  experienceYears: number | null; idChecked: boolean; qualificationChecked: boolean; experienceChecked: boolean
}
type Payment = {
  id: number; purpose: 'session' | 'tuition'; month: string | null; amountPaise: number; commissionPaise: number; paidAt: string | null
  split: string; splitError: string | null; refund: string; refundNote: string | null; orderId: string | null; expert: string; parent: string
}
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm'

export default function PlatformExpertsPage() {
  const { confirm, ConfirmDialog } = useConfirm()
  const [experts, setExperts] = useState<Expert[] | null>(null)
  const [payments, setPayments] = useState<Payment[]>([])
  const [error, setError] = useState('')
  const [invite, setInvite] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const [add, setAdd] = useState({ kind: 'psychologist', name: '', email: '', phone: '', qualification: '', subjects: '', rciNumber: '' })
  const reload = () => setReloadKey(k => k + 1)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetch('/api/platform/experts', { cache: 'no-store' }), fetch('/api/platform/experts/payments', { cache: 'no-store' })])
      .then(async ([a, b]) => {
        if (cancelled) return
        if (!a.ok || !b.ok) throw new Error()
        setExperts((await a.json() as { experts: Expert[] }).experts)
        setPayments((await b.json() as { payments: Payment[] }).payments)
      })
      .catch(() => { if (!cancelled) setError('Could not load experts.') })
    return () => { cancelled = true }
  }, [reloadKey])

  async function send(url: string, method: string, body?: unknown): Promise<Record<string, unknown> | null> {
    setBusy(true); setError('')
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      const json = await res.json().catch(() => ({})) as Record<string, unknown>
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Something went wrong')
      reload()
      return json
    } catch (err) {
      setError((err as Error).message)
      return null
    } finally { setBusy(false) }
  }

  async function addExpert() {
    const r = await send('/api/platform/experts', 'POST', {
      kind: add.kind, name: add.name, email: add.email, phone: add.phone.trim() || null, qualification: add.qualification.trim() || null,
      subjects: add.subjects.split(',').map(s => s.trim()).filter(Boolean), rciNumber: add.rciNumber.trim() || null,
    })
    if (r) {
      setInvite(String(r.inviteUrl))
      setAdd({ kind: add.kind, name: '', email: '', phone: '', qualification: '', subjects: '', rciNumber: '' })
    }
  }

  const due = payments.filter(p => p.refund === 'due')
  const failed = payments.filter(p => p.split === 'failed' && p.refund === 'none')

  return (
    <div className="min-h-screen bg-gray-50">
      {ConfirmDialog}
      <div className="border-b border-gray-200 bg-white px-6 py-4">
        <h1 className="text-lg font-bold text-gray-900">Experts</h1>
        <p className="text-sm text-gray-500">Psychologists, tutors and career counsellors families can book. Only approved experts with every check done show to parents.</p>
      </div>
      <div className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="experts-admin-error">{error}</p>}
        {invite && (
          <div className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" data-testid="experts-admin-invite">
            <p className="font-medium">Send this sign-up link to the expert. It works once, for 7 days.</p>
            <p className="mt-1 break-all font-mono text-xs">{invite}</p>
            <Button size="sm" variant="outline" className="mt-2" data-testid="experts-admin-copy-invite" onClick={() => navigator.clipboard?.writeText(invite)}>Copy link</Button>
          </div>
        )}

        {(due.length > 0 || failed.length > 0) && (
          <section className="rounded-lg border border-amber-200 bg-white" data-testid="experts-admin-money">
            <h2 className="border-b border-amber-100 px-4 py-3 font-semibold text-gray-900">Money to sort out</h2>
            <ul className="divide-y divide-gray-100">
              {due.map(p => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" data-testid={`experts-admin-refund-${p.id}`}>
                  <span>Refund {rupees(p.amountPaise)} to {p.parent} ({p.purpose === 'session' ? 'session' : `tuition ${p.month}`} with {p.expert}). {p.refundNote}. Cashfree order {p.orderId}.</span>
                  <Button size="sm" disabled={busy} data-testid={`experts-admin-refunded-${p.id}`}
                    onClick={async () => { if (await confirm('Only press this after you have refunded the family in the Cashfree dashboard.', { title: 'Mark as refunded?', confirmText: 'I refunded it' })) send(`/api/platform/experts/payments/${p.id}`, 'PATCH', { action: 'refunded' }) }}>
                    Mark refunded
                  </Button>
                </li>
              ))}
              {failed.map(p => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" data-testid={`experts-admin-split-${p.id}`}>
                  <span>Payout to {p.expert} for {rupees(p.amountPaise - p.commissionPaise)} did not go through: {p.splitError}</span>
                  <Button size="sm" variant="outline" disabled={busy} data-testid={`experts-admin-retry-${p.id}`}
                    onClick={() => send(`/api/platform/experts/payments/${p.id}`, 'PATCH', { action: 'retry_split' })}>Try payout again</Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-lg border border-gray-200 bg-white p-4" data-testid="experts-admin-add">
          <h2 className="mb-3 font-semibold text-gray-900">Add an expert</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <select className={input} value={add.kind} onChange={e => setAdd({ ...add, kind: e.target.value })} data-testid="experts-admin-add-kind" aria-label="Kind">
              <option value="psychologist">Psychologist</option><option value="tutor">Tutor</option><option value="career_counsellor">Career counsellor</option>
            </select>
            <input className={input} placeholder="Full name" value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} data-testid="experts-admin-add-name" />
            <input className={input} placeholder="Email" type="email" value={add.email} onChange={e => setAdd({ ...add, email: e.target.value })} data-testid="experts-admin-add-email" />
            <input className={input} placeholder="Mobile (optional)" value={add.phone} onChange={e => setAdd({ ...add, phone: e.target.value })} data-testid="experts-admin-add-phone" />
            <input className={input} placeholder="Qualification, e.g. MPhil Clinical Psychology" value={add.qualification} onChange={e => setAdd({ ...add, qualification: e.target.value })} data-testid="experts-admin-add-qualification" />
            {add.kind === 'psychologist'
              ? <input className={input} placeholder="RCI registration number (if any)" value={add.rciNumber} onChange={e => setAdd({ ...add, rciNumber: e.target.value })} data-testid="experts-admin-add-rci" />
              : <input className={input} placeholder="Subjects, comma separated" value={add.subjects} onChange={e => setAdd({ ...add, subjects: e.target.value })} data-testid="experts-admin-add-subjects" />}
          </div>
          <Button className="mt-3" disabled={busy || !add.name || !add.email} onClick={addExpert} data-testid="experts-admin-add-submit">Add and make invite link</Button>
        </section>

        <section className="rounded-lg border border-gray-200 bg-white" data-testid="experts-admin-list">
          <h2 className="border-b border-gray-100 px-4 py-3 font-semibold text-gray-900">Experts</h2>
          {!experts && !error && <p className="px-4 py-3 text-sm text-gray-500">Loading…</p>}
          {experts?.length === 0 && <p className="px-4 py-3 text-sm text-gray-500">No experts yet.</p>}
          <ul className="divide-y divide-gray-100">
            {experts?.map(e => (
              <li key={e.id} className="px-4 py-3" data-testid={`experts-admin-row-${e.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-gray-900">{e.name} <span className="text-sm font-normal text-gray-500">· {e.title} · {e.email}</span></p>
                    <p className="text-xs text-gray-500">
                      {e.status === 'approved' ? 'Approved' : e.status === 'suspended' ? 'Suspended' : 'Waiting for checks'}
                      {!e.signedUp && (e.inviteOpen ? ' · invite sent' : ' · invite expired')}
                      {e.status !== 'approved' && e.approvalBlockers.length > 0 && ` · Checks left: ${e.approvalBlockers.length}`}
                      {e.blockers.length > 0 && ` · Not bookable: ${e.blockers.join(', ')}`}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setOpen(open === e.id ? null : e.id)} data-testid={`experts-admin-open-${e.id}`}>{open === e.id ? 'Close' : 'Check and edit'}</Button>
                </div>
                {open === e.id && <ExpertEditor e={e} busy={busy} send={send} onInvite={setInvite} confirm={confirm} />}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}

function ExpertEditor({ e, busy, send, onInvite, confirm }: {
  e: Expert; busy: boolean; send: (url: string, method: string, body?: unknown) => Promise<Record<string, unknown> | null>
  onInvite: (url: string) => void; confirm: ReturnType<typeof useConfirm>['confirm']
}) {
  const [d, setD] = useState({
    qualification: e.qualification ?? '', rciNumber: e.rciNumber ?? '', rciVerified: e.rciVerified, policeVerified: e.policeVerified,
    fee: e.sessionFeePaise ? String(e.sessionFeePaise / 100) : '', vendorId: e.vendorId ?? '', commission: String(e.commissionPct),
    school: e.teachesAtSchoolId ? String(e.teachesAtSchoolId) : '', note: e.note ?? '',
    years: e.experienceYears === null ? '' : String(e.experienceYears), idChecked: e.idChecked,
    qualificationChecked: e.qualificationChecked, experienceChecked: e.experienceChecked,
  })
  const save = (extra: Record<string, unknown> = {}) => send(`/api/platform/experts/${e.id}`, 'PATCH', {
    qualification: d.qualification.trim() || null, rciNumber: d.rciNumber.trim() || null, rciVerified: d.rciVerified, policeVerified: d.policeVerified,
    sessionFeeRupees: d.fee ? Number(d.fee) : null,
    experienceYears: d.years.trim() === '' ? null : Number(d.years), idChecked: d.idChecked,
    qualificationChecked: d.qualificationChecked, experienceChecked: d.experienceChecked,
    vendorId: d.vendorId.trim() || null, commissionPct: Number(d.commission), teachesAtSchoolId: d.school ? Number(d.school) : null,
    note: d.note.trim() || null, ...extra,
  })
  const label = 'block text-xs font-medium text-gray-600'
  return (
    <div className="mt-3 grid gap-3 rounded-md bg-gray-50 p-3 sm:grid-cols-2" data-testid={`experts-admin-editor-${e.id}`}>
      <label className={label}>Qualification<input className={input} value={d.qualification} onChange={x => setD({ ...d, qualification: x.target.value })} data-testid="experts-admin-qualification" /></label>
      {e.kind === 'psychologist' && <>
        <label className={label}>RCI registration number<input className={input} value={d.rciNumber} onChange={x => setD({ ...d, rciNumber: x.target.value })} data-testid="experts-admin-rci" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.rciVerified} onChange={x => setD({ ...d, rciVerified: x.target.checked })} data-testid="experts-admin-rci-verified" />
          I found this number on the RCI Central Rehabilitation Register (lets them use “Clinical psychologist”)</label>
      </>}
      <label className={label}>{e.kind === 'tutor' ? 'One-hour doubt session fee (₹, blank for none)' : 'Session fee (₹)'}
        <input className={input} inputMode="numeric" value={d.fee} onChange={x => setD({ ...d, fee: x.target.value })} data-testid="experts-admin-fee" /></label>
      <label className={label}>Years of experience<input className={input} inputMode="numeric" value={d.years} onChange={x => setD({ ...d, years: x.target.value })} data-testid="experts-admin-years" /></label>
      <fieldset className="space-y-2 rounded-md border border-gray-200 bg-white p-3 sm:col-span-2" data-testid="experts-admin-checks">
        <legend className="px-1 text-xs font-semibold text-gray-700">Checks before approval</legend>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.idChecked} onChange={x => setD({ ...d, idChecked: x.target.checked })} data-testid="experts-admin-id-checked" />
          I saw a photo ID (Aadhaar, PAN, passport or driving licence) on a video call and the face and name match. Don’t write the number down.</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.qualificationChecked} onChange={x => setD({ ...d, qualificationChecked: x.target.checked })} data-testid="experts-admin-qualification-checked" />
          I saw the degree certificate and it matches the qualification above</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.experienceChecked} onChange={x => setD({ ...d, experienceChecked: x.target.checked })} data-testid="experts-admin-experience-checked" />
          I saw proof of the years of experience (a letter from a school, clinic or coaching centre)</label>
        {e.approvalBlockers.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800" data-testid="experts-admin-checks-left">{e.approvalBlockers.map(b => <li key={b}>{b}</li>)}</ul>}
      </fieldset>
      {e.kind === 'tutor' && <label className={label}>School they teach at, if any (school id; they can never tutor its students)
        <input className={input} inputMode="numeric" value={d.school} onChange={x => setD({ ...d, school: x.target.value })} data-testid="experts-admin-school" /></label>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.policeVerified} onChange={x => setD({ ...d, policeVerified: x.target.checked })} data-testid="experts-admin-police" />
        I have seen their police verification certificate</label>
      <label className={label}>Cashfree vendor id (for payouts)<input className={input} value={d.vendorId} onChange={x => setD({ ...d, vendorId: x.target.value })} data-testid="experts-admin-vendor" /></label>
      <label className={label}>WLYL commission %<input className={input} inputMode="decimal" value={d.commission} onChange={x => setD({ ...d, commission: x.target.value })} data-testid="experts-admin-commission" /></label>
      <label className={`${label} sm:col-span-2`}>Note (WLYL only)<textarea className={input} rows={2} value={d.note} onChange={x => setD({ ...d, note: x.target.value })} data-testid="experts-admin-note" /></label>
      <p className="text-xs text-gray-500 sm:col-span-2">{e.rulesAccepted ? 'They have accepted the WLYL expert rules.' : 'They have not accepted the WLYL expert rules yet. They do this in their portal.'}</p>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button size="sm" disabled={busy} onClick={() => save()} data-testid="experts-admin-save">Save</Button>
        {e.status !== 'approved' && <Button size="sm" variant="outline" disabled={busy} onClick={() => save({ status: 'approved' })} data-testid="experts-admin-approve">Save and approve</Button>}
        {e.status !== 'suspended' && <Button size="sm" variant="outline" disabled={busy} data-testid="experts-admin-suspend"
          onClick={async () => { if (await confirm('They will be signed out and hidden from families. Booked sessions stay booked.', { title: `Suspend ${e.name}?`, confirmText: 'Suspend' })) save({ status: 'suspended' }) }}>Suspend</Button>}
        {!e.signedUp && <Button size="sm" variant="outline" disabled={busy} data-testid="experts-admin-reinvite"
          onClick={async () => { const r = await send(`/api/platform/experts/${e.id}/invite`, 'POST'); if (r) onInvite(String(r.inviteUrl)) }}>New invite link</Button>}
      </div>
    </div>
  )
}
