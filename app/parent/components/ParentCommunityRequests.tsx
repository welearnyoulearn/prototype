'use client'

// Parent portal → Overview: Student Community friend requests (#584) waiting for this parent, for any of their
// children. Both families approve before two students can chat. Renders nothing when there is nothing to decide.
import { useEffect, useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Request = {
  friendshipId: number
  child: { id: number; name: string }
  other: { id: number; name: string; grade: string; school: string; city: string; helpfulAnswers: number; reports: number }
}

/** The waiting requests, or null when they could not be loaded (the card then simply stays hidden). */
async function fetchRequests(): Promise<Request[] | null> {
  try {
    const res = await fetch('/api/parent/community/requests', { cache: 'no-store' })
    return res.ok ? (await res.json() as { requests: Request[] }).requests : null
  } catch {
    return null
  }
}

export default function ParentCommunityRequests() {
  const [requests, setRequests] = useState<Request[]>([])
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState('')

  const load = async () => { const list = await fetchRequests(); if (list) setRequests(list) }
  useEffect(() => {
    let cancelled = false
    void fetchRequests().then(list => { if (list && !cancelled) setRequests(list) })
    return () => { cancelled = true }
  }, [])

  async function decide(id: number, approve: boolean) {
    setBusy(id); setError('')
    try {
      const res = await fetch(`/api/parent/community/requests/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve }) })
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'That did not work. Please try again.')
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (requests.length === 0 && !error) return null
  return (
    <section className="rounded-xl border border-violet-200 bg-violet-50 p-4" aria-labelledby="parent-community-requests" data-testid="community-parent-requests">
      <h2 id="parent-community-requests" className="flex items-center gap-2 text-sm font-semibold text-violet-900">
        <UserPlus className="h-4 w-4" aria-hidden="true" />Friend requests in Community
      </h2>
      <p className="mt-1 text-xs text-violet-800">Your child can chat with a friend only after both families approve.</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700" data-testid="community-parent-error">{error}</p>}
      <ul className="mt-3 space-y-3">
        {requests.map(r => (
          <li key={`${r.friendshipId}-${r.child.id}`} className="rounded-lg border border-violet-100 bg-white p-3" data-testid={`community-parent-request-${r.friendshipId}`}>
            <p className="text-sm text-gray-900">
              <span className="font-semibold">{r.child.name.split(' ')[0]}</span> and <span className="font-semibold">{r.other.name}</span> want to be friends.
            </p>
            <p className="mt-1 text-xs text-gray-600">
              {r.other.name} · Class {r.other.grade.replace(/^class\s*/i, '')} · {r.other.school}{r.other.city ? `, ${r.other.city}` : ''}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              {r.other.helpfulAnswers} helpful {r.other.helpfulAnswers === 1 ? 'answer' : 'answers'} · {r.other.reports === 0 ? 'No reports' : `${r.other.reports} ${r.other.reports === 1 ? 'report' : 'reports'}`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button className="min-h-11" disabled={busy !== null} onClick={() => decide(r.friendshipId, true)} data-testid={`community-parent-approve-${r.friendshipId}`}>Approve</Button>
              <Button className="min-h-11" variant="outline" disabled={busy !== null} onClick={() => decide(r.friendshipId, false)} data-testid={`community-parent-decline-${r.friendshipId}`}>Decline</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
