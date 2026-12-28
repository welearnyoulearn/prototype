'use client'

// A month-style calendar of an expert's free times (#671): days with free times can be picked, then the times on that
// day show underneath. Dates and times are in India time. Covers the next 30 days, which is how far ahead experts add times.
import { useMemo, useState } from 'react'

type Slot = { id: number; startsAt: string; minutes: number }
const IST = 'Asia/Kolkata'
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: IST }) // YYYY-MM-DD
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function SlotCalendar({ slots, selected, onPick, disabled, idPrefix }: {
  slots: Slot[]; selected: number | null; onPick: (slotId: number) => void; disabled?: boolean; idPrefix: string
}) {
  const byDay = useMemo(() => {
    const m = new Map<string, Slot[]>()
    for (const s of slots) {
      const k = dayKey(new Date(s.startsAt))
      m.set(k, [...(m.get(k) ?? []), s])
    }
    return m
  }, [slots])
  const firstFree = useMemo(() => [...byDay.keys()].sort()[0] ?? null, [byDay])
  const selectedDay = selected ? (() => { const s = slots.find(x => x.id === selected); return s ? dayKey(new Date(s.startsAt)) : null })() : null
  const [day, setDay] = useState<string | null>(selectedDay ?? firstFree)
  const shown = day && byDay.has(day) ? day : firstFree

  // The grid: from the Monday on or before today, through the 30th day ahead, in India dates.
  const cells = useMemo(() => {
    const today = new Date(`${dayKey(new Date())}T00:00:00Z`)
    const lead = (today.getUTCDay() + 6) % 7
    const start = new Date(today.getTime() - lead * 86_400_000)
    const end = new Date(today.getTime() + 30 * 86_400_000)
    const out: { key: string; date: Date; past: boolean }[] = []
    for (let d = start; d <= end; d = new Date(d.getTime() + 86_400_000)) {
      out.push({ key: d.toISOString().slice(0, 10), date: d, past: d < today })
    }
    while (out.length % 7) {
      const d = new Date(out[out.length - 1].date.getTime() + 86_400_000)
      out.push({ key: d.toISOString().slice(0, 10), date: d, past: false })
    }
    return out
  }, [])

  const times = shown ? (byDay.get(shown) ?? []).slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt)) : []
  return (
    <div className="mt-3" data-testid={`${idPrefix}-calendar`}>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-gray-500" aria-hidden="true">
        {WEEK.map(w => <span key={w}>{w}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1" role="group" aria-label="Pick a date">
        {cells.map(c => {
          const free = byDay.get(c.key)?.length ?? 0
          const on = c.key === shown
          const label = c.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
          return (
            <button key={c.key} type="button" disabled={!free || disabled} aria-pressed={on}
              aria-label={free ? `${label}, ${free} free time${free === 1 ? '' : 's'}` : `${label}, no free times`}
              onClick={() => setDay(c.key)} data-testid={`${idPrefix}-day-${c.key}`}
              className={`flex h-10 flex-col items-center justify-center rounded-md border text-xs ${
                on ? 'border-blue-600 bg-blue-600 text-white'
                : free ? 'border-blue-200 bg-blue-50 font-semibold text-blue-900 hover:border-blue-400'
                : c.past ? 'border-transparent text-gray-300' : 'border-transparent text-gray-400'} disabled:cursor-default`}>
              <span>{c.date.getUTCDate()}</span>
              {free > 0 && <span className={`h-1 w-1 rounded-full ${on ? 'bg-white' : 'bg-blue-600'}`} aria-hidden="true" />}
            </button>
          )
        })}
      </div>
      {shown && (
        <div className="mt-3">
          <p className="text-xs font-medium text-gray-700">
            Free times on {new Date(`${shown}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
          </p>
          <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Pick a time">
            {times.map(s => (
              <button key={s.id} type="button" disabled={disabled} aria-pressed={selected === s.id}
                className={`rounded-md border px-3 py-1.5 text-sm ${selected === s.id ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300'} disabled:opacity-50`}
                onClick={() => onPick(s.id)} data-testid={`parent-experts-slot-${s.id}`}>
                {new Date(s.startsAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: IST })} · {s.minutes} min
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
