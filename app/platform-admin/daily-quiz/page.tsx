'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'

// Platform Admin → Daily Quiz (#433): when the quiz runs. One global setting for every school, and an
// optional override per school. Schools never see or change these. Whether a school has the quiz at all is
// the 'daily-quiz' feature (Schools → a school → Features); which subjects are asked is Question Bank → Publish.

type Settings = { seasonStart: string; seasonEnd: string; openTime: string; closeTime: string; grades: number[] }
type Override = { [K in keyof Settings]: Settings[K] | null }
type SchoolRow = { id: number; name: string; override: Override | null }

const ALL_GRADES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const EMPTY_OVERRIDE: Override = { seasonStart: null, seasonEnd: null, openTime: null, closeTime: null, grades: null }

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d.error ?? 'Request failed')
  return d as T
}

// The season repeats every year, so it is a day and a month ('MM-DD'), never a full date.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const pad = (n: number) => String(n).padStart(2, '0')
const mdLabel = (md: string) => `${Number(md.slice(3))} ${MONTHS[Number(md.slice(0, 2)) - 1]}`

function describe(s: Settings) {
  const md = (v: string) => `${Number(v.slice(3))} ${MONTHS[Number(v.slice(0, 2)) - 1].slice(0, 3)}`
  const grades = s.grades.length ? `Grades ${s.grades.join(', ')}` : 'No grades'
  return `${md(s.seasonStart)} – ${md(s.seasonEnd)} · ${s.openTime}–${s.closeTime} IST · ${grades}`
}

/** Day + month pickers for a season boundary. With `inherit`, the empty choice means "use the global setting". */
function MonthDayField({ label, value, onChange, inherit, testid }: {
  label: string; value: string | null; onChange: (v: string | null) => void; inherit: string | null; testid: string
}) {
  const month = value ? Number(value.slice(0, 2)) : 0
  const day = value ? Number(value.slice(3)) : 0
  const setMonth = (m: number) => {
    if (!m) return onChange(null)
    onChange(`${pad(m)}-${pad(Math.min(day || 1, MONTH_DAYS[m - 1]))}`)
  }
  const select = 'mt-1 rounded-lg border bg-white px-3 py-2'
  return (
    <fieldset className="text-sm font-medium text-gray-700">
      <legend>{label}</legend>
      <div className="flex gap-2">
        <select aria-label={`${label}: day`} className={`${select} w-20`} value={day || ''} disabled={!month} data-testid={`${testid}-day`}
          onChange={e => onChange(`${pad(month)}-${pad(Number(e.target.value))}`)}>
          {!month && <option value="">—</option>}
          {month > 0 && Array.from({ length: MONTH_DAYS[month - 1] }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
        <select aria-label={`${label}: month`} className={`${select} flex-1`} value={month || ''} data-testid={`${testid}-month`}
          onChange={e => setMonth(Number(e.target.value))}>
          {inherit !== null && <option value="">Use global ({mdLabel(inherit)})</option>}
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
      </div>
    </fieldset>
  )
}

function SettingsFields({ value, onChange, inherit, testid }: {
  value: Override; onChange: (v: Override) => void; inherit: Settings | null; testid: string
}) {
  // inherit = null: the global form (every field required). Otherwise: a school override (blank = global).
  const field = <K extends keyof Settings>(k: K) => value[k]
  const grades = value.grades ?? inherit?.grades ?? []
  const gradesInherited = inherit !== null && value.grades === null
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <MonthDayField label="Season starts" value={value.seasonStart} inherit={inherit?.seasonStart ?? null} testid={`${testid}-season-start`}
        onChange={v => onChange({ ...value, seasonStart: v })} />
      <MonthDayField label="Season ends" value={value.seasonEnd} inherit={inherit?.seasonEnd ?? null} testid={`${testid}-season-end`}
        onChange={v => onChange({ ...value, seasonEnd: v })} />
      <label className="text-sm font-medium text-gray-700">Opens at (IST)
        <input type="time" data-testid={`${testid}-open`} className="mt-1 block w-full rounded-lg border px-3 py-2" value={(field('openTime') as string | null) ?? ''}
          onChange={e => onChange({ ...value, openTime: e.target.value || null })} />
        {inherit && value.openTime === null && <span className="text-xs text-gray-500">Using global ({inherit.openTime})</span>}
      </label>
      <label className="text-sm font-medium text-gray-700">Closes at (IST)
        <input type="time" data-testid={`${testid}-close`} className="mt-1 block w-full rounded-lg border px-3 py-2" value={(field('closeTime') as string | null) ?? ''}
          onChange={e => onChange({ ...value, closeTime: e.target.value || null })} />
        {inherit && value.closeTime === null && <span className="text-xs text-gray-500">Using global ({inherit.closeTime})</span>}
      </label>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-medium text-gray-700">Grades that take the quiz {gradesInherited && <span className="text-xs font-normal text-gray-500">(using global)</span>}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {ALL_GRADES.map(g => {
            const on = grades.includes(g)
            return (
              <button key={g} type="button" aria-pressed={on} data-testid={`${testid}-grade-${g}`}
                onClick={() => onChange({ ...value, grades: on ? grades.filter(x => x !== g) : [...grades, g].sort((a, b) => a - b) })}
                className={`h-9 min-w-9 rounded-lg border px-2 text-sm font-semibold ${on ? 'border-primary bg-primary text-white' : 'border-gray-300 bg-white text-gray-700'}`}>
                {g}
              </button>
            )
          })}
          {inherit && !gradesInherited && (
            <button type="button" className="text-xs text-primary hover:underline" onClick={() => onChange({ ...value, grades: null })}>Use global grades</button>
          )}
        </div>
      </fieldset>
    </div>
  )
}

export default function DailyQuizSettingsPage() {
  const [global, setGlobal] = useState<Settings | null>(null)
  const [draft, setDraft] = useState<Override>(EMPTY_OVERRIDE)
  const [schools, setSchools] = useState<SchoolRow[]>([])
  const [editing, setEditing] = useState<{ school: SchoolRow; value: Override } | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [filter, setFilter] = useState('')

  const load = useCallback(async () => {
    try {
      const d = await call<{ global: Settings; schools: SchoolRow[] }>('/api/platform/quiz-settings')
      setGlobal(d.global); setDraft(d.global); setSchools(d.schools)
    } catch (e) { setMessage({ kind: 'error', text: (e as Error).message }) }
  }, [])
  useEffect(() => { const t = setTimeout(() => { void load() }, 0); return () => clearTimeout(t) }, [load])

  async function saveGlobal() {
    setSaving(true); setMessage(null)
    try {
      await call('/api/platform/quiz-settings', { method: 'PUT', body: JSON.stringify(draft) })
      setMessage({ kind: 'ok', text: 'Saved. Quizzes already posted keep their own times.' })
      await load()
    } catch (e) { setMessage({ kind: 'error', text: (e as Error).message }) }
    finally { setSaving(false) }
  }

  async function saveSchool(remove: boolean) {
    if (!editing) return
    setSaving(true); setMessage(null)
    try {
      await call(`/api/platform/quiz-settings/schools/${editing.school.id}`, { method: 'PUT', body: JSON.stringify(remove ? null : editing.value) })
      setMessage({ kind: 'ok', text: remove ? `${editing.school.name} now follows the global settings.` : `Saved for ${editing.school.name}.` })
      setEditing(null)
      await load()
    } catch (e) { setMessage({ kind: 'error', text: (e as Error).message }) }
    finally { setSaving(false) }
  }

  const effective = (o: Override | null): Settings | null => global && (o
    ? { seasonStart: o.seasonStart ?? global.seasonStart, seasonEnd: o.seasonEnd ?? global.seasonEnd, openTime: o.openTime ?? global.openTime, closeTime: o.closeTime ?? global.closeTime, grades: o.grades ?? global.grades }
    : global)
  const shown = schools.filter(s => s.name.toLowerCase().includes(filter.trim().toLowerCase()))

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Daily Quiz</h1>
        <p className="mt-1 text-sm text-gray-600">
          When the quiz runs for students. Schools can’t see or change this. A school also needs the <strong>Daily Quiz &amp; Leaderboard</strong> feature
          switched on, and only subjects published in Question Bank are asked.
        </p>
      </div>

      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} data-testid="dq-settings-message"
          className={`rounded-lg px-4 py-2 text-sm ${message.kind === 'ok' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{message.text}</p>
      )}

      <section className="rounded-2xl border bg-white p-5 shadow-xs" aria-labelledby="dq-global">
        <h2 id="dq-global" className="font-semibold text-gray-900">All schools</h2>
        <p className="mb-4 text-sm text-gray-500">The “not done yet” reminder goes 2 hours before the close; answers show after the close.</p>
        {global ? (
          <>
            <SettingsFields value={draft} onChange={setDraft} inherit={null} testid="dq-global" />
            <button type="button" onClick={saveGlobal} disabled={saving} data-testid="dq-global-save"
              className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-strong disabled:opacity-50">Save for all schools</button>
          </>
        ) : <Loading inline />}
      </section>

      <section className="rounded-2xl border bg-white p-5 shadow-xs" aria-labelledby="dq-schools">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="dq-schools" className="font-semibold text-gray-900">Per school</h2>
          <input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Find a school" aria-label="Find a school"
            className="rounded-lg border px-3 py-1.5 text-sm" data-testid="dq-school-search" />
        </div>
        <ul className="mt-3 divide-y">
          {shown.map(s => {
            const eff = effective(s.override)
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid={`dq-school-${s.id}`}>
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{s.name} {s.override && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Custom</span>}</p>
                  {eff && <p className="text-xs text-gray-500">{describe(eff)}</p>}
                </div>
                <button type="button" onClick={() => setEditing({ school: s, value: s.override ?? EMPTY_OVERRIDE })} data-testid={`dq-school-edit-${s.id}`}
                  className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-gray-50">Change</button>
              </li>
            )
          })}
          {shown.length === 0 && <li className="py-3 text-sm text-gray-500">No schools found.</li>}
        </ul>
      </section>

      {editing && global && (
        <div role="dialog" aria-modal="true" aria-labelledby="dq-edit-title" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <div className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl">
            <h2 id="dq-edit-title" className="font-semibold text-gray-900">{editing.school.name}</h2>
            <p className="mb-4 text-sm text-gray-500">Leave a field empty to follow the global setting.</p>
            <SettingsFields value={editing.value} onChange={v => setEditing({ ...editing, value: v })} inherit={global} testid="dq-school" />
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {editing.school.override && (
                <button type="button" onClick={() => saveSchool(true)} disabled={saving} data-testid="dq-school-reset" className="mr-auto rounded-lg border px-3 py-2 text-sm">Use global settings</button>
              )}
              <button type="button" onClick={() => setEditing(null)} className="rounded-lg border px-3 py-2 text-sm" data-testid="dq-school-cancel">Cancel</button>
              <button type="button" onClick={() => saveSchool(false)} disabled={saving} data-testid="dq-school-save" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
