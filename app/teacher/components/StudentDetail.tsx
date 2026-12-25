'use client'

import { useEffect, useState } from 'react'
import { InlineLoader } from '@/components/loaders'
import { readJson } from '@/lib/network/readJson'

export type StudentDetailData = {
  id: number
  name: string
  roll_number: string
  grade: string
  section: string
  email: string | null
  parent_name: string | null
  parent_phone: string | null
  parent_email: string | null
  status: string
}

type AttendanceRecord = {
  student_id: number
  date: string
  session: string
  status: 'present' | 'absent' | 'late'
}

function getMonthStr() {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`
}

// Per-student drill-down (attendance history, engagement score) — shared
// between My Students (class-teacher's own class) and the per-class
// Students tab in ClassView (any teacher assigned to that class), so both
// reach the identical view when a student is clicked.
export default function StudentDetail({
  student, classId, schoolId, backLabel, onBack,
}: {
  student: StudentDetailData
  classId: number
  schoolId: number
  backLabel: string
  onBack: () => void
}) {
  const [attRecords, setAttRecords] = useState<AttendanceRecord[]>([])
  const [engagementScore, setEngagementScore] = useState<number | null>(null)
  const [attStats, setAttStats] = useState({ total: 0, present: 0, absent: 0 })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setEngagementScore(null)
    // Same builder as the parent and student apps (lib/attendanceStudentView.ts) — so the percentage a
    // teacher sees here is exactly what the parent and the student see.
    fetch(`/api/attendance?view=student&student_id=${student.id}&month=${getMonthStr()}`)
      .then(readJson).catch(() => null)
      .then((view: { month?: { days: { date: string; status: string; morning: string | null; afternoon: string | null }[]; summary: { pct: number | null }; daysMarked: number; absentDays: number } } | null) => {
      if (cancelled) return
      const days = view?.month?.days ?? []
      const recs: AttendanceRecord[] = []
      for (const d of days) {
        if (d.morning)   recs.push({ student_id: student.id, date: d.date, session: 'morning',   status: d.morning } as AttendanceRecord)
        if (d.afternoon) recs.push({ student_id: student.id, date: d.date, session: 'afternoon', status: d.afternoon } as AttendanceRecord)
      }
      setAttRecords(recs)
      setAttStats({
        total: view?.month?.daysMarked ?? 0,
        present: days.filter(d => d.status === 'present' || d.status === 'late').length,
        absent: view?.month?.absentDays ?? 0,
      })
      setEngagementScore(view?.month?.summary.pct ?? 0)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [student.id])

  const attByDate = new Map<string, { morning?: string; afternoon?: string }>()
  attRecords.forEach(a => {
    const entry = attByDate.get(a.date) || {}
    entry[a.session as 'morning' | 'afternoon'] = a.status
    attByDate.set(a.date, entry)
  })
  const attDays = Array.from(attByDate.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  const totalDays = attStats.total
  const presentDays = attStats.present
  const absentDays = attStats.absent

  return (
    <div className="flex flex-col gap-4">
      <button onClick={onBack}
        className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 transition-colors self-start">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        {backLabel}
      </button>

      {loading ? (
        <InlineLoader portal="teacher" label="Loading student details…" size="lg" className="min-h-64" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

          {/* ── Left: Profile card ── */}
          <div className="lg:col-span-1 flex flex-col gap-4">
            <div className="bg-white rounded-2xl border border-border p-5 shadow-xs">
              <div className="flex flex-col items-center text-center mb-4">
                <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-green-800 text-2xl font-semibold text-white">
                  {student.name.charAt(0).toUpperCase()}
                </div>
                <h2 className="text-lg font-bold text-gray-900">{student.name}</h2>
                <p className="text-sm text-gray-500">{student.grade}-{student.section} · Roll {student.roll_number || '—'}</p>
                <span className={`mt-2 text-xs px-2.5 py-0.5 rounded-full font-medium ${student.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {student.status}
                </span>
              </div>

              <div className="space-y-3 text-sm">
                {student.email && (
                  <div className="flex items-center gap-2 text-gray-600">
                    <svg className="w-4 h-4 text-muted-foreground flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                    <span className="truncate">{student.email}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Engagement score */}
            {engagementScore !== null && (
              <div className="bg-white rounded-2xl border border-border p-5 shadow-xs">
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Engagement Score</h3>
                <div className="flex items-center gap-3">
                  <div className={`text-3xl font-bold ${engagementScore >= 70 ? 'text-green-600' : engagementScore >= 40 ? 'text-amber-500' : 'text-red-500'}`}>
                    {engagementScore}
                  </div>
                  <div className="flex-1">
                    <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${engagementScore >= 70 ? 'bg-green-500' : engagementScore >= 40 ? 'bg-amber-400' : 'bg-red-400'}`}
                        style={{ width: `${engagementScore}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">Based on attendance</p>
                  </div>
                </div>
              </div>
            )}

            {/* Parent contact */}
            <div className="bg-white rounded-2xl border border-border p-5 shadow-xs">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Parent / Guardian</h3>
              {student.parent_name || student.parent_phone ? (
                <div className="space-y-3">
                  {student.parent_name && (
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wide">Name</p>
                      <p className="text-sm font-medium text-gray-800">{student.parent_name}</p>
                    </div>
                  )}
                  {student.parent_phone && (
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wide">Phone</p>
                      <a href={`tel:${student.parent_phone}`} className="text-sm font-medium text-primary hover:underline flex items-center gap-1">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                        </svg>
                        {student.parent_phone}
                      </a>
                    </div>
                  )}
                  {student.parent_email && (
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wide">Email</p>
                      <a href={`mailto:${student.parent_email}`} className="text-sm text-primary hover:underline truncate block">{student.parent_email}</a>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No parent contact on record</p>
              )}
            </div>
          </div>

          {/* ── Right: Stats ── */}
          <div className="lg:col-span-2 flex flex-col gap-4">

            {/* Attendance summary */}
            <div className="bg-white rounded-2xl border border-border p-5 shadow-xs">
              <h3 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2">
                <svg className="w-4 h-4 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
                Attendance — {new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' })}
              </h3>

              {totalDays === 0 ? (
                <p className="text-sm text-muted-foreground">No attendance recorded this month</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-3 mb-4">
                    {[
                      { label: 'Days Tracked', val: totalDays, cls: 'text-gray-700' },
                      { label: 'Present', val: presentDays, cls: 'text-green-600' },
                      { label: 'Absent', val: absentDays, cls: 'text-red-600' },
                    ].map(item => (
                      <div key={item.label} className="bg-gray-50 rounded-lg p-3 text-center">
                        <p className={`text-xl font-bold ${item.cls}`}>{item.val}</p>
                        <p className="text-xs text-muted-foreground">{item.label}</p>
                      </div>
                    ))}
                  </div>

                  {totalDays > 0 && (
                    <div>
                      <div className="flex justify-between text-xs text-gray-500 mb-1">
                        <span>Attendance Rate</span>
                        <span className="font-semibold">{Math.round((presentDays / totalDays) * 100)}%</span>
                      </div>
                      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${Math.round((presentDays / totalDays) * 100)}%` }} />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
