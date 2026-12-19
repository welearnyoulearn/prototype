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
    <section id="feedback" className="mt-12 scroll-mt-24 rounded-2xl border border-[#e3e8e3] bg-white p-5 sm:p-6" aria-live="polite" data-testid="help-feedback">
      {sent === null ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="mr-auto font-semibold">Was this guide helpful?</span>
          <button type="button" onClick={() => vote(true)} data-testid="help-feedback-yes" className="inline-flex items-center gap-1.5 rounded-full border border-[#cfd8cf] px-4 py-2 text-sm font-medium transition hover:border-[#245b46] hover:bg-[#eef4f0]"><ThumbsUp className="size-4" aria-hidden />Yes</button>
          <button type="button" onClick={() => vote(false)} data-testid="help-feedback-no" className="inline-flex items-center gap-1.5 rounded-full border border-[#cfd8cf] px-4 py-2 text-sm font-medium transition hover:border-[#245b46] hover:bg-[#eef4f0]"><ThumbsDown className="size-4" aria-hidden />No</button>
        </div>
      ) : (
        <p data-testid="help-feedback-thanks">{sent ? 'Thanks — glad it helped.' : 'Thanks for telling us. We will make this guide clearer; email us below if you are still stuck.'}</p>
      )}
    </section>
  )
}
