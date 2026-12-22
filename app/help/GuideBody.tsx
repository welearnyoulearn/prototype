import { PlayCircle } from 'lucide-react'
import { youtubeEmbedUrl } from '@/lib/help/guides'
import type { HelpGuide } from '@/lib/help/load'

/** One guide's content: the short answer, the video and the steps. Shared by /help/<slug> and the portals' Help tab. */
export default function GuideBody({ guide }: { guide: Pick<HelpGuide, 'title' | 'summary' | 'steps' | 'video_url'> }) {
  const video = guide.video_url ? youtubeEmbedUrl(guide.video_url) : null
  return (
    <>
      <div className="mt-6 rounded-xl border-l-4 border-[#245b46] bg-[#eef4f0] px-5 py-4" data-testid="help-summary">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#245b46]">In short</p>
        <p className="mt-1 leading-7 text-[#1b2620]">{guide.summary}</p>
      </div>

      {video && (
        <section id="video" className="mt-8 scroll-mt-24">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><PlayCircle className="size-5 text-[#245b46]" aria-hidden />Watch the video</h2>
          <div className="aspect-video overflow-hidden rounded-2xl border border-[#e3e8e3] bg-black shadow-sm">
            <iframe src={video} title={`Video: ${guide.title}`} className="size-full" loading="lazy" allow="encrypted-media; picture-in-picture" allowFullScreen data-testid="help-video" />
          </div>
        </section>
      )}

      <h2 className="mt-10 text-lg font-semibold">Step by step</h2>
      <ol className="relative mt-5" data-testid="help-steps">
        {guide.steps.map((s, n) => (
          <li key={n} id={`step-${n + 1}`} className="relative scroll-mt-24 pb-8 pl-12 last:pb-0">
            {n < guide.steps.length - 1 && <span aria-hidden className="absolute left-[15px] top-9 bottom-0 w-0.5 bg-[#dbe6df]" />}
            <span aria-hidden className="absolute left-0 top-0 grid size-8 place-items-center rounded-full bg-[#245b46] text-sm font-semibold text-white ring-4 ring-[#fbfaf7]">{n + 1}</span>
            <p className="pt-1 leading-7 whitespace-pre-line text-[#1b2620]"><span className="sr-only">Step {n + 1}: </span>{s.text}</p>
            {s.image_url && (
              // eslint-disable-next-line @next/next/no-img-element -- screenshots are on Cloudinary, already sized there
              <img src={s.image_url} alt={`Screenshot for step ${n + 1}`} loading="lazy" className="mt-4 w-full rounded-xl border border-[#e3e8e3] shadow-sm" />
            )}
          </li>
        ))}
      </ol>
    </>
  )
}
