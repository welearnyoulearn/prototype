'use client'

// Career guidance (#661), parent side: what the child's interests activity points to, the careers they saved, the
// stream options in Class 9 and 10, and the talk-together guide. Read-only; the child's single answers aren't shown.
// #671: and a paid one-to-one online session with a career counsellor WLYL has checked, booked on a calendar.
import { useEffect, useState } from 'react'
import { Loading } from '@/components/ui/loading'
import type { CareerKey, InterestArea } from '@/lib/careers/content'
import { CareerList, InterestChips, NmmsNote, StreamList, TalkTogether, type StreamView } from '@/app/components/careers/CareerParts'
import ParentExperts from './ParentExperts'

type Data = {
  enabled: boolean; inCareerClass?: boolean; grade?: string; completed?: boolean; topAreas?: InterestArea[]
  saved?: CareerKey[]; showsStreams?: boolean; streams?: StreamView[]
}

export default function ParentCareers({ studentId, studentName }: { studentId: number; studentName: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [problem, setProblem] = useState('')
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/parent/careers?student_id=${studentId}`, { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Data> })
      .then(d => { if (!cancelled) setData(d) })
      .catch(() => { if (!cancelled) setProblem('Could not load career guidance. Please try again.') })
    return () => { cancelled = true }
  }, [studentId])

  if (problem) return <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{problem}</p>
  if (!data) return <Loading />
  if (!data.enabled) return <p className="text-sm text-gray-600">Career guidance isn’t switched on for this school.</p>
  if (!data.inCareerClass) return <p className="text-sm text-gray-600" data-testid="parent-careers-not-class">Career guidance is for Class 8, 9 and 10. It will open for {studentName} in Class 8.</p>

  const areas = data.topAreas ?? []
  const saved = data.saved ?? []
  return (
    <div className="mx-auto max-w-4xl space-y-6" data-testid="parent-careers">
      <div>
        <h2 className="text-xl font-bold text-gray-900">Career guidance for {studentName}</h2>
        <p className="text-sm text-gray-600">Free guidance for Class 8 to 10: what {studentName} enjoys, jobs that use it, and studies after Class 10.</p>
      </div>

      <section className="rounded-2xl border bg-white p-4" data-testid="parent-careers-interests">
        <h3 className="font-semibold text-gray-900">What {studentName} enjoys</h3>
        {data.completed
          ? (areas.length ? <div className="mt-2"><InterestChips areas={areas} testid="parent-careers-areas" /></div>
            : <p className="text-sm text-gray-600">Nothing stood out in the activity yet.</p>)
          : <p className="text-sm text-gray-600">{studentName} hasn’t done the short interests activity yet. It’s in the student portal under My future.</p>}
      </section>

      {data.showsStreams && (data.streams ?? []).length > 0 && (
        <section className="space-y-3">
          <h3 className="font-semibold text-gray-900">After Class 10: options to look at together</h3>
          <StreamList streams={data.streams ?? []} who="child" />
        </section>
      )}

      <section className="space-y-3">
        <h3 className="font-semibold text-gray-900">{saved.length ? `Careers ${studentName} saved` : 'Careers to read about'}</h3>
        {saved.length > 0 && !showAll
          ? <CareerList areas={areas} saved={saved} only={saved} who="child" />
          : <CareerList areas={areas} saved={saved} who="child" />}
        {saved.length > 0 && (
          <button type="button" className="text-sm font-semibold text-indigo-700 underline" onClick={() => setShowAll(v => !v)} data-testid="parent-careers-show-all">
            {showAll ? 'Show only saved careers' : 'Show all careers'}
          </button>
        )}
      </section>

      {data.grade && /(^|\D)8$/.test(data.grade) && <NmmsNote />}
      <TalkTogether />
      <section className="border-t pt-6" data-testid="parent-careers-sessions">
        <ParentExperts studentId={studentId} studentName={studentName} kind="career_counsellor" />
      </section>
    </div>
  )
}
