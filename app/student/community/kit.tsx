'use client'

// Student Community (#584): the pieces every Community page shares — the skinned shell (?skin=app&embed=1 like
// /student/games), a fetch helper that keeps the API's { error, code } shape, author line, live safety verdict,
// care card, report and translate controls, and the post card used by the feed and the post page.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft, Flag, Heart, Lightbulb, MessageCircle } from 'lucide-react'
import { gameSkin, skinCssVars, type GameSkinKey } from '@/lib/games/skins'
import { checkCommunityText } from '@/lib/community/safety'
import type { AuthorDTO, PostDTO } from '@/lib/community/service'
import './community.css'

export type Look = { skin: GameSkinKey; embed: boolean }
export type SearchParams = Record<string, string | string[] | undefined>

export const lookFrom = (sp: SearchParams): Look => ({ skin: sp.skin === 'app' ? 'app' : 'web', embed: sp.embed === '1' })

/** An internal link that keeps ?skin=app&embed=1, so the Student app's WebView stays chrome-free. */
export function withLook(path: string, look: Look): string {
  const q = new URLSearchParams()
  if (look.skin === 'app') q.set('skin', 'app')
  if (look.embed) q.set('embed', '1')
  const s = q.toString()
  return s ? `${path}${path.includes('?') ? '&' : '?'}${s}` : path
}

export type ApiError = { status: number; code?: string; error: string; until?: string }
export type ApiResult<T> = { ok: true; status: number; data: T } | ({ ok: false } & ApiError)

/** fetch + JSON with the Community error shape. A 401 sends the student to sign in. */
export async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? 'GET', cache: 'no-store', credentials: 'include',
      headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    })
    if (res.status === 401) { window.location.replace('/student/login'); return { ok: false, status: 401, error: 'Please sign in again.' } }
    const data: unknown = res.status === 204 ? {} : await res.json().catch(() => ({}))
    if (res.ok) return { ok: true, status: res.status, data: data as T }
    const e = data as Partial<ApiError>
    return { ok: false, status: res.status, code: e.code, until: e.until, error: errorText(res.status, e) }
  } catch {
    return { ok: false, status: 0, error: 'You seem to be offline. Please try again.' }
  }
}

function errorText(status: number, e: Partial<ApiError>): string {
  if (e.code === 'MUTED' && e.until) return `You can read Community but can’t post until ${new Date(e.until).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.`
  if (e.code === 'QUIET_HOURS') return 'Chat opens at 6 am. It is open from 6 am to 9 pm.'
  if (e.code === 'FEATURE_DISABLED') return 'Community isn’t switched on for your school yet.'
  return e.error ?? (status >= 500 ? 'Something went wrong. Please try again.' : 'That didn’t work. Please try again.')
}

export function Shell({ look, title, sub, back, actions, portal = false, children }: {
  look: Look; title: string; sub?: string; back?: { href: string; label: string }; actions?: ReactNode; portal?: boolean; children: ReactNode
}) {
  const style = useMemo(() => skinCssVars(gameSkin(look.skin)) as CSSProperties, [look.skin])
  return (
    <div className="wlyl-community" data-skin={look.skin} data-embed={look.embed ? '' : undefined} data-portal={portal ? '' : undefined} style={style} data-testid="community-root">
      <header className="cm-bar">
        <div className="cm-bar-inner">
          {back && (
            <Link href={back.href} className="cm-btn" data-variant="ghost" data-testid="community-back" aria-label={back.label}>
              <ArrowLeft size={18} aria-hidden="true" /><span className="max-[400px]:sr-only">{back.label}</span>
            </Link>
          )}
          <div className="flex-1">
            <h1 className="cm-title">{title}</h1>
            {sub && <p className="cm-sub">{sub}</p>}
          </div>
          {actions}
        </div>
      </header>
      <main className="cm-wrap">{children}</main>
    </div>
  )
}

export const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?'

export function AuthorLine({ author, at }: { author: AuthorDTO; at?: string }) {
  return (
    <div className="cm-who">
      <span className="cm-avatar" aria-hidden="true">{initial(author.name)}</span>
      <span>
        <b>{author.name}</b>
        <span className="cm-muted cm-small">
          {[author.grade && `Class ${author.grade.replace(/^class\s*/i, '')}`, author.school, author.city].filter(Boolean).join(' · ')}
          {at && ` · ${ago(at)}`}
        </span>
      </span>
    </div>
  )
}

export function ago(iso: string): string {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 60 * 24) return `${Math.floor(m / 60)} h ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

/** The live verdict as the student types; `blocked` disables the send button. */
export function useVerdict(text: string) {
  const verdict = useMemo(() => (text.trim() ? checkCommunityText(text) : null), [text])
  return { verdict, blocked: verdict?.verdict === 'block' }
}

export function VerdictNote({ text, testId }: { text: string; testId: string }) {
  const { verdict } = useVerdict(text)
  return (
    <div aria-live="polite" data-testid={testId}>
      {verdict?.verdict === 'block' && <p className="cm-note" data-tone="block">{verdict.message}</p>}
      {verdict?.verdict === 'care' && <p className="cm-note" data-tone="care">{verdict.message}</p>}
    </div>
  )
}

/** Shown when the API held text back for a caring adult: calm, never an error. */
export function CareCard({ message, onClose }: { message: string; onClose?: () => void }) {
  return (
    <div className="cm-note" data-tone="care" role="status" data-testid="community-care">
      <p className="m-0 font-extrabold">We’re here for you 💛</p>
      <p className="mt-1 mb-0">{message}</p>
      {onClose && <button type="button" className="cm-btn mt-2" data-variant="ghost" onClick={onClose} data-testid="community-care-close">OK</button>}
    </div>
  )
}

export function ErrorNote({ text, testId = 'community-error' }: { text: string; testId?: string }) {
  return text ? <p className="cm-note" data-tone="block" role="alert" data-testid={testId}>{text}</p> : null
}

const REASONS = ['Unkind or bullying', 'Asks for personal details or to meet', 'Not about learning', 'Something else worries me']

export function ReportButton({ targetType, targetId }: { targetType: 'post' | 'comment' | 'message'; targetId: number }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState(REASONS[0])
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState('')
  const tid = `community-report-${targetType}-${targetId}`
  if (state === 'done') return <span className="cm-small cm-muted" role="status" data-testid={`${tid}-done`}>Thanks, a moderator will look at it.</span>
  if (!open) {
    return (
      <button type="button" className="cm-btn" data-variant="quiet" onClick={() => setOpen(true)} data-testid={tid}>
        <Flag size={16} aria-hidden="true" />Report
      </button>
    )
  }
  async function send() {
    setState('busy'); setError('')
    const r = await api('/api/student/community/report', { method: 'POST', body: { targetType, targetId, reason } })
    if (r.ok) setState('done')
    else { setState('idle'); setError(r.error) }
  }
  return (
    <div className="cm-row w-full">
      <label className="sr-only" htmlFor={`${tid}-reason`}>Why are you reporting this?</label>
      <select id={`${tid}-reason`} className="cm-input w-auto flex-1" value={reason} onChange={e => setReason(e.target.value)} data-testid={`${tid}-reason`}>
        {REASONS.map(r => <option key={r}>{r}</option>)}
      </select>
      <button type="button" className="cm-btn" onClick={send} disabled={state === 'busy'} data-testid={`${tid}-send`}>Send report</button>
      <button type="button" className="cm-btn" data-variant="quiet" onClick={() => setOpen(false)} data-testid={`${tid}-cancel`}>Cancel</button>
      <ErrorNote text={error} testId={`${tid}-error`} />
    </div>
  )
}

const LANGS = [{ lang: 'en', label: 'English' }, { lang: 'te', label: 'తెలుగు' }, { lang: 'hi', label: 'हिन्दी' }] as const

export function TranslateBar({ targetType, targetId }: { targetType: 'post' | 'comment'; targetId: number }) {
  const [shown, setShown] = useState<{ lang: string; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  async function pick(lang: string) {
    if (shown?.lang === lang) { setShown(null); return }
    setBusy(lang); setError('')
    const r = await api<{ text: string }>('/api/student/community/translate', { method: 'POST', body: { targetType, targetId, lang } })
    setBusy(null)
    if (r.ok) setShown({ lang, text: r.data.text })
    else setError(r.error)
  }
  const tid = `community-translate-${targetType}-${targetId}`
  return (
    <div className="mt-2">
      <div className="cm-row" role="group" aria-label="Translate">
        <span className="cm-small cm-muted">Translate:</span>
        {LANGS.map(l => (
          <button key={l.lang} type="button" className="cm-chip" aria-pressed={shown?.lang === l.lang} disabled={busy !== null}
            onClick={() => pick(l.lang)} data-testid={`${tid}-${l.lang}`} lang={l.lang}>
            {busy === l.lang ? '…' : l.label}
          </button>
        ))}
      </div>
      {shown && <p className="cm-note mt-2 whitespace-pre-wrap" lang={shown.lang} data-testid={`${tid}-text`}>{shown.text}</p>}
      <ErrorNote text={error} testId={`${tid}-error`} />
    </div>
  )
}

export const KIND_LABEL: Record<string, string> = { learning: 'Learning', doubt: 'Doubt', discussion: 'Discussion' }

/** A post with its like / "This helped me" toggles. `link` makes the body open the post page. */
export function PostCard({ post, look, link, footer }: { post: PostDTO; look: Look; link: boolean; footer?: ReactNode }) {
  const [counts, setCounts] = useState({ likes: post.likes, helped: post.helped, mine: post.mine })
  const [error, setError] = useState('')
  async function toggle(kind: 'like' | 'helped') {
    const on = !counts.mine[kind]
    const r = await api<typeof counts>(`/api/student/community/posts/${post.id}/react`, { method: 'POST', body: { kind, on } })
    if (r.ok) { setCounts(r.data); setError('') } else setError(r.error)
  }
  const body = <p className="cm-body">{post.body}</p>
  return (
    <article className="cm-card" data-testid={`community-post-${post.id}`} aria-label={`${KIND_LABEL[post.kind] ?? post.kind} by ${post.author.name}`}>
      <AuthorLine author={post.author} at={post.createdAt} />
      <div className="cm-row mt-2">
        <span className="cm-tag" data-tone="accent">{KIND_LABEL[post.kind] ?? post.kind}</span>
        <span className="cm-tag">{post.subject}</span>
        {post.audience === 'school' && <span className="cm-tag">My school</span>}
      </div>
      {link ? <Link href={withLook(`/student/community/posts/${post.id}`, look)} className="block text-inherit no-underline" data-testid={`community-post-open-${post.id}`}>{body}</Link> : body}
      <div className="cm-row mt-3">
        <button type="button" className="cm-btn" data-variant="ghost" aria-pressed={counts.mine.like} onClick={() => toggle('like')}
          aria-label={`Like, ${counts.likes}`} data-testid={`community-like-${post.id}`}>
          <Heart size={16} aria-hidden="true" />{counts.likes}
        </button>
        <button type="button" className="cm-btn" data-variant="ghost" aria-pressed={counts.mine.helped} onClick={() => toggle('helped')}
          disabled={post.isMine} data-testid={`community-helped-${post.id}`}>
          <Lightbulb size={16} aria-hidden="true" />This helped me · {counts.helped}
        </button>
        {link && (
          <Link href={withLook(`/student/community/posts/${post.id}`, look)} className="cm-btn" data-variant="quiet" data-testid={`community-comments-${post.id}`}>
            <MessageCircle size={16} aria-hidden="true" />{post.commentCount} {post.commentCount === 1 ? 'reply' : 'replies'}
          </Link>
        )}
        {!post.isMine && <ReportButton targetType="post" targetId={post.id} />}
      </div>
      {footer}
      <ErrorNote text={error} testId={`community-post-error-${post.id}`} />
    </article>
  )
}

export function Loading({ label }: { label: string }) {
  return <p className="cm-muted" role="status" aria-busy="true" data-testid="community-loading">{label}</p>
}
