'use client'

import SetupChecklist from './SetupChecklist'
import { useEffect, useState, useCallback } from 'react'
import { useFeature } from '@/lib/features-context'
import { Skeleton } from '@/components/ui/skeleton'
import { ArrowRight, BookOpenCheck, CalendarCheck, CalendarDays, GraduationCap, IndianRupee, RefreshCw, School, UserPlus, Users, UsersRound } from 'lucide-react'
import { PageHeader, Panel } from '@/components/portal/PageHeader'
import { CountUp, RingGauge, StatTile } from '@/components/portal/StatTile'
import { todayIST } from '@/lib/attendanceRules'

type Props = { schoolId: number; onNavigate?: (key: string) => void }

type Stats          = { teachers: number; students: number; classes: number }
type AttendanceSummary = { class_id: number; grade: string; section: string; morning_present: number; morning_absent: number; morning_total: number; morning_marked: boolean }
type ExamRow           = { id: number; exam_name: string; exam_date: string; exam_type: string; grade: string; section: string }

function StatCardSkeleton() {
  return (
    <div className="wl-stat" role="status" aria-busy="true" aria-label="Loading school summary">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-8 w-20" />
      <Skeleton className="mt-2 h-2.5 w-28" />
    </div>
  )
}

export default function Overview({ schoolId, onNavigate }: Props) {
  // Feature flags — only fetch/render what this plan allows
  const hasAttendance     = useFeature('attendance')
  const hasExams          = useFeature('exam-marks')
  const hasFeeManagement  = useFeature('fee-management')
  const hasStudents       = useFeature('students')
  const hasClasses        = useFeature('class-management')

  const [stats, setStats]                     = useState<Stats>({ teachers: 0, students: 0, classes: 0 })
  const [attendance, setAttendance]           = useState<AttendanceSummary[]>([])
  const [attHoliday, setAttHoliday]           = useState<{ kind: string; title: string } | null>(null)
  const [upcomingExams, setUpcomingExams]     = useState<ExamRow[]>([])
  const [feeOverdue, setFeeOverdue]           = useState(0)
  const [feeOutstanding, setFeeOutstanding]   = useState(0)
  const [loading, setLoading]                 = useState(true)
  const [currentYear, setCurrentYear]         = useState<string | null>(null)
  const [loadFailed, setLoadFailed]           = useState(false)

  const load = useCallback(async (year?: string) => {
    setLoading(true)
    // The school's date: the UTC date is yesterday's before 05:30 IST.
    const todayStr = todayIST()
    // With no year known, let the server work out the current one rather than
    // asking for a fixed old year's fees.
    const yearToUse = year ?? currentYear

    // Build features list for batched API — only request what's enabled
    const featuresList = [
      hasAttendance  && 'attendance',
      hasExams       && 'exams',
      hasFeeManagement && 'fees',
    ].filter(Boolean).join(',')

    try {
      const res = await fetch(
        `/api/admin/overview?school_id=${schoolId}&features=${featuresList}&date=${todayStr}${yearToUse ? `&year=${encodeURIComponent(yearToUse)}` : ''}`
      )
      if (!res.ok) throw new Error('overview fetch failed')
      const d = await res.json()
      setLoadFailed(false)

      // Core
      setStats({
        teachers:     d.core?.teachers     ?? 0,
        students:     d.core?.students     ?? 0,
        classes:      d.core?.classes      ?? 0,
      })

      // Feature-gated
      if (d.attendance !== null) setAttendance(Array.isArray(d.attendance) ? d.attendance : [])
      setAttHoliday(d.attendance_holiday ?? null)
      if (d.exams      !== null) setUpcomingExams(Array.isArray(d.exams) ? d.exams : [])
      if (d.fees       !== null) {
        setFeeOverdue(Number(d.fees?.overdue_count) || 0)
        setFeeOutstanding(Number(d.fees?.total_outstanding) || 0)
      }
    } catch {
      // Without this the zeros left in state read as "All clear today".
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [schoolId, hasAttendance, hasExams, hasFeeManagement])

  // Fetch current academic year once, then load overview with it
  useEffect(() => {
    fetch(`/api/academic-year/current?school_id=${schoolId}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        const label = d?.label ?? null
        setCurrentYear(label)
        load(label ?? undefined)
      })
      .catch(() => load())
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId])


  const todayLabel   = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })
  const attMarked    = attendance.filter(a => a.morning_marked).length
  const attTotal     = attendance.length
  const attPresent   = attendance.reduce((s, a) => s + (a.morning_present || 0), 0)
  const attStudents  = attendance.reduce((s, a) => s + (a.morning_total || 0), 0)
  const attPct       = attStudents > 0 ? Math.round((attPresent / attStudents) * 100) : null
  // On a holiday / weekly off nothing is expected, so nothing is "not marked".
  const attNotMarked = attHoliday ? 0 : attTotal - attMarked
  const alertCount = attNotMarked + (hasFeeManagement && feeOverdue > 0 ? 1 : 0)

  const attTone = attPct === null ? 'neutral' : attPct >= 80 ? 'success' : attPct >= 60 ? 'warning' : 'danger'
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
  const go = (key: string) => onNavigate?.(key)

  const quickActions = [
    { label: 'Mark Attendance', nav: 'attendance', icon: CalendarCheck, show: hasAttendance },
    { label: 'Collect Fees', nav: 'fee-management', icon: IndianRupee, show: hasFeeManagement },
    { label: 'Add a student', nav: 'students', icon: UserPlus, show: hasStudents },
    { label: 'Exam schedule', nav: 'exam-schedule', icon: GraduationCap, show: hasExams },
    { label: 'Manage classes', nav: 'class-management', icon: BookOpenCheck, show: hasClasses },
  ].filter(a => a.show)

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow={todayLabel}
        title="School overview"
        description={loading ? 'Checking today…' : loadFailed ? "Couldn't load today's numbers" : alertCount > 0 ? `${alertCount} item${alertCount > 1 ? 's need' : ' needs'} attention` : 'All clear today'}
        actions={(
          <button onClick={() => load()} aria-label="Refresh school overview" className="wl-topchip !min-h-10 !px-4">
            <RefreshCw size={15} aria-hidden="true" className={loading ? 'animate-spin' : ''} /><span className="hidden sm:inline">Refresh</span>
          </button>
        )}
      />

      <div className="space-y-6">
        {/* ── First-login setup checklist (until done) ── */}
        <SetupChecklist onNavigate={onNavigate} />

        {!loading && hasAttendance && attHoliday && (
          <div data-testid="overview-holiday-banner" className="flex items-center gap-3 rounded-2xl bg-info-soft px-5 py-3.5 text-info">
            <CalendarDays size={18} className="shrink-0" aria-hidden="true" />
            <p className="text-sm font-medium">
              Today is {attHoliday.kind === 'holiday' ? `a holiday — ${attHoliday.title}` : 'a weekly off'}. Attendance is not taken.
            </p>
          </div>
        )}

        {/* ── What needs attention, most urgent first ── */}
        {!loading && ((hasAttendance && attNotMarked > 0) || (hasFeeManagement && feeOverdue > 0)) && (
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr))]">
            {hasFeeManagement && feeOverdue > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-destructive-soft px-5 py-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-red-900">{feeOverdue} overdue fee entr{feeOverdue > 1 ? 'ies' : 'y'}</p>
                  <p className="mt-0.5 text-[13px] text-red-800">{inr(feeOutstanding)} outstanding</p>
                </div>
                <button onClick={() => go('fee-management')} data-testid="overview-collect-fees"
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-800 hover:border-red-400">
                  Collect Fees <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            )}
            {hasAttendance && attNotMarked > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-warning-soft px-5 py-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber-900">{attNotMarked} class{attNotMarked > 1 ? 'es haven\'t' : ' hasn\'t'} marked attendance today</p>
                  <p className="mt-0.5 text-[13px] text-amber-800">{attMarked} of {attTotal} classes done</p>
                </div>
                <button onClick={() => go('attendance')} data-testid="overview-view-attendance"
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-amber-200 bg-white px-4 text-sm font-semibold text-amber-900 hover:border-amber-400">
                  View <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── The school at a glance ── */}
        <section aria-label="School summary" className="wl-stats">
          {loading ? Array.from({ length: 5 }).map((_, i) => <StatCardSkeleton key={i} />) : (
            <>
              {hasAttendance && (
                <StatTile icon={<CalendarCheck />} label="Today's Attendance" tone={attTone} meter={attPct}
                  value={attPct !== null ? `${attPct}%` : '—'} hint={loadFailed ? "Couldn't load" : attPct !== null ? `${attPresent} of ${attStudents} present` : attHoliday ? (attHoliday.kind === 'holiday' ? 'Holiday' : 'Weekly off') : 'Not yet marked'}
                  onClick={() => go('attendance')} testId="overview-stat-attendance" />
              )}
              {hasFeeManagement && (
                <StatTile icon={<IndianRupee />} label="Fee Outstanding" tone={feeOverdue > 0 ? 'danger' : 'neutral'}
                  value={loadFailed ? '—' : <CountUp value={feeOutstanding} format={inr} />} hint={loadFailed ? "Couldn't load" : feeOverdue > 0 ? `${feeOverdue} overdue entr${feeOverdue > 1 ? 'ies' : 'y'}` : 'Fee Management · nothing overdue'}
                  onClick={() => go('fee-management')} testId="overview-stat-fees" />
              )}
              <StatTile icon={<UsersRound />} tone="role" label="Students" value={<CountUp value={stats.students} />} hint="Enrolled" onClick={() => go('students')} testId="overview-stat-students" />
              <StatTile icon={<Users />} tone="role" label="Teachers" value={<CountUp value={stats.teachers} />} hint="Active staff" onClick={() => go('teachers')} testId="overview-stat-teachers" />
              <StatTile icon={<School />} tone="role" label="Classes" value={<CountUp value={stats.classes} />} hint="Configured" onClick={() => go('class-management')} testId="overview-stat-classes" />
            </>
          )}
        </section>

        <nav aria-label="Quick actions" className="wl-quick">
          {quickActions.map(({ label, nav, icon: Icon }) => (
            <button key={nav} type="button" onClick={() => go(nav)} data-testid={`overview-quick-${nav}`}>
              <span aria-hidden="true"><Icon size={18} /></span>{label}
            </button>
          ))}
        </nav>

        {/* ── Detail panels (only for enabled features) ── */}
        {!loading && (hasAttendance || hasExams) && (
          <div className={`grid items-start gap-5 ${hasAttendance && hasExams ? 'lg:grid-cols-2' : ''}`}>
            {hasAttendance && (
              <Panel id="overview-attendance" icon={<CalendarCheck />} title="Attendance today" description={attTotal > 0 ? `${attMarked}/${attTotal} classes marked` : undefined}
                action={<button onClick={() => go('attendance')} className="inline-flex min-h-10 items-center text-[13px] font-semibold text-primary hover:underline">View →</button>}>
                {attendance.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No attendance data yet</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-6">
                    <span className="text-role [--ring-color:var(--role)]"><RingGauge value={attPct} size={112} stroke={11} label="Present rate" /></span>
                    <dl className="grid min-w-52 flex-1 grid-cols-3 gap-3">
                      {[['Present', attPresent, 'bg-green-500'], ['Absent', attStudents - attPresent, 'bg-red-500'], ['Unmarked', attNotMarked, 'bg-gray-300']].map(([label, n, dot]) => (
                        <div key={label}>
                          <dt className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><i className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />{label}</dt>
                          <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{n}</dd>
                        </div>
                      ))}
                    </dl>
                    {/* One segment per class, so an unmarked class is visible at a glance */}
                    <ul className="flex w-full flex-wrap gap-1.5" aria-label="Classes today">
                      {attendance.map(a => {
                        const pct = a.morning_marked && a.morning_total > 0 ? Math.round((a.morning_present / a.morning_total) * 100) : null
                        return (
                          <li key={a.class_id} className={`rounded-lg px-2.5 py-1 text-[13px] font-medium ${pct === null ? 'bg-muted text-muted-foreground' : pct >= 80 ? 'bg-success-soft text-success' : pct >= 60 ? 'bg-warning-soft text-warning' : 'bg-destructive-soft text-destructive'}`}>
                            {a.grade}-{a.section} {pct === null ? '· –' : `· ${pct}%`}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
              </Panel>
            )}

            {hasExams && (
              <Panel id="overview-exams" icon={<GraduationCap />} title="Upcoming exams"
                action={<button onClick={() => go('exam-schedule')} className="inline-flex min-h-10 items-center text-[13px] font-semibold text-primary hover:underline">View all →</button>}>
                {upcomingExams.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No exams in next 7 days</p>
                ) : (
                  <div className="wl-rows">
                    {upcomingExams.map(e => {
                      const d = new Date(e.exam_date)
                      const isToday = e.exam_date.slice(0, 10) === todayIST()
                      return (
                        <div key={e.id} className="wl-row">
                          <span className={`grid w-12 shrink-0 place-items-center rounded-xl py-1.5 leading-none ${isToday ? 'bg-role text-white' : 'bg-role-soft text-role-deep'}`} aria-hidden="true">
                            <b className="font-display text-lg font-semibold">{d.getDate()}</b>
                            <span className="mt-0.5 text-xs">{d.toLocaleDateString('en-IN', { month: 'short' })}</span>
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-foreground">{e.exam_name}</p>
                            <p className="text-[13px] text-muted-foreground">Grade {e.grade} · {e.exam_type}</p>
                          </div>
                          {isToday && <span className="shrink-0 rounded-full bg-role-soft px-2.5 py-1 text-xs font-semibold text-role">Today</span>}
                        </div>
                      )
                    })}
                  </div>
                )}
              </Panel>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
