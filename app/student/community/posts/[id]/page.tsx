'use client'

// /student/community/posts/[id] — one post: AI answer for doubts, replies with the best answer, translate, report,
// reply box with the live safety verdict, and delete for the author. Keeps ?skin=app&embed=1 (see ../../kit.tsx).
import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Star, Trash2 } from 'lucide-react'
import { useConfirm } from '@/components/ui/use-confirm'
import type { CommentDTO, PostDTO } from '@/lib/community/service'
import {
  AuthorLine, CareCard, ErrorNote, Loading, PostCard, ReportButton, Shell, TranslateBar, VerdictNote, api, useVerdict, withLook, type SearchParams,
  lookFrom,
} from '../../kit'

export default function CommunityPostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const { id } = use(params)
  const look = lookFrom(use(searchParams))
  const router = useRouter()
  const { confirm, ConfirmDialog } = useConfirm()
  const [data, setData] = useState<{ post: PostDTO; comments: CommentDTO[] } | null>(null)
  const [loadError, setLoadError] = useState('')
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [care, setCare] = useState('')
  const { blocked } = useVerdict(reply)

  useEffect(() => {
    let cancelled = false
    void api<{ post: PostDTO; comments: CommentDTO[] }>(`/api/student/community/posts/${encodeURIComponent(id)}`).then(r => {
      if (cancelled) return
      if (r.ok) setData(r.data)
      else setLoadError(r.status === 404 ? 'This post isn’t available any more.' : r.error)
    })
    return () => { cancelled = true }
  }, [id])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!data || blocked) return
    setBusy(true); setError(''); setCare('')
    const r = await api<{ comment?: CommentDTO; care?: true; message?: string }>(`/api/student/community/posts/${data.post.id}/comments`, { method: 'POST', body: { body: reply } })
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    if (r.data.care) { setCare(r.data.message ?? ''); setReply(''); return }
    const comment = r.data.comment
    if (comment) setData(d => d && { ...d, comments: [...d.comments, comment] })
    setReply('')
  }

  async function markBest(commentId: number) {
    if (!data) return
    const r = await api(`/api/student/community/posts/${data.post.id}/best`, { method: 'POST', body: { commentId } })
    if (!r.ok) { setError(r.error); return }
    setData(d => d && { ...d, comments: d.comments.map(c => ({ ...c, isBest: c.id === commentId })) })
  }

  async function remove() {
    if (!data || !await confirm('Your post and its replies will be removed for everyone.', { title: 'Delete this post?', confirmText: 'Delete', destructive: true })) return
    const r = await api(`/api/student/community/posts/${data.post.id}`, { method: 'DELETE' })
    if (r.ok) router.replace(withLook('/student/community', look))
    else setError(r.error)
  }

  const post = data?.post
  const canChooseBest = post?.isMine && post.kind === 'doubt'
  return (
    <Shell look={look} title={post ? `${post.subject}` : 'Post'} back={{ href: withLook('/student/community', look), label: 'Community' }}>
      {ConfirmDialog}
      {!data && !loadError && <Loading label="Loading the post…" />}
      <ErrorNote text={loadError} testId="community-post-load-error" />
      {post && data && (
        <div className="cm-stack">
          <PostCard post={post} look={look} link={false} footer={
            <>
              <TranslateBar targetType="post" targetId={post.id} />
              {post.isMine && (
                <button type="button" className="cm-btn mt-2" data-variant="danger" onClick={remove} data-testid="community-post-delete">
                  <Trash2 size={16} aria-hidden="true" />Delete my post
                </button>
              )}
            </>
          } />
          {post.kind === 'doubt' && post.aiAnswer && (
            <section className="cm-note" data-tone="ai" aria-label="AI answer" data-testid="community-ai-answer">
              <p className="m-0"><span className="cm-tag" data-tone="accent">AI</span> <b>A first answer from AI</b></p>
              <p className="mb-0 mt-1 whitespace-pre-wrap">{post.aiAnswer}</p>
              <p className="cm-small cm-muted mb-0 mt-1">AI can be wrong. Check with your teacher or a friend’s answer below.</p>
            </section>
          )}
          <h2>{data.comments.length} {data.comments.length === 1 ? 'reply' : 'replies'}</h2>
          {data.comments.map(c => (
            <article key={c.id} className="cm-card" data-testid={`community-comment-${c.id}`} style={c.isBest ? { outline: '3px solid var(--game-success)' } : undefined}>
              <AuthorLine author={c.author} at={c.createdAt} />
              {c.isBest && <p className="m-0 mt-2"><span className="cm-tag" data-tone="success" data-testid={`community-best-${c.id}`}>★ Best answer</span></p>}
              <p className="cm-body">{c.body}</p>
              <TranslateBar targetType="comment" targetId={c.id} />
              <div className="cm-row mt-2">
                {canChooseBest && !c.isBest && !c.isMine && (
                  <button type="button" className="cm-btn" data-variant="ghost" onClick={() => markBest(c.id)} data-testid={`community-mark-best-${c.id}`}>
                    <Star size={16} aria-hidden="true" />Mark as best answer
                  </button>
                )}
                {!c.isMine && <ReportButton targetType="comment" targetId={c.id} />}
              </div>
            </article>
          ))}
          <form onSubmit={send} className="cm-card cm-stack" aria-label="Reply">
            <label className="cm-field">{post.kind === 'doubt' ? 'Help answer this doubt' : 'Write a reply'}
              <textarea className="cm-input" rows={3} maxLength={600} value={reply} onChange={e => setReply(e.target.value)} required data-testid="community-reply-body" />
            </label>
            <VerdictNote text={reply} testId="community-reply-verdict" />
            {care && <CareCard message={care} onClose={() => setCare('')} />}
            <ErrorNote text={error} testId="community-reply-error" />
            <button type="submit" className="cm-btn" disabled={busy || blocked || !reply.trim()} data-testid="community-reply-submit">{busy ? 'Sending…' : 'Reply'}</button>
          </form>
        </div>
      )}
    </Shell>
  )
}
