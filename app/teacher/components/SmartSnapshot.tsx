'use client'

import { useEffect, useState } from 'react'
import NoticeCenter from '@/components/announcements/NoticeCenter'
import { Skeleton } from '@/components/ui/skeleton'
import { WlylMark } from '@/components/brand/WlylMark'
import { useFeature } from '@/lib/features-context'
import { todayIST } from '@/lib/attendanceRules'
import type { Overview as AttendanceOverview } from './attendance/types'
import { ArrowRight, BookOpenCheck, CalendarCheck, Check, ChevronRight, CircleHelp, GraduationCap, MessagesSquare, Users } from 'lucide-react'
import { readJson } from '@/lib/network/readJson'

type Teacher = {
  id: number
  name: string
  employee_id: string
  subject: string
  department: string
  qualification: string
  email: string
  phone: string
  class_teacher_grade: string | null
  class_teacher_section: string | null
  teaches_grades: string | null
}

type ClassInfo = {
  id: number
  grade: string
  section: string
  class_teacher_id: number | null
  class_teacher_name: string | null
}

type ClassSubjectAssignment = {
  id: number
  subject_name: string
  class_id: number
  grade: string
  section: string
}

type Props = {
  teacher: Teacher
  schoolId: number
  onNavigate: (nav: string) => void
  onViewClass: (cls: ClassInfo) => void
}


export default function SmartSnapshot({ teacher, schoolId, onNavigate, onViewClass }: Props) {
  // Class Management's class_subjects assignments — the actual source of
  // truth for which (class, subject) pairs a teacher is assigned, independent
  // of any other scheduling.
  const [classSubjects, setClassSubjects] = useState<ClassSubjectAssignment[]>([])
  const [classes, setClasses] = useState<ClassInfo[]>([])
  const [loading, setLoading] = useState(true)

  // Class health state — only fetched for class teachers
  const [classHealthLoading] = useState(false)
  const [classHealth] = useState<{
    total_students: number
    attendance_rate: number | null
    task_completion_rate: number | null
    avg_score: number | null
    doubts: { open: number; in_progress: number; resolved: number; total: number }
    doubt_patterns: { subject: string; count: number }[]
  } | null>(null)

  useEffect(() => {
    Promise.all([
      fetch(`/api/classes?school_id=${schoolId}`).then(readJson).catch(() => []),
      fetch(`/api/teachers/${teacher.id}/class-subjects`).then(readJson).catch(() => []),
    ]).then(([cls, classSubs]) => {
      setClasses(Array.isArray(cls) ? cls : [])
      setClassSubjects(Array.isArray(classSubs) ? classSubs : [])
    }).finally(() => setLoading(false))
  }, [teacher.id, schoolId])

  // What is waiting today. Both reads are the same ones the Attendance and Doubts screens make.
  const hasAttendance = useFeature('attendance')
  const hasDoubts = useFeature('student-doubts')
  const hasExams = useFeature('exam-marks')
  const hasSyllabus = useFeature('curriculum')
  const hasChat = useFeature('teacher-chat')
  const [attendance, setAttendance] = useState<AttendanceOverview | null>(null)
  const [doubtsWaiting, setDoubtsWaiting] = useState<number | null>(null)
  useEffect(() => {
    if (hasAttendance) {
      fetch(`/api/attendance/overview?date=${todayIST()}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null)).then((d: AttendanceOverview | null) => { if (d) setAttendance(d) }).catch(() => {})
    }
    if (hasDoubts) {
      fetch('/api/teacher/doubts')
        .then(r => (r.ok ? r.json() : null)).then(d => { if (Array.isArray(d?.clusters)) setDoubtsWaiting(d.clusters.length) }).catch(() => {})
    }
  }, [hasAttendance, hasDoubts, teacher.id])

  // Class health endpoint not available in wlylV1 — section stays hidden

  const ownClasses = classes.filter(c => c.class_teacher_id === teacher.id)
  const primaryOwnClass = ownClasses[0] ?? null
  const isClassTeacher = ownClasses.length > 0

  // Build My Classes list
  const classSet = new Map<string, { grade: string; section: string; subjects: string[]; classInfo: ClassInfo | null }>()
  ownClasses.forEach(info => {
    const key = `${info.grade}-${info.section}`
    classSet.set(key, { grade: info.grade, section: info.section, subjects: [], classInfo: info })
  })
  // Class Management assignments: which (class, subject) pairs this teacher is assigned to.
  classSubjects.forEach(a => {
    if (!a.grade || !a.section) return
    const key = `${a.grade}-${a.section}`
    if (!classSet.has(key)) {
      const info = classes.find(c => c.grade === a.grade && c.section === a.section) || null
      classSet.set(key, { grade: a.grade, section: a.section, subjects: [], classInfo: info })
    }
    const cls = classSet.get(key)!
    if (!cls.subjects.includes(a.subject_name)) cls.subjects.push(a.subject_name)
  })
  const myClasses = Array.from(classSet.values()).sort((a, b) => {
    const ga = parseInt(a.grade) || 0, gb = parseInt(b.grade) || 0
    return ga !== gb ? ga - gb : a.section.localeCompare(b.section)
  })

  const attendanceOf = (classId: number | undefined) => attendance?.classes.find(c => c.id === classId) ?? null
  const ownUnmarked = attendance && !attendance.nonWorking
    ? ownClasses.filter(c => { const a = attendanceOf(c.id); return a !== null && !a.morning.marked })
    : []
  const shortcuts = [
    { key: 'attendance', label: 'Take attendance', icon: CalendarCheck, show: hasAttendance },
    { key: 'exam-schedule', label: 'Enter marks', icon: GraduationCap, show: hasExams },
    { key: 'syllabus', label: 'Update syllabus', icon: BookOpenCheck, show: hasSyllabus },
    { key: 'teacher-chat', label: 'Message students', icon: MessagesSquare, show: hasChat },
    { key: 'my-students', label: 'Find a student', icon: Users, show: true },
  ].filter(x => x.show)
  const todayLabel = new Date(`${todayIST()}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

  return (
    <div className="space-y-6">
      <header className="wl-hero">
        <WlylMark className="wl-hero-mark" />
        <p className="text-sm font-medium text-white/80">{todayLabel}</p>
        <h1 className="mt-1.5">Welcome, {teacher.name.split(' ')[0]}.</h1>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="wl-hero-chip">{isClassTeacher ? `Class teacher · ${ownClasses.length} class${ownClasses.length === 1 ? '' : 'es'}` : 'Subject teacher'}</span>
          {teacher.subject && <span className="wl-hero-chip">{teacher.subject}</span>}
          {teacher.department && teacher.department !== teacher.subject && <span className="wl-hero-chip">{teacher.department}</span>}
          {teacher.employee_id && <span className="wl-hero-chip">Staff ID {teacher.employee_id}</span>}
        </div>
      </header>

      {/* What is waiting for this teacher today */}
      {(ownUnmarked.length > 0 || (doubtsWaiting ?? 0) > 0 || attendance?.nonWorking) && (
        <section className="wl-panel" aria-label="Waiting for you" data-testid="teacher-today-panel">
          <div className="wl-rows p-2">
            {attendance?.nonWorking && (
              <div className="wl-row">
                <span className="wl-panel-icon"><Check aria-hidden="true" /></span>
                <p className="text-sm font-medium">{attendance.nonWorking.kind === 'holiday' ? `Holiday today: ${attendance.nonWorking.title}` : 'Weekly off today'}. No attendance to take.</p>
              </div>
            )}
            {ownUnmarked.map(c => (
              <button key={c.id} type="button" onClick={() => onNavigate('attendance')} className="wl-row" data-testid={`teacher-today-attendance-${c.id}`}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-warning-soft text-warning"><CalendarCheck size={18} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Mark morning attendance for {c.grade}-{c.section}</span>
                  <span className="block text-[13px] text-muted-foreground">Not marked yet today</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
            {(doubtsWaiting ?? 0) > 0 && (
              <button type="button" onClick={() => onNavigate('doubts')} className="wl-row" data-testid="teacher-today-doubts">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-info-soft text-info"><CircleHelp size={18} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{doubtsWaiting} question{doubtsWaiting === 1 ? '' : 's'} with student doubts</span>
                  <span className="block text-[13px] text-muted-foreground">Waiting for your explanation</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            )}
          </div>
        </section>
      )}

      <nav aria-label="Quick actions" className="wl-quick">
        {shortcuts.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" onClick={() => onNavigate(key)} data-testid={`teacher-quick-${key}`}>
            <span aria-hidden="true"><Icon size={18} /></span>{label}
          </button>
        ))}
      </nav>

      {/* Class Health Summary — only for class teachers */}
      {isClassTeacher && (classHealth || classHealthLoading) && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-base font-bold text-gray-900">
              Class Health — {primaryOwnClass?.grade}-{primaryOwnClass?.section}
            </h3>
            <button onClick={() => onNavigate('doubts')} className="text-xs text-primary hover:underline">view doubts →</button>
          </div>

          {classHealthLoading && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[1,2,3,4].map(i => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
          )}

          {/* Doubt pattern warning */}
          {classHealth && classHealth.doubt_patterns.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-md p-3 mb-3 flex items-start gap-2">
              <svg className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <p className="text-xs font-semibold text-red-700">Doubt Pattern Alert</p>
                <p className="text-xs text-red-500 mt-0.5">
                  {classHealth.doubt_patterns.map(p => `${p.subject} (${p.count})`).join(', ')} — students struggling in last 7 days
                </p>
              </div>
            </div>
          )}

          {classHealth && <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              {
                label: 'Attendance',
                value: classHealth.attendance_rate !== null ? `${classHealth.attendance_rate}%` : '—',
                sub: 'This month',
                color: classHealth.attendance_rate !== null
                  ? classHealth.attendance_rate >= 75 ? 'text-green-600' : 'text-red-500'
                  : 'text-muted-foreground',
                bg: classHealth.attendance_rate !== null
                  ? classHealth.attendance_rate >= 75 ? 'bg-green-50' : 'bg-red-50'
                  : 'bg-gray-50',
              },
              {
                label: 'Task Completion',
                value: classHealth.task_completion_rate !== null ? `${classHealth.task_completion_rate}%` : '—',
                sub: `${classHealth.total_students} students`,
                color: classHealth.task_completion_rate !== null
                  ? classHealth.task_completion_rate >= 60 ? 'text-blue-600' : 'text-amber-500'
                  : 'text-muted-foreground',
                bg: classHealth.task_completion_rate !== null
                  ? classHealth.task_completion_rate >= 60 ? 'bg-blue-50' : 'bg-amber-50'
                  : 'bg-gray-50',
              },
              {
                label: 'Avg Score',
                value: classHealth.avg_score !== null ? `${classHealth.avg_score}` : '—',
                sub: 'Reviewed tasks',
                color: 'text-purple-600',
                bg: 'bg-purple-50',
              },
              {
                label: 'Open Doubts',
                value: classHealth.doubts.open + classHealth.doubts.in_progress,
                sub: `${classHealth.doubts.resolved} resolved`,
                color: (classHealth.doubts.open + classHealth.doubts.in_progress) > 5 ? 'text-orange-600' : 'text-gray-700',
                bg: (classHealth.doubts.open + classHealth.doubts.in_progress) > 5 ? 'bg-orange-50' : 'bg-gray-50',
              },
            ].map(item => (
              <div key={item.label} className={`${item.bg} rounded-md p-4`}>
                <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wide mb-1">{item.label}</p>
                <p className={`text-2xl font-bold ${item.color}`}>{item.value}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{item.sub}</p>
              </div>
            ))}
          </div>}
        </div>
      )}

      <section aria-labelledby="teacher-classes-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="teacher-classes-title" className="font-display text-xl font-semibold tracking-tight text-foreground">My classes</h2>
          {!loading && <span className="text-xs text-muted-foreground">{myClasses.length} assigned</span>}
        </div>
        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-live="polite" aria-busy="true" aria-label="Loading your classes">
            <span className="sr-only">Loading your classes…</span>
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-36 rounded-2xl" />)}
          </div>
        ) : myClasses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-input px-6 py-10">
            <p className="text-sm font-semibold text-foreground">Your classes will appear here</p>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">Ask your school administrator to assign your classes and subjects in Class Management.</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {myClasses.map(cls => {
              const isClassTeacherFor = cls.classInfo?.class_teacher_id === teacher.id
              const today = attendanceOf(cls.classInfo?.id)
              const attended = today ? today.morning.present + today.morning.late : 0
              return (
                <button key={`${cls.grade}-${cls.section}`} disabled={!cls.classInfo}
                  onClick={() => {
                    if (!cls.classInfo) return
                    onViewClass(cls.classInfo)
                  }}
                  data-testid={`teacher-class-card-${cls.grade}-${cls.section}`}
                  className="wl-class-card group">
                  <span className="flex w-full items-start justify-between gap-3">
                    <span className="font-display text-xl font-semibold tracking-tight">Grade {cls.grade}<span className="ml-1.5 font-normal text-muted-foreground">{cls.section}</span></span>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${isClassTeacherFor ? 'bg-role-soft text-role' : 'bg-muted text-muted-foreground'}`}>{isClassTeacherFor ? 'Class teacher' : 'Subject teacher'}</span>
                  </span>
                  <span className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{cls.subjects.length > 0 ? cls.subjects.join(', ') : 'Class overview'}</span>
                  <span className="mt-auto flex w-full items-center justify-between gap-3 pt-2 text-[13px]">
                    <span className="text-muted-foreground">
                      {today ? <>{today.studentCount} students{today.morning.marked ? <> · <b className="font-semibold text-success">{attended} in today</b></> : attendance?.nonWorking ? null : ' · not marked yet'}</> : null}
                    </span>
                    <ArrowRight size={17} className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-role" aria-hidden="true" />
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Notices: unread marks, animated greeting cards, acknowledgement */}
      <NoticeCenter schoolId={schoolId} />
    </div>
  )
}
