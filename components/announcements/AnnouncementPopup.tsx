'use client'

import { useEffect, useState } from 'react'
import NoticeModal from './NoticeModal'
import { announceChange, withReader } from './announcementEvents'
import { pickPopupNotices } from '@/lib/announcementPopup'
import type { Lang, NoticeItem } from './types'
import { toast } from 'sonner'

// A new announcement pops up once per person. The server remembers "seen" per account, so it never comes
// back on this or any other device (rules in lib/announcementPopup.ts).
export default function AnnouncementPopup({
  schoolId, lang = 'en', schoolName,
}: {
  schoolId: number
  lang?: Lang
  schoolName?: string
}) {
  const [queue, setQueue] = useState<NoticeItem[]>([])
  const [total, setTotal] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetch(withReader(`/api/announcements?school_id=${schoolId}`))
      .then(r => (r.ok ? r.json() : []))
      .then((data: unknown) => {
        if (cancelled) return
        const list = Array.isArray(data) ? (data as NoticeItem[]) : []
        const picked = pickPopupNotices(list)
        if (picked.length === 0) return
        setQueue(picked)
        setTotal(picked.length)
        // Mark them all seen the moment they are shown, so a closed tab or a reload never repeats them.
        Promise.all(picked.map(n => fetch(withReader(`/api/announcements/${n.id}/read`), { method: 'POST' }).catch(() => null)))
          .then(() => announceChange())
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [schoolId])

  const current = queue[0]
  if (!current) return null

  // "I have read this" closes the popup (on to the next one, if any); the notice stays in the Announcements tab
  async function acknowledge(id: number) {
    setQueue(q => q.filter(n => n.id !== id))
    const res = await fetch(withReader(`/api/announcements/${id}/ack`), { method: 'POST' })
    if (!res.ok) toast.error('Your confirmation was not sent. Please confirm again in Announcements.')
    announceChange()
  }

  return (
    <div data-testid="announcement-popup" data-remaining={queue.length} data-total={total}>
      <NoticeModal notice={current} schoolName={schoolName} lang={lang} onClose={() => setQueue(q => q.slice(1))} onAck={acknowledge} />
    </div>
  )
}
