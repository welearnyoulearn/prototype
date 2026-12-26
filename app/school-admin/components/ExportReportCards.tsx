'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'

// ── Types ──────────────────────────────────────────────────────────────────

type ClassRow = { id: number; grade: string; section: string }

type ExamRow = {
  id: number
  exam_name: string
  exam_type: string
  exam_date: string | null
  status: string
  class_id: number
  grade: string
  section: string
}

type SubjectStat = {
  subject_name: string
  teacher_name: string
  max_marks: number
  pass_marks: number | null
  avg_marks: number | null
  pass_count: number
  fail_count: number
  absent_count: number
}

type StudentResult = {
  student_id: number
  name: string
  roll_number: string
  subjects: { subject_name: string; marks_obtained: number | null; is_absent: boolean; max_marks: number; pass_marks: number | null }[]
  total_obtained: number
  total_max: number
  percentage: number
  result: 'PASS' | 'FAIL' | 'ABSENT'
}

type MarksData = {
  exam: { exam_name: string; exam_type: string; exam_date: string; passing_pct: number; grade: string; section: string }
  subject_stats: SubjectStat[]
  student_results: StudentResult[]
}

// ── Helpers ────────────────────────────────────────────────────────────────

const EXAM_TYPE_LABELS: Record<string, string> = {
  unit_test: 'Unit Test', midterm: 'Midterm', final: 'Final Exam',
  quarterly: 'Quarterly', half_yearly: 'Half-Yearly', annual: 'Annual',
}

// ── Main Component ─────────────────────────────────────────────────────────

// The cards are shown on the page and also placed directly under <body>, hidden until printing. The
// print copy sits outside the app layout, so everything else can be hidden without hiding the cards (#499).
function PrintableCards({ children }: { children: ReactNode }) {
  return (
    <>
      <style>{`
        #report-card-root { display: none; }
        @media print {
          body > *:not(#report-card-root) { display: none !important; }
          #report-card-root { display: block !important; }
          #report-card-root .print-page { break-after: page; margin: 0 0 24px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          #report-card-root .print-page:last-child { break-after: auto; }
        }
      `}</style>
      <div className="space-y-6" data-testid="report-card-preview">{children}</div>
      {createPortal(<div id="report-card-root">{children}</div>, document.body)}
    </>
  )
}

export default function ExportReportCards({ schoolId }: { schoolId: number }) {
  // Shared data
  const [classes, setClasses]         = useState<ClassRow[]>([])
  const [exams, setExams]             = useState<ExamRow[]>([])
  const [loadingMeta, setLoadingMeta] = useState(true)

  // Report card
  const [rcExam, setRcExam]           = useState('')
  const [rcData, setRcData]           = useState<MarksData | null>(null)
  const [rcLoading, setRcLoading]     = useState(false)
  const [rcError, setRcError]         = useState('')

  // School info
  const [schoolName, setSchoolName]   = useState('')

  useEffect(() => {
    async function init() {
      setLoadingMeta(true)
      try {
        const [cr, er, sr] = await Promise.all([
          fetch(`/api/classes?school_id=${schoolId}`),
          fetch(`/api/exams?school_id=${schoolId}`),
          fetch(`/api/schools/${schoolId}`),
        ])
        if (cr.ok) { const d = await cr.json(); setClasses(d) }
        if (er.ok) {
          const d: ExamRow[] = await er.json()
          setExams(d.filter((e: ExamRow) => e.status === 'released'))
        }
        if (sr.ok) { const d = await sr.json(); setSchoolName(d.name) }
      } finally {
        setLoadingMeta(false)
      }
    }
    init()
  }, [schoolId])

  // ── Report card preview ──────────────────────────────────────────────────

  async function loadReportCard() {
    if (!rcExam) return
    setRcLoading(true); setRcError('')
    try {
      const r = await fetch(`/api/exams/${rcExam}/marks?school_id=${schoolId}`)
      if (!r.ok) { setRcError('Failed to load results'); return }
      const raw = await r.json()

      const exam = exams.find(e => String(e.id) === rcExam)
      if (!exam) return

      // GET /api/exams/[id]/marks nests exam fields under raw.exam and
      // returns the per-student rows under raw.students (not
      // raw.student_results) — this mismatch previously meant
      // passing_pct/exam_name always fell back to stale exam-list data and
      // student_results was always empty, silently rendering zero students
      // in the report card preview.
      const passingPct = raw.exam?.passing_pct ?? 35
      const data: MarksData = {
        exam: {
          exam_name:   raw.exam?.exam_name ?? exam.exam_name,
          exam_type:   exam.exam_type,
          exam_date:   exam.exam_date ?? '',
          passing_pct: passingPct,
          grade:       exam.grade,
          section:     exam.section,
        },
        subject_stats: (raw.subject_stats ?? []).map((s: { subject_name: string; teacher_name: string | null; max_marks: number; pass_marks: number | null; avg_marks: number | null; pass_count: number; fail_count: number; absent_count: number }) => ({
          subject_name: s.subject_name,
          teacher_name: s.teacher_name ?? '—',
          max_marks: s.max_marks,
          pass_marks: s.pass_marks,
          avg_marks: s.avg_marks,
          pass_count: s.pass_count,
          fail_count: s.fail_count,
          absent_count: s.absent_count,
        })),
        student_results: (raw.students ?? []).map((s: {
          student_id: number; name: string; roll_number: string
          subjects: Record<string, { marks_obtained: number | null; is_absent: boolean }>
          total_obtained: number | null; total_max: number; percentage: number | null; any_absent?: boolean
        }) => {
          const pct = s.percentage ?? 0
          const subjectsArr = Object.entries(s.subjects).map(([subject_name, m]) => {
            const subStat = (raw.subject_stats ?? []).find((ss: { subject_name: string }) => ss.subject_name === subject_name)
            return { subject_name, marks_obtained: m.marks_obtained, is_absent: m.is_absent, max_marks: subStat?.max_marks ?? 0, pass_marks: subStat?.pass_marks ?? null }
          })
          return {
            student_id: s.student_id,
            name: s.name,
            roll_number: s.roll_number,
            subjects: subjectsArr,
            total_obtained: s.total_obtained ?? 0,
            total_max: s.total_max,
            percentage: pct,
            result: s.any_absent ? 'ABSENT' : pct >= passingPct ? 'PASS' : 'FAIL',
          } satisfies StudentResult
        }),
      }
      setRcData(data)
    } finally {
      setRcLoading(false)
    }
  }

  function handlePrint() {
    window.print()
  }

  const selectedExamObj = exams.find(e => String(e.id) === rcExam)

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h2 className="text-lg font-semibold text-gray-900">Report cards</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Pick a released exam and print report cards</p>
      </div>

      {/* ── REPORT CARDS ──────────────────────────────────────────── */}
      {(
        <div className="space-y-5">
          {/* Selector */}
          <div className="bg-white border-y border-gray-200 py-5 flex flex-col items-stretch gap-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">Select Exam</label>
              <select
                className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                value={rcExam}
                onChange={e => { setRcExam(e.target.value); setRcData(null) }}
              >
                <option value="">Select published exam…</option>
                {exams.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.exam_name} — {e.grade}-{e.section}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={loadReportCard}
              disabled={!rcExam || rcLoading}
              className="px-5 py-2 bg-primary hover:bg-primary-strong text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
            >
              {rcLoading ? 'Loading…' : 'Generate'}
            </button>
            {rcData && (
              <button
                onClick={handlePrint}
                className="px-5 py-2 bg-primary hover:bg-primary-strong text-white text-sm font-medium rounded-md transition-colors flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                </svg>
                Print All
              </button>
            )}
          </div>

          {rcError && (
            <div className="bg-red-50 border border-red-100 text-red-600 text-sm px-4 py-3 rounded-xl">{rcError}</div>
          )}

          {/* Report cards preview */}
          {rcData && (
            <PrintableCards>
              {rcData.student_results.map((student) => (
                <div key={student.student_id}
                  className="print-page bg-white border border-gray-300 rounded-2xl overflow-hidden shadow-xs">

                  {/* Report card header */}
                  <div className="bg-primary-strong text-white px-8 py-5 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-widest opacity-75">Report Card</p>
                      <h3 className="text-xl font-bold mt-0.5">{schoolName || 'School'}</h3>
                    </div>
                    <div className="text-right">
                      <p className="text-xs opacity-75">{EXAM_TYPE_LABELS[rcData.exam.exam_type] ?? rcData.exam.exam_type}</p>
                      <p className="font-semibold">{rcData.exam.exam_name}</p>
                      <p className="text-xs opacity-75">Class {rcData.exam.grade}-{rcData.exam.section}</p>
                    </div>
                  </div>

                  {/* Student info */}
                  <div className="px-8 py-4 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
                    <div>
                      <p className="text-xs text-gray-500">Student Name</p>
                      <p className="text-lg font-bold text-gray-800">{student.name}</p>
                      {student.roll_number && (
                        <p className="text-xs text-muted-foreground">Roll No: {student.roll_number}</p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-gray-500">Exam Date</p>
                      <p className="text-sm font-medium text-gray-700">{rcData.exam.exam_date || '—'}</p>
                    </div>
                    <div className={`text-center px-6 py-3 rounded-xl ${
                      student.result === 'PASS' ? 'bg-green-100' :
                      student.result === 'ABSENT' ? 'bg-gray-100' : 'bg-red-100'
                    }`}>
                      <p className="text-xs text-gray-500">Result</p>
                      <p className={`text-2xl font-black ${
                        student.result === 'PASS' ? 'text-green-600' :
                        student.result === 'ABSENT' ? 'text-gray-500' : 'text-red-600'
                      }`}>{student.result}</p>
                    </div>
                  </div>

                  {/* Marks table */}
                  <div className="px-8 py-4 overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b-2 border-gray-200">
                          <th className="text-left py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Subject</th>
                          <th className="text-center py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Max Marks</th>
                          <th className="text-center py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Obtained</th>
                          <th className="text-center py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {student.subjects.map(sub => {
                          const pct = sub.max_marks > 0 && !sub.is_absent && sub.marks_obtained != null
                            ? Math.round((sub.marks_obtained / sub.max_marks) * 100) : null
                          // A subject with its own configured pass_marks is
                          // judged against that directly, same as the class
                          // teacher's review screen and admin analytics —
                          // falls back to the exam-wide percentage only for a
                          // subject nobody's configured yet.
                          const subjectFailed = !sub.is_absent && sub.marks_obtained != null && (
                            sub.pass_marks != null ? sub.marks_obtained < sub.pass_marks : pct != null && pct < rcData.exam.passing_pct
                          )
                          return (
                            <tr key={sub.subject_name} className="border-b border-gray-100">
                              <td className="py-2.5 font-medium text-gray-800">{sub.subject_name}</td>
                              <td className="py-2.5 text-center text-gray-600">{sub.max_marks}</td>
                              <td className={`py-2.5 text-center font-semibold ${
                                sub.is_absent ? 'text-muted-foreground' :
                                subjectFailed ? 'text-red-500' : 'text-gray-800'
                              }`}>
                                {sub.is_absent ? 'AB' : sub.marks_obtained ?? '—'}
                              </td>
                              <td className="py-2.5 text-center text-gray-500 text-xs">{pct != null ? `${pct}%` : '—'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-gray-200 bg-gray-50">
                          <td className="py-3 font-bold text-gray-800">Total</td>
                          <td className="py-3 text-center font-bold text-gray-800">{student.total_max}</td>
                          <td className="py-3 text-center font-bold text-gray-800">{student.total_obtained}</td>
                          <td className="py-3 text-center font-bold text-primary">{student.percentage}%</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Footer */}
                  <div className="px-8 py-3 border-t border-gray-100 flex items-center justify-between bg-gray-50">
                    <p className="text-xs text-muted-foreground">Passing criteria: {rcData.exam.passing_pct}% overall</p>
                    <p className="text-xs text-muted-foreground">Generated by WLYL School Management</p>
                  </div>
                </div>
              ))}
            </PrintableCards>
          )}
        </div>
      )}
    </div>
  )
}
