import Infi, { type InfiMood } from './Infi'
import PlaySticker from './PlaySticker'
import { Sticker, subjectSticker } from './stickers'

/** The countdown to the student's next exam, above the exam calendar. */
export default function NextExam({ exam, days, countdown }: { exam: { exam_name: string; subjects: string[] } | null; days: number; countdown: string | null }) {
  const [mood, line]: [InfiMood, string] = !exam ? ['happy', 'No exams in the next 60 days. Enjoy learning!']
    : days === 0 ? ['cheer', 'Today is the day. You’ve got this!']
    : days <= 3 ? ['think', 'Nearly here! A little revision each day helps.']
    : ['wave', 'Plenty of time. Let’s get ready together!']
  return (
    <div className="sb-card relative flex items-center gap-4 p-5" data-tone={!exam ? 'mint' : days <= 3 ? 'orange' : 'yellow'} data-testid="next-exam" data-days={exam ? days : undefined}>
      <Infi mood={mood} size={96} />
      <div className="min-w-0 flex-1">
        {exam && <p className="text-sm font-extrabold">Next: {exam.exam_name}</p>}
        {exam && <p className="sb-display mt-1 text-4xl">{countdown}</p>}
        <p className={exam ? 'sb-hand mt-2' : 'sb-display text-2xl'}>{line}</p>
        {exam && exam.subjects.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Subjects">
            {exam.subjects.map(s => <li key={s} className="sb-chip" data-tone="paper"><Sticker name={subjectSticker(s)} size="xs" />{s}</li>)}
          </ul>
        )}
      </div>
      <PlaySticker name={exam ? 'hourglass' : 'balloon'} size="hero" tilt={10} className="hidden sm:inline-block" />
    </div>
  )
}
