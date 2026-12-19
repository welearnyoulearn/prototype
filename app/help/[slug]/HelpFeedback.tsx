'use client'

import { useState } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'

export default function HelpFeedback({ slug }: { slug: string }) {
  const [sent, setSent] = useState<boolean | null>(null)

  async function vote(helpful: boolean) {
    setSent(helpful)
    await fetch('/api/help/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, helpful }) }).catch(() => {})
  }

  return (
    <section className="mt-10 rounded-xl border border-[#dce2db] bg-white p-4 sm:p-5" aria-live="polite" data-testid="help-feedback">
      {sent === null ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-medium">Was this helpful?</span>
          <button type="button" onClick={() => vote(true)} data-testid="help-feedback-yes" className="inline-flex items-center gap-1.5 rounded-full border border-[#cfd8cf] px-3 py-1.5 text-sm hover:border-[#245b46]"><ThumbsUp className="size-4" aria-hidden />Yes</button>
          <button type="button" onClick={() => vote(false)} data-testid="help-feedback-no" className="inline-flex items-center gap-1.5 rounded-full border border-[#cfd8cf] px-3 py-1.5 text-sm hover:border-[#245b46]"><ThumbsDown className="size-4" aria-hidden />No</button>
        </div>
      ) : (
        <p data-testid="help-feedback-thanks">{sent ? 'Thanks — glad it helped.' : 'Thanks for telling us. We will make this guide clearer; email us below if you are still stuck.'}</p>
      )}
    </section>
  )
}
