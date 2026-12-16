'use client'

// /student/community/friends — suggestions, requests to me, my requests (waiting for the friend or for parents) and
// friends with Chat / Unfriend / Block. Every friendship needs both students' parents to approve.
import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, UserPlus } from 'lucide-react'
import { useConfirm } from '@/components/ui/use-confirm'
import type { AuthorDTO } from '@/lib/community/service'
import { AuthorLine, ErrorNote, Loading, Shell, api, lookFrom, withLook, type ApiResult, type SearchParams } from '../kit'

type Entry = { friendshipId: number; student: AuthorDTO }
type Friends = {
  friends: Entry[]; incoming: Entry[]; outgoing: (Entry & { status: 'pending' | 'awaiting_parents' })[]
  suggestions: { student: AuthorDTO; reason: string }[]; hasParent: boolean
}

const fetchFriends = () => api<Friends>('/api/student/community/friends')

export default function CommunityFriendsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const look = lookFrom(use(searchParams))
  const { confirm, ConfirmDialog } = useConfirm()
  const [data, setData] = useState<Friends | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const show = useCallback((r: ApiResult<Friends>) => {
    if (r.ok) { setData(r.data); setError('') } else setError(r.error)
  }, [])
  const load = async () => show(await fetchFriends())
  useEffect(() => {
    let cancelled = false
    void fetchFriends().then(r => { if (!cancelled) show(r) })
    return () => { cancelled = true }
  }, [show])

  async function run(key: string, url: string, body: unknown) {
    setBusy(key); setError('')
    const r = await api(url, { method: 'POST', body })
    setBusy(null)
    if (r.ok) await load()
    else setError(r.error)
  }
  const act = (id: number, action: string) => run(`${action}-${id}`, `/api/student/community/friends/${id}`, { action })

  async function guarded(e: Entry, action: 'unfriend' | 'block') {
    const name = e.student.name
    const ok = action === 'block'
      ? await confirm(`${name} won’t see your posts or be able to chat with you, and you won’t see theirs.`, { title: `Block ${name}?`, confirmText: 'Block', destructive: true })
      : await confirm(`You will stop being friends with ${name}. You can send a new request later.`, { title: `Unfriend ${name}?`, confirmText: 'Unfriend', destructive: true })
    if (ok) await act(e.friendshipId, action)
  }

  return (
    <Shell look={look} title="Friends" sub="Friends you make here are approved by both families" back={{ href: withLook('/student/community', look), label: 'Community' }}>
      {ConfirmDialog}
      <ErrorNote text={error} testId="community-friends-error" />
      {!data && !error && <Loading label="Loading friends…" />}
      {data && (
        <>
          {!data.hasParent && (
            <p className="cm-note" role="status" data-testid="community-no-parent">
              Ask your school to link a parent account so friend requests can be approved.
            </p>
          )}

          <h2>Your friends</h2>
          {data.friends.length === 0 && <p className="cm-muted" data-testid="community-friends-empty">No friends yet. Add someone who helps you learn.</p>}
          <div className="cm-stack">
            {data.friends.map(f => (
              <div key={f.friendshipId} className="cm-card" data-testid={`community-friend-${f.friendshipId}`}>
                <AuthorLine author={f.student} />
                <div className="cm-row mt-2">
                  <Link href={withLook(`/student/community/chat/${f.friendshipId}`, look)} className="cm-btn" data-testid={`community-chat-${f.friendshipId}`}>
                    <MessageCircle size={16} aria-hidden="true" />Chat
                  </Link>
                  <button type="button" className="cm-btn" data-variant="ghost" disabled={busy !== null} onClick={() => guarded(f, 'unfriend')} data-testid={`community-unfriend-${f.friendshipId}`}>Unfriend</button>
                  <button type="button" className="cm-btn" data-variant="danger" disabled={busy !== null} onClick={() => guarded(f, 'block')} data-testid={`community-block-${f.friendshipId}`}>Block</button>
                </div>
              </div>
            ))}
          </div>

          {data.incoming.length > 0 && <h2>Requests for you</h2>}
          <div className="cm-stack">
            {data.incoming.map(f => (
              <div key={f.friendshipId} className="cm-card" data-testid={`community-incoming-${f.friendshipId}`}>
                <AuthorLine author={f.student} />
                <div className="cm-row mt-2">
                  <button type="button" className="cm-btn" disabled={busy !== null} onClick={() => act(f.friendshipId, 'accept')} data-testid={`community-accept-${f.friendshipId}`}>Accept</button>
                  <button type="button" className="cm-btn" data-variant="ghost" disabled={busy !== null} onClick={() => act(f.friendshipId, 'decline')} data-testid={`community-decline-${f.friendshipId}`}>Decline</button>
                  <button type="button" className="cm-btn" data-variant="danger" disabled={busy !== null} onClick={() => guarded(f, 'block')} data-testid={`community-block-${f.friendshipId}`}>Block</button>
                </div>
              </div>
            ))}
          </div>

          {data.outgoing.length > 0 && <h2>Waiting</h2>}
          <div className="cm-stack">
            {data.outgoing.map(f => (
              <div key={f.friendshipId} className="cm-card" data-testid={`community-outgoing-${f.friendshipId}`}>
                <AuthorLine author={f.student} />
                <div className="cm-row mt-2">
                  <span className="cm-tag" data-testid={`community-outgoing-status-${f.friendshipId}`}>
                    {f.status === 'awaiting_parents' ? 'Waiting for parents' : `Waiting for ${f.student.name.split(' ')[0]}`}
                  </span>
                  {f.status === 'pending' && (
                    <button type="button" className="cm-btn" data-variant="quiet" disabled={busy !== null} onClick={() => act(f.friendshipId, 'cancel')} data-testid={`community-cancel-${f.friendshipId}`}>Cancel request</button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <h2>People you might learn with</h2>
          {data.suggestions.length === 0 && <p className="cm-muted" data-testid="community-suggestions-empty">Post and reply in Community and we’ll suggest classmates from across India.</p>}
          <div className="cm-stack">
            {data.suggestions.map(s => (
              <div key={s.student.id} className="cm-card" data-testid={`community-suggestion-${s.student.id}`}>
                <AuthorLine author={s.student} />
                <p className="cm-small cm-muted mb-0 mt-1">{s.reason}</p>
                <button type="button" className="cm-btn mt-2" disabled={busy !== null}
                  onClick={() => run(`add-${s.student.id}`, '/api/student/community/friends', { studentId: s.student.id })} data-testid={`community-add-${s.student.id}`}>
                  <UserPlus size={16} aria-hidden="true" />Add friend
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </Shell>
  )
}
