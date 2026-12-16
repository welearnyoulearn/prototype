'use client'

// Student Community feed (#584): scope + kind chips, "Load more", and the compose sheet with the live safety verdict
// and similar doubts. Used by /student/community and by the student portal's Community tab (`portal`).
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Plus, Users } from 'lucide-react'
import type { PostDTO } from '@/lib/community/service'
import {
  CareCard, ErrorNote, KIND_LABEL, Loading, PostCard, Shell, VerdictNote, api, useVerdict, withLook, type Look,
} from './kit'

type Scope = 'all' | 'school'
type Kind = '' | 'learning' | 'doubt' | 'discussion'
type Me = { band: number; muted: { until: string } | null; counts: { posts: number; helped: number; best: number } }
type Screen = { kind: 'loading' } | { kind: 'disabled' } | { kind: 'error'; text: string } | { kind: 'ready' }

function feedUrl(scope: Scope, kind: Kind, after: number | null) {
  const q = new URLSearchParams({ scope })
  if (kind) q.set('kind', kind)
  if (after) q.set('cursor', String(after))
  return `/api/student/community/feed?${q}`
}

const SCOPES: { key: Scope; label: string }[] = [{ key: 'all', label: 'Everyone in my age group' }, { key: 'school', label: 'My school' }]
const KINDS: { key: Kind; label: string }[] = [{ key: '', label: 'All' }, { key: 'learning', label: 'Learnings' }, { key: 'doubt', label: 'Doubts' }, { key: 'discussion', label: 'Discussions' }]

export default function CommunityFeed({ look, portal = false }: { look: Look; portal?: boolean }) {
  const [scope, setScope] = useState<Scope>('all')
  const [kind, setKind] = useState<Kind>('')
  const [posts, setPosts] = useState<PostDTO[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' })
  const [moreBusy, setMoreBusy] = useState(false)
  const [me, setMe] = useState<Me | null>(null)
  const [composing, setComposing] = useState(false)

  useEffect(() => {
    let cancelled = false
    void api<{ posts: PostDTO[]; nextCursor: number | null }>(feedUrl(scope, kind, null)).then(r => {
      if (cancelled) return
      if (r.ok) { setPosts(r.data.posts); setCursor(r.data.nextCursor); setScreen({ kind: 'ready' }) }
      else setScreen(r.code === 'FEATURE_DISABLED' ? { kind: 'disabled' } : { kind: 'error', text: r.error })
    })
    return () => { cancelled = true }
  }, [scope, kind])

  useEffect(() => { void api<Me>('/api/student/community/me').then(r => { if (r.ok) setMe(r.data) }) }, [])

  async function loadMore() {
    setMoreBusy(true)
    const r = await api<{ posts: PostDTO[]; nextCursor: number | null }>(feedUrl(scope, kind, cursor))
    setMoreBusy(false)
    if (r.ok) { setPosts(p => [...p, ...r.data.posts.filter(n => !p.some(o => o.id === n.id))]); setCursor(r.data.nextCursor) }
    else setScreen({ kind: 'error', text: r.error })
  }

  function posted(post: PostDTO) {
    // My own post shows in both scopes; only the kind filter can hide it.
    if (!kind || kind === post.kind) setPosts(p => [post, ...p])
  }

  const muted = me?.muted ?? null
  return (
    <Shell look={look} portal={portal} title="Community" sub="Learn together with students your age across India"
      back={!portal && !look.embed ? { href: '/student', label: 'Back to my portal' } : undefined}
      actions={screen.kind !== 'disabled' && (
        <div className="cm-row">
          <Link href={withLook('/student/community/friends', look)} className="cm-btn" data-variant="ghost" data-testid="community-friends-link">
            <Users size={18} aria-hidden="true" />Friends
          </Link>
          <button type="button" className="cm-btn" data-variant="accent" onClick={() => setComposing(true)} disabled={!!muted} data-testid="community-compose-open">
            <Plus size={18} aria-hidden="true" />Post
          </button>
        </div>
      )}>
      {muted && (
        <p className="cm-note mb-3" data-tone="block" role="status" data-testid="community-muted">
          A moderator has paused your posting until {new Date(muted.until).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. You can still read and learn.
        </p>
      )}
      {screen.kind === 'disabled' ? (
        <div className="cm-card text-center" data-testid="community-disabled">
          <p className="m-0 text-lg font-extrabold">Community isn’t switched on yet</p>
          <p className="cm-muted mb-0">Your school will turn it on soon.</p>
        </div>
      ) : (
        <>
          <div className="cm-chips" role="group" aria-label="Who to show">
            {SCOPES.map(s => (
              <button key={s.key} type="button" className="cm-chip" aria-pressed={scope === s.key} onClick={() => setScope(s.key)} data-testid={`community-scope-${s.key}`}>{s.label}</button>
            ))}
          </div>
          <div className="cm-chips" role="group" aria-label="Kind of post">
            {KINDS.map(k => (
              <button key={k.key || 'all'} type="button" className="cm-chip" aria-pressed={kind === k.key} onClick={() => setKind(k.key)} data-testid={`community-kind-${k.key || 'all'}`}>{k.label}</button>
            ))}
          </div>
          {screen.kind === 'loading' && <Loading label="Loading posts…" />}
          {screen.kind === 'error' && <ErrorNote text={screen.text} testId="community-feed-error" />}
          {screen.kind === 'ready' && (
            <div className="cm-stack" data-testid="community-feed">
              {posts.length === 0 && (
                <div className="cm-card text-center" data-testid="community-empty">
                  <p className="m-0 font-extrabold">No posts here yet</p>
                  <p className="cm-muted mb-0">Share something you learned today, or ask a doubt.</p>
                </div>
              )}
              {posts.map(p => <PostCard key={p.id} post={p} look={look} link />)}
              {cursor && (
                <button type="button" className="cm-btn w-full" data-variant="ghost" onClick={loadMore} disabled={moreBusy} data-testid="community-load-more">
                  {moreBusy ? 'Loading…' : 'Load more'}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {composing && <Compose look={look} onClose={() => setComposing(false)} onPosted={posted} />}
    </Shell>
  )
}

function Compose({ look, onClose, onPosted }: { look: Look; onClose: () => void; onPosted: (p: PostDTO) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState<'learning' | 'doubt' | 'discussion'>('learning')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [audience, setAudience] = useState<'all' | 'school'>('all')
  const [subjects, setSubjects] = useState<string[]>([])
  const [similar, setSimilar] = useState<{ id: number; body: string; comments: number }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [care, setCare] = useState('')
  const { blocked } = useVerdict(body)
  const askingDoubt = kind === 'doubt' && body.trim().length >= 8

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    void api<{ subjects: { subject_name: string }[] }>('/api/student/subjects').then(r => {
      if (r.ok) setSubjects([...new Set(r.data.subjects.map(s => s.subject_name))])
    })
  }, [])

  // Similar doubts, half a second after the student stops typing.
  useEffect(() => {
    if (!askingDoubt) return
    const t = setTimeout(() => {
      void api<{ doubts: { id: number; body: string; comments: number }[] }>(`/api/student/community/similar?q=${encodeURIComponent(body.slice(0, 300))}`)
        .then(r => { if (r.ok) setSimilar(r.data.doubts) })
    }, 500)
    return () => clearTimeout(t)
  }, [askingDoubt, body])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (blocked) return
    setBusy(true); setError('')
    const r = await api<{ post?: PostDTO; care?: true; message?: string }>('/api/student/community/posts', { method: 'POST', body: { kind, subject, body, audience } })
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    if (r.data.care) { setCare(r.data.message ?? ''); return }
    if (r.data.post) onPosted(r.data.post)
    onClose()
  }

  return (
    <dialog ref={ref} className="cm-sheet" onClose={onClose} aria-labelledby="community-compose-title" data-testid="community-compose">
      <form onSubmit={submit} className="cm-stack p-4">
        <div className="cm-row">
          <h2 id="community-compose-title" className="m-0 flex-1">New post</h2>
          <button type="button" className="cm-btn" data-variant="quiet" onClick={onClose} data-testid="community-compose-close">Close</button>
        </div>
        {care ? <CareCard message={care} onClose={onClose} /> : (
          <>
            <div className="cm-chips" role="group" aria-label="Kind of post">
              {(['learning', 'doubt', 'discussion'] as const).map(k => (
                <button key={k} type="button" aria-pressed={kind === k} className="cm-chip"
                  onClick={() => setKind(k)} data-testid={`community-compose-kind-${k}`}>{KIND_LABEL[k]}</button>
              ))}
            </div>
            <label className="cm-field">Subject
              <input className="cm-input" list="community-subjects" value={subject} onChange={e => setSubject(e.target.value)} maxLength={40} required
                placeholder="e.g. Science" data-testid="community-compose-subject" />
              <datalist id="community-subjects">{subjects.map(s => <option key={s} value={s} />)}</datalist>
            </label>
            <label className="cm-field">{kind === 'doubt' ? 'Your doubt' : kind === 'learning' ? 'What did you learn?' : 'Start a discussion'}
              <textarea className="cm-input" rows={5} value={body} onChange={e => setBody(e.target.value)} maxLength={1000} required data-testid="community-compose-body" />
              <span className="cm-small cm-muted font-normal">{body.length}/1000 · Never share your phone number, address or photos.</span>
            </label>
            <VerdictNote text={body} testId="community-compose-verdict" />
            {askingDoubt && similar.length > 0 && (
              <div className="cm-note" data-testid="community-similar">
                <p className="m-0 font-extrabold">Someone may have asked this already</p>
                <ul className="m-0 mt-1 list-none p-0">
                  {similar.map(d => (
                    <li key={d.id} className="mt-1">
                      <Link href={withLook(`/student/community/posts/${d.id}`, look)} className="underline" data-testid={`community-similar-${d.id}`}>
                        {d.body.length > 90 ? `${d.body.slice(0, 90)}…` : d.body}
                      </Link> <span className="cm-small cm-muted">· {d.comments} {d.comments === 1 ? 'reply' : 'replies'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <label className="cm-field">Who can see it
              <select className="cm-input" value={audience} onChange={e => setAudience(e.target.value === 'school' ? 'school' : 'all')} data-testid="community-compose-audience">
                <option value="all">Everyone in my age group</option>
                <option value="school">Only my school</option>
              </select>
            </label>
            <ErrorNote text={error} testId="community-compose-error" />
            <button type="submit" className="cm-btn w-full" disabled={busy || blocked || !body.trim() || !subject.trim()} data-testid="community-compose-submit">
              {busy ? 'Posting…' : 'Post'}
            </button>
          </>
        )}
      </form>
    </dialog>
  )
}

