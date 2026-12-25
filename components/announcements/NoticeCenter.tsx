'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { announceChange, ANNOUNCEMENTS_CHANGED, withReader } from './announcementEvents'
import { getTemplate } from '@/lib/announcementTemplates'
import NoticeModal from './NoticeModal'
import { localised, type Lang, type NoticeItem } from './types'
import { AlertTriangle, ArrowUpRight, CalendarDays, FileText, Megaphone, Pin, Search } from 'lucide-react'
import { Sticker, type StickerName, type Tone } from '@/app/student/components/stickers'
import { StudentEmptyState, StudentPageIntro } from '@/app/student/components/StudentExperience'
import InfiSays from '@/app/student/components/InfiSays'
import { toast } from 'sonner'

const TX = {
  en: { title: 'School notices', newCount: (n: number) => `${n} new`, viewAll: 'View all notices', search: 'Search notices…', all: 'All', unread: 'Unread', pinned: 'Pinned', action: 'Action needed', past: 'Past', none: 'No notices found', new: 'NEW', actionTag: 'Action needed', urgent: 'Urgent', back: 'Close', of: (a: number, b: number) => `Showing ${a} of ${b}` },
  te: { title: 'పాఠశాల నోటీసులు', newCount: (n: number) => `${n} కొత్తవి`, viewAll: 'అన్ని నోటీసులు చూడండి', search: 'నోటీసులు వెతకండి…', all: 'అన్నీ', unread: 'చదవనివి', pinned: 'పిన్ చేసినవి', action: 'చర్య అవసరం', past: 'పాతవి', none: 'నోటీసులు లేవు', new: 'కొత్త', actionTag: 'చర్య అవసరం', urgent: 'అత్యవసరం', back: 'మూసివేయి', of: (a: number, b: number) => `${b} లో ${a}` },
  hi: { title: 'स्कूल सूचनाएँ', newCount: (n: number) => `${n} नई`, viewAll: 'सभी सूचनाएँ देखें', search: 'सूचनाएँ खोजें…', all: 'सभी', unread: 'अपठित', pinned: 'पिन की गई', action: 'कार्रवाई आवश्यक', past: 'पुरानी', none: 'कोई सूचना नहीं', new: 'नई', actionTag: 'कार्रवाई आवश्यक', urgent: 'अत्यावश्यक', back: 'बंद करें', of: (a: number, b: number) => `${b} में से ${a}` },
} as const

const TYPE_ICON: Record<string, typeof FileText> = { general: FileText, circular: FileText, event: CalendarDays, alert: AlertTriangle }
type Filter = 'all' | 'unread' | 'pinned' | 'action' | 'past'
const FILTERS: Filter[] = ['all', 'unread', 'pinned', 'action', 'past']
const FILTER_STICKER: Record<Filter, StickerName> = { all: 'megaphone', unread: 'sparkles', pinned: 'pushpin', action: 'memo', past: 'hourglass' }

function fmt(s: string) {
  return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

// The notices card for teacher / student / parent dashboards: latest notices with unread marks,
// a full searchable list, and the notice card popup (animated greeting cards for festive notices).
// Pop-ups for new notices live in AnnouncementPopup (once per person); this is the list people come back to.
export default function NoticeCenter({
  schoolId, lang = 'en', schoolName, preview = 4, experience = 'shared', mode = 'card',
}: {
  schoolId: number
  lang?: Lang
  schoolName?: string
  preview?: number
  experience?: 'student' | 'shared'
  // 'card' = the dashboard summary; 'page' = the full Announcements tab (every announcement, searchable)
  mode?: 'card' | 'page'
}) {
  const isStudent = experience === 'student'
  const tx = TX[lang]
  const [items, setItems] = useState<NoticeItem[]>([])
  const [past, setPast] = useState<NoticeItem[] | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  useEffect(() => {
    let cancelled = false
    const load = () => {
      fetch(withReader(`/api/announcements?school_id=${schoolId}`))
        .then(r => (r.ok ? r.json() : []))
        .then((data: unknown) => {
          if (cancelled) return
          setItems(Array.isArray(data) ? (data as NoticeItem[]) : [])
          setLoaded(true)
        })
        .catch(() => { if (!cancelled) setLoaded(true) })
    }
    load()
    // The login popup marks notices seen; refresh so the NEW marks match
    window.addEventListener(ANNOUNCEMENTS_CHANGED, load)
    return () => { cancelled = true; window.removeEventListener(ANNOUNCEMENTS_CHANGED, load) }
  }, [schoolId])

  const loadPast = useCallback(async () => {
    if (past !== null) return
    try {
      const r = await fetch(withReader(`/api/announcements?school_id=${schoolId}&scope=past`))
      const data: unknown = r.ok ? await r.json() : []
      setPast(Array.isArray(data) ? (data as NoticeItem[]) : [])
    } catch { setPast([]) }
  }, [past, schoolId])

  // The Announcements tab keeps every announcement, including expired ones
  useEffect(() => {
    if (mode !== 'page') return
    const t = window.setTimeout(() => { void loadPast() }, 0)
    return () => window.clearTimeout(t)
  }, [mode, loadPast])

  const activeId = openId
  const all = useMemo(() => [...items, ...(past ?? [])], [items, past])
  const active = activeId !== null ? all.find(n => n.id === activeId) ?? null : null

  const patch = (id: number, change: Partial<NoticeItem>) => {
    setItems(prev => prev.map(n => (n.id === id ? { ...n, ...change } : n)))
    setPast(prev => (prev ? prev.map(n => (n.id === id ? { ...n, ...change } : n)) : prev))
  }

  // Opening a notice records "seen" (once)
  useEffect(() => {
    if (!active || active.seen) return
    patch(active.id, { seen: true })
    fetch(withReader(`/api/announcements/${active.id}/read`), { method: 'POST' }).then(() => announceChange()).catch(() => {})
  }, [active?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function acknowledge(id: number) {
    patch(id, { acked: true, seen: true })
    const res = await fetch(withReader(`/api/announcements/${id}/ack`), { method: 'POST' })
    if (!res.ok) { patch(id, { acked: false }); toast.error('Your confirmation was not sent. Please try again.'); return }
    announceChange()
  }

  function closeModal() {
    setOpenId(null)
  }

  // The dashboard card is for what still needs the reader: notices they have not opened yet, ones that still need
  // acknowledging, and pinned ones. Once a notice is read (and acknowledged, if it asks for that) it leaves the card
  // and stays in the Announcements tab and in "View all".
  const cardItems = useMemo(() => items.filter(n => !n.seen || (n.requires_ack && !n.acked) || n.pinned), [items])
  const unread = items.filter(n => !n.seen).length
  const urgent = items.filter(n => n.priority === 'urgent' && !n.seen).length

  const filtered = useMemo(() => {
    const base = filter === 'past' ? (past ?? []) : mode === 'page' && filter === 'all' ? [...items, ...(past ?? [])] : items
    const q = query.trim().toLowerCase()
    return base.filter(n => {
      if (filter === 'unread' && n.seen) return false
      if (filter === 'pinned' && !n.pinned) return false
      if (filter === 'action' && !(n.requires_ack && !n.acked)) return false
      if (!q) return true
      const l = localised(n, lang)
      return `${l.title} ${l.content}`.toLowerCase().includes(q)
    })
  }, [items, past, filter, query, lang, mode])

  if (!loaded) return null
  if (cardItems.length === 0 && !active && mode === 'card') return null

  const noteTone = (n: NoticeItem): Tone => {
    if (n.priority === 'urgent') return 'coral'
    if (n.requires_ack && !n.acked) return 'yellow'
    if (getTemplate(n.template_key)?.greeting) return 'pink'
    if (n.announcement_type === 'event') return 'blue'
    return 'paper'
  }

  const pinNote = (n: NoticeItem, index: number) => {
    const tpl = getTemplate(n.template_key)
    const l = localised(n, lang)
    return (
      <button key={n.id} data-testid={`notice-row-${n.id}`} onClick={() => setOpenId(n.id)}
        className="sb-pin-note" data-tone={noteTone(n)} style={{ '--tilt': `${[-1.5, 1.2, -.8, 1.6][index % 4]}deg` } as React.CSSProperties}>
        <Sticker name="pushpin" size="sm" tilt={index % 2 ? 18 : -14} />
        <span className="flex flex-wrap items-center gap-1.5">
          {!n.seen && <span data-testid={`notice-new-dot-${n.id}`} className="sb-chip" data-tone="blue">{tx.new}</span>}
          {n.priority === 'urgent' && <span className="sb-chip" data-tone="coral">{tx.urgent}</span>}
          {n.requires_ack && !n.acked && <span className="sb-chip" data-tone="yellow">{tx.actionTag}</span>}
          {n.pinned && <span className="sb-chip" data-tone="paper"><Pin size={11} aria-hidden="true" />Pinned</span>}
        </span>
        <span className={`text-[15px] leading-snug ${n.seen ? 'font-semibold' : 'font-extrabold'}`}>{tpl?.greeting ? `${tpl.emoji} ` : ''}{l.title}</span>
        <span className="mt-auto text-xs font-semibold text-[var(--look-text,#6b604f)]">{n.created_by_name ? `${n.created_by_name} · ` : ''}{fmt(n.published_at ?? n.created_at)}</span>
      </button>
    )
  }

  const row = (n: NoticeItem) => {
    const tpl = getTemplate(n.template_key)
    const l = localised(n, lang)
    const TypeIcon = TYPE_ICON[n.announcement_type] ?? FileText
    return (
      <button key={n.id} data-testid={`notice-row-${n.id}`} onClick={() => setOpenId(n.id)}
        className={`w-full text-left flex items-start gap-3 px-4 py-3 hover:bg-gray-50 transition-colors ${n.priority === 'urgent' ? 'bg-red-50/40' : ''}`}>
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center text-[var(--look-action,#245b46)]" aria-hidden>{tpl?.greeting ? tpl.emoji : <TypeIcon size={17} />}</span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 flex-wrap">
            {n.pinned && <Pin size={13} className="text-[var(--look-action,#245b46)]" aria-label="pinned" />}
            <span className={`text-sm leading-snug ${n.seen ? 'font-medium text-gray-700' : 'font-bold text-gray-900'} truncate`}>{l.title}</span>
            {n.priority === 'urgent' && <span className="text-[10px] font-bold uppercase text-red-600">● {tx.urgent}</span>}
            {n.requires_ack && !n.acked && <span className="text-[10px] font-bold uppercase text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full">{tx.actionTag}</span>}
          </span>
          <span className="block text-xs text-gray-400 mt-0.5 truncate">{n.created_by_name ?? ''} · {fmt(n.published_at ?? n.created_at)}</span>
        </span>
        {!n.seen && <span data-testid={`notice-new-dot-${n.id}`} className="mt-1.5 text-[10px] font-extrabold text-white bg-indigo-500 px-1.5 py-0.5 rounded-full">{tx.new}</span>}
      </button>
    )
  }

  const panelInner = (
    <>
            <div className="px-5 pt-5 pb-3 space-y-3 border-b border-gray-100">
              <div className="flex items-center justify-between">
                <p id="notice-panel-title" data-testid="notice-panel-title" className="flex items-center gap-2 text-base font-semibold text-gray-900"><Megaphone size={17} className="text-[var(--look-action,#245b46)]" />{tx.title}</p>
                {mode === 'card' && <button data-testid="notice-panel-close" onClick={() => setShowAll(false)} className="text-gray-400 hover:text-gray-600 text-xl leading-none px-2">×</button>}
              </div>
              <label className="relative block"><span className="sr-only">{tx.search}</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input data-testid="notices-search" value={query} onChange={e => setQuery(e.target.value)} placeholder={tx.search}
                className="w-full border border-gray-200 rounded-md py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--look-action,#245b46)]/20 focus:border-[var(--look-action,#245b46)]" /></label>
              <div className="flex gap-1.5 flex-wrap">
                {FILTERS.map(f => (
                  <button key={f} data-testid={`notices-filter-${f}`}
                    onClick={() => { setFilter(f); if (f === 'past') loadPast() }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${filter === f ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                    {tx[f]}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-y-auto divide-y divide-gray-50 flex-1">
              {filtered.length === 0
                ? <p className="text-center text-sm text-gray-400 py-12">{tx.none}</p>
                : filtered.map(row)}
            </div>
            <p className="px-5 py-2 text-[11px] text-gray-400 border-t border-gray-100">{tx.of(filtered.length, filter === 'past' ? (past?.length ?? 0) : items.length)}</p>
    </>
  )

  // Students get the same search, filters and notices on the pinboard they know from their home page.
  const studentBoard = (
    <div className="space-y-5">
      <label className="sb-search"><Sticker name="magnifying-glass" size="xs" /><span className="sr-only">{tx.search}</span>
        <input data-testid="notices-search" value={query} onChange={e => setQuery(e.target.value)} placeholder={tx.search} className="w-full py-2.5 pl-10 pr-3 text-sm font-semibold" />
      </label>
      <div className="sb-seg">
        {FILTERS.map(f => (
          <button key={f} type="button" aria-pressed={filter === f} data-testid={`notices-filter-${f}`} onClick={() => { setFilter(f); if (f === 'past') loadPast() }}>
            <Sticker name={FILTER_STICKER[f]} size="xs" />{tx[f]}
          </button>
        ))}
      </div>
      {filtered.length === 0
        ? <StudentEmptyState sticker="megaphone" mood={query ? 'think' : 'happy'} tone="blue" title={tx.none} description={query ? 'Try a different word, or another filter.' : 'Nothing here right now.'} />
        : <div className="sb-board"><div className="sb-board-notes">{filtered.map(pinNote)}</div></div>}
      <p className="text-xs font-semibold text-[var(--look-text,#6b604f)]">{tx.of(filtered.length, filter === 'past' ? (past?.length ?? 0) : items.length)}</p>
    </div>
  )

  if (mode === 'page' && isStudent) {
    return (
      <>
        <div data-testid="announcements-tab">
          <StudentPageIntro eyebrow="From your school" title={tx.title} sticker="megaphone" tone="orange" description="Everything your school has shared with you. Tap a note to open it." />
          <div className="mb-6"><InfiSays mood={unread > 0 ? 'wow' : 'happy'} testId="notices-infi">{unread > 0 ? `${unread} new note${unread === 1 ? '' : 's'} on the board!` : 'You have read them all. Well done!'}</InfiSays></div>
          {studentBoard}
        </div>
        {active && <NoticeModal notice={active} schoolName={schoolName} lang={lang} onClose={closeModal} onAck={acknowledge} />}
      </>
    )
  }

  if (mode === 'page') {
    return (
      <>
        <div data-testid="announcements-tab" className="bg-white border border-gray-200 rounded-lg flex flex-col max-w-3xl [html:not(:has([data-look=classic]))_&]:max-w-5xl mx-auto">{panelInner}</div>
        {active && <NoticeModal notice={active} schoolName={schoolName} lang={lang} onClose={closeModal} onAck={acknowledge} />}
      </>
    )
  }

  return (
    <>
      {cardItems.length > 0 && isStudent && (
        <section data-testid="notice-center" className="sb-board" aria-labelledby="notice-center-title">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Sticker name="megaphone" size="lg" tilt={-12} />
              <h2 id="notice-center-title" className="sb-display text-3xl">{tx.title}</h2>
              {unread > 0 && <span data-testid="notice-unread-badge" className="sb-chip" data-size="lg" data-tone="blue">{tx.newCount(unread)}</span>}
              {urgent > 0 && <span className="sb-chip" data-size="lg" data-tone="coral">{urgent} {tx.urgent}</span>}
            </div>
            <button data-testid="notice-viewall" onClick={() => setShowAll(true)} className="sb-btn" data-size="sm" data-variant="dark">
              {tx.viewAll}{items.length > preview ? ` (${items.length})` : ''}<ArrowUpRight size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="sb-board-notes">{cardItems.slice(0, preview).map(pinNote)}</div>
        </section>
      )}

      {cardItems.length > 0 && !isStudent && (
        <section data-testid="notice-center" className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs" aria-labelledby="notice-center-title">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Megaphone size={17} className="text-[var(--look-action,#245b46)]" aria-hidden="true" />
              <p id="notice-center-title" className="text-base font-semibold text-foreground">{tx.title}</p>
              {unread > 0 && <span data-testid="notice-unread-badge" className="text-[10px] bg-indigo-600 text-white font-bold px-2 py-0.5 rounded-full">{tx.newCount(unread)}</span>}
              {urgent > 0 && <span className="text-[10px] bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded-full">{urgent} {tx.urgent}</span>}
            </div>
          </div>
          <div className="divide-y divide-gray-50">{cardItems.slice(0, preview).map(row)}</div>
          <button data-testid="notice-viewall" onClick={() => setShowAll(true)}
            className="w-full px-4 py-2.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 border-t border-gray-100 transition-colors">
            {tx.viewAll}{items.length > preview ? ` (${items.length})` : ''} →
          </button>
        </section>
      )}

      {showAll && (
        <div className="fixed inset-0 z-[250] bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setShowAll(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="notice-panel-title" data-testid="notice-panel" data-student-ui={isStudent ? '' : undefined} className="bg-white w-full sm:max-w-xl max-h-[88vh] rounded-t-lg sm:rounded-lg shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
            {isStudent ? (
              <div className="overflow-y-auto rounded-[21px] bg-[var(--sb-cream)] p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <p id="notice-panel-title" data-testid="notice-panel-title" className="sb-display flex items-center gap-2 text-2xl"><Sticker name="megaphone" size="md" tilt={-10} />{tx.title}</p>
                  <button type="button" data-testid="notice-panel-close" aria-label={tx.back} onClick={() => setShowAll(false)} className="sb-icon-btn text-xl leading-none">×</button>
                </div>
                {studentBoard}
              </div>
            ) : panelInner}
          </div>
        </div>
      )}

      {active && <NoticeModal notice={active} schoolName={schoolName} lang={lang} onClose={closeModal} onAck={acknowledge} />}
    </>
  )
}
