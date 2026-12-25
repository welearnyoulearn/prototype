'use client'

import { useCallback, useEffect, useState } from 'react'
import { formatISTDateTime } from '@/lib/istDate'

// The school's Activity log (#624): who changed students, teachers, marks, attendance and staff logins.
type Item = {
  id: number; actor_type: string; actor_name: string | null; action: string; label: string
  entity_type: string; entity_id: number | null; details: Record<string, unknown> | null; created_at: string
}
const FILTERS: { key: string; label: string }[] = [
  { key: '', label: 'Everything' }, { key: 'student', label: 'Students' }, { key: 'teacher', label: 'Teachers' },
  { key: 'marks', label: 'Marks' }, { key: 'attendance', label: 'Attendance' }, { key: 'staff', label: 'Staff logins' },
]

export default function SchoolActivity() {
  const [type, setType] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (before: number | null) => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams({ limit: '50' })
      if (type) qs.set('type', type)
      if (before) qs.set('before', String(before))
      const res = await fetch(`/api/school-admin/activity?${qs}`)
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { setError(body.error || 'Could not load the activity log'); return }
      setItems(prev => (before ? [...prev, ...body.items] : body.items))
      setNext(body.next ?? null)
    } catch {
      setError('Could not load the activity log')
    } finally {
      setLoading(false)
    }
  }, [type])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / filter change
  useEffect(() => { load(null) }, [load])

  return (
    <div className="space-y-5 max-w-5xl" data-testid="activity-log">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-gray-900">Activity log</h2>
        <p className="text-sm text-gray-500 mt-0.5">Who changed students, teachers, marks, attendance and staff logins, newest first.</p>
      </div>
      <div className="flex gap-1 bg-gray-100 p-1 rounded-lg w-fit flex-wrap" role="group" aria-label="Show">
        {FILTERS.map(f => (
          <button key={f.key || 'all'} type="button" data-testid={`activity-filter-${f.key || 'all'}`} onClick={() => setType(f.key)}
            aria-pressed={type === f.key}
            className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${type === f.key ? 'bg-white text-primary shadow-sm' : 'text-gray-600 hover:text-gray-800'}`}>
            {f.label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!error && !loading && items.length === 0 && (
        <p className="text-sm text-gray-500" data-testid="activity-empty">Nothing recorded yet. Changes appear here as they happen.</p>
      )}
      {items.length > 0 && (
        <ul className="divide-y divide-gray-100 bg-white border border-border rounded-2xl shadow-xs">
          {items.map(it => (
            <li key={it.id} className="px-4 py-3 flex flex-wrap items-baseline justify-between gap-2" data-testid="activity-row">
              <div className="min-w-0">
                <p className="text-sm text-gray-900">
                  <span className="font-medium">{it.actor_name ?? 'Someone'}</span> · {it.label}
                  {it.entity_id ? <span className="text-gray-500"> #{it.entity_id}</span> : null}
                  {typeof it.details?.exam === 'string' ? <span className="text-gray-500"> · {it.details.exam}</span> : null}
                </p>
                {it.details?.after_release === true && (
                  <p className="text-xs font-medium text-amber-700 mt-0.5">Changed after the results were released</p>
                )}
              </div>
              <time className="text-xs text-gray-500 shrink-0" dateTime={it.created_at}>{formatISTDateTime(it.created_at)}</time>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" onClick={() => load(next)} disabled={loading} data-testid="activity-more"
          className="text-sm font-medium text-primary hover:underline disabled:opacity-50">
          {loading ? 'Loading…' : 'Show older'}
        </button>
      )}
    </div>
  )
}
