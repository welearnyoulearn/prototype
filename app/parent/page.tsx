'use client'

import { useState, useEffect, useCallback, useRef, Suspense } from 'react'
import NoticeCenter from '@/components/announcements/NoticeCenter'
import AnnouncementPopup from '@/components/announcements/AnnouncementPopup'
import { useUnreadAnnouncements } from '@/components/announcements/useUnreadAnnouncements'
import { useRouter } from 'next/navigation'
import { FullPageLoader } from '@/components/loaders'
import Link from 'next/link'
import { TRANSLATIONS, type Lang } from './translations'
import ParentSyllabus from './components/ParentSyllabus'
import RewardsShop from '@/app/components/rewards/RewardsShop'
import DigitalLibrary from '../components/library/DigitalLibrary'
import ParentProfile from './components/ParentProfile'
import { useUsageHeartbeat } from '@/lib/useUsageHeartbeat'
import { useFeatureTracking } from '@/lib/useFeatureTracking'
import { useSectionNav } from '@/lib/useSectionNav'
import { getUsageSessionId, clearUsageSessionId } from '@/lib/usageSession'
import { PORTAL_NAV_KEY_ALIASES } from '@/lib/features'
import NotificationBell from '../components/NotificationBell'
import { useNavNotifications, NavBadge } from '../components/navNotifications'
import TestCalendar from '../components/TestCalendar'
import AttendanceCalendar from '../components/AttendanceCalendar'
import SchoolCalendarView from '../components/SchoolCalendarView'
import PortalSidebar from '@/components/portal/PortalSidebar'
import FeatureLauncher, { type LauncherSection } from '@/components/portal/FeatureLauncher'
import FeatureLauncherButton from '@/components/portal/FeatureLauncherButton'
import { WlylMark, WlylTile } from '@/components/brand/WlylMark'
import { CountUp, RingGauge, StatTile } from '@/components/portal/StatTile'
import { Panel } from '@/components/portal/PageHeader'
import { CalendarDays, Home, GraduationCap, IndianRupee, Phone, School, UserRound } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { unregisterPushDevice } from '@/lib/pushClient'
import ParentDailyReport, { ParentDailyReportCard } from './components/ParentDailyReport'
import ParentWeeklyTest, { ParentWeeklyTestCard } from './components/ParentWeeklyTest'
import ParentSearch from './components/ParentSearch'
import ParentTodaySchedule from './components/ParentTodaySchedule'
import ParentScreenTime from './components/ParentScreenTime'
import ParentMood from './components/ParentMood'
import ParentCareers from './components/ParentCareers'
import { isCareerGrade } from '@/lib/careers/rules'
import ParentBus from './components/ParentBus'
import ParentAiAddon from './components/ParentAiAddon'
import ParentStress from './components/ParentStress'
import ParentExperts from './components/ParentExperts'
import ParentTuitions from './components/ParentTuitions'
import PortalHelp from '@/app/components/help/PortalHelp'
import TeacherChat from '@/components/teacherChat/TeacherChat'
import { Glyph } from '@/components/ui/glyph'
import { Loading } from '@/components/ui/loading'
import { readJson } from '@/lib/network/readJson'
import { toast } from 'sonner'
import ErrorScreen from '@/components/ErrorScreen'
import { saveFailed } from '@/lib/network/saveFailed'

// Used by printParentReceipt below — fee category names (admin-set),
// transaction references (parent-typed, directly attacker-controlled) and
// payment modes are stored text going into a raw HTML document via
// document.write, not React JSX (which escapes automatically). Unescaped,
// stored HTML/script metacharacters there could alter the printed receipt's
// contents or, depending on the browser, execute.
function escHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

// tel: only wants digits (and a leading +) — the stored number may have spaces/dashes for
// readability, so strip everything else before building the link.
function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

// ── Types ─────────────────────────────────────────────────────────────────────
type Child = { id: number; name: string; grade: string; section: string; roll_number: string; school_id: number }
type Student = {
  id: number; name: string; grade: string; section: string
  roll_number: string; school_id: number; class_id: number
  parent_name: string | null; parent_phone: string | null
}
type ParentInfo = { id: number; name: string; email: string; school_id: number; school_name: string; children: Child[]; date_of_birth?: string | null }

type SubjectMark = {
  subject_name: string; max_marks: number; marks_obtained: number | null
  is_absent: boolean; percentage: number | null; pass: boolean | null
}

type Summary = {
  upcoming_exams: Array<{
    id: number; exam_name: string; exam_type: string; exam_date: string
    subjects: string[]; total_subjects: number
  }>
  released_results: Array<{
    id: number; exam_name: string; exam_type: string; exam_date: string
    passing_pct: number; total_obtained: number | null; total_max: number | null
    parent_acknowledged: boolean
  }>
  unacknowledged_count: number
  attendance_pct: number | null
}



type FeeLedger = {
  id: number; category_name: string; period_label: string; frequency: string
  amount_due: number; amount_paid: number; balance: number
  due_date: string; status: string; source_academic_year?: string | null
}
type FeePayment = {
  id: number; receipt_number: string; amount: number; payment_mode: string
  payment_status: string; paid_date: string; category_name: string; period_label: string
  transaction_ref: string | null; rejection_reason: string | null; verified_at: string | null
  notes: string | null
}
type FeeWaiver = {
  id: number; waiver_type: string; waiver_amount: number; reason: string
  granted_by_name: string | null; created_at: string
  category_name: string; period_label: string; amount_due: number
}
type FeeSummary = { total_due: number; total_paid: number; total_outstanding: number; carried_outstanding?: number; total_waived: number; overdue_count: number }
type PriorDues = { total: number; items: Array<{ id: number; academic_year: string; category_name: string; period_label: string; due_date: string; balance: number }> }

type Activity = {
  id: number; action_type: string; action_detail: string | null; created_at: string
}
type ActivitySummary = { totalSessions: number; totalMinutes: number; lastSeen: string | null; actionTypeCounts: Record<string, number> }

// ── Constants ─────────────────────────────────────────────────────────────────
const EXAM_TYPE_LABELS: Record<string, string> = {
  unit_test: 'Unit Test', mid_term: 'Mid Term', final_exam: 'Final', practical: 'Practical'
}

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  page_view:    { label: 'Visited page',       color: 'bg-gray-100 text-gray-600' },
  task_view:    { label: 'Viewed task',         color: 'bg-blue-100 text-blue-700' },
  task_submit:  { label: 'Submitted task',      color: 'bg-green-100 text-green-700' },
  test_start:   { label: 'Started test',        color: 'bg-yellow-100 text-yellow-700' },
  test_submit:  { label: 'Submitted test',      color: 'bg-green-100 text-green-700' },
  doubt_ask:    { label: 'Asked doubt',         color: 'bg-purple-100 text-purple-700' },
  marks_view:   { label: 'Viewed marks',        color: 'bg-indigo-100 text-indigo-700' },
  fee_view:     { label: 'Checked fees',        color: 'bg-amber-100 text-amber-700' },
  login:        { label: 'Logged in',           color: 'bg-green-100 text-green-700' },
}

const STATUS_COLOR: Record<string, string> = {
  paid: 'bg-green-100 text-green-700', partial: 'bg-yellow-100 text-yellow-700',
  pending: 'bg-gray-100 text-gray-600', overdue: 'bg-red-100 text-red-700',
  waived: 'bg-purple-100 text-purple-700', pending_verification: 'bg-blue-100 text-blue-700',
}

const NAV = [
  { key: 'announcements', label: 'Announcements', icon: 'M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z' },
  { key: 'overview',   label: 'Overview',          icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
  { key: 'daily-quiz', label: 'Daily Report',         icon: 'M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z' },
  { key: 'weekly-test', label: 'Weekly Test',      icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' },
  { key: 'teacher-chat', label: 'Teacher Chats',     icon: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.9 9.9 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z' },
  { key: 'attendance', label: 'Attendance',         icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' },
  { key: 'today',      label: "Today's Schedule",  icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' },
  { key: 'calendar',   label: 'School Calendar',    icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
  { key: 'fees',       label: 'Fees',               icon: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z' },
  { key: 'exams',      label: 'Exam Calendar',      icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
  { key: 'results',    label: 'Results',            icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' },
  { key: 'syllabus',   label: 'Syllabus',           icon: 'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253' },
  { key: 'library',    label: 'Digital Library',    icon: 'M12 6.253C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253m0-13v13' },
  { key: 'search',     label: 'Search',             icon: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z' },
  { key: 'screen-time', label: 'Screen Time',       icon: 'M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z' },
  { key: 'wellbeing',  label: 'Wellbeing',           icon: 'M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z' },
  { key: 'careers',    label: 'Careers',            icon: 'M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.42a12.08 12.08 0 01.84 4.42c0 .7-.06 1.39-.17 2.06A11.95 11.95 0 0012 20.06a11.95 11.95 0 00-6.83-3.04A12.08 12.08 0 015 14.99c0-1.53.29-3 .84-4.42L12 14z' },
  { key: 'bus',         label: 'Bus',               icon: 'M8 7h8M6 17h12M6 5a2 2 0 012-2h8a2 2 0 012 2v12a2 2 0 01-2 2H8a2 2 0 01-2-2V5zM6 11h12M8 19v2M16 19v2' },
  { key: 'tuitions',   label: 'Tuitions',           icon: 'M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z' },
  { key: 'ai-tutor',   label: 'AI Tutor',           icon: 'M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z' },
  { key: 'rewards',    label: 'Rewards',            icon: 'M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7' },
  { key: 'profile',    label: 'Profile',            icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z' },
  { key: 'help',       label: 'WLYL Help',          icon: 'M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z' },
]

// Only nav keys that map to a plan-gated ALL_FEATURES entry get checked
// against enabledFeatures — everything else (overview, profile) has always
// been unconditionally available and stays that way. 'syllabus' resolves through PORTAL_NAV_KEY_ALIASES to 'curriculum'.
const RESTRICTABLE_NAV_KEYS = new Set(['syllabus', 'library', 'attendance', 'fees', 'exams', 'results', 'calendar', 'today', 'announcements', 'rewards'])

function fmt(n: number | string) { return `₹${Number(n).toLocaleString('en-IN')}` }
function timeStr(t: string) { return t ? t.slice(0, 5) : '' }
function relTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

// ── Main Component ─────────────────────────────────────────────────────────────
function ParentDashboard() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  // The account could not be loaded. Not the same as signed out (401) or a removed account (404), which go to the sign-in page.
  const [startError, setStartError] = useState<unknown>(null)
  const [parentInfo, setParentInfo] = useState<ParentInfo | null>(null)
  const [showChildPicker, setShowChildPicker] = useState(false)
  const [student, setStudent] = useState<Student | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  // Who to call: the class teacher and the school's own administration line/address —
  // shown on Overview so a parent doesn't need to hunt for a separate screen.
  const [contact, setContact] = useState<{
    class_teacher: { name: string; phone: string | null } | null
    school: { name: string; phone: string | null; email: string | null; address: string | null } | null
  } | null>(null)
  // Sidebar section nav lives in the URL's `tab` param — real navigation, so
  // the browser/phone Back button moves through the portal's own screens.
  // resetNav replaces instead of pushing, used when switching between
  // children (the previous history's "back" targets belonged to the
  // previous child's data).
  const { current: activeNav, navigate: navigateSection, reset: resetNav } = useSectionNav<string>('overview')
  const [visited, setVisited] = useState<Set<string>>(new Set([activeNav]))
  // #671: the psychologist booking moved into Wellbeing; old links and payment returns to ?tab=expert-sessions still land there.
  useEffect(() => { if (activeNav === 'expert-sessions') resetNav('wellbeing') }, [activeNav]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setVisited(prev => (prev.has(activeNav) ? prev : new Set([...prev, activeNav])))
  }, [activeNav])
  const [enabledFeatures, setEnabledFeatures] = useState<Set<string> | null>(null)
  const [aiTutorOffered, setAiTutorOffered] = useState(false)

  // Filters out nav items gated by a plan feature the school doesn't have
  // enabled for this portal — null (still loading) means "show everything"
  // so the sidebar doesn't flash empty before the fetch resolves.
  function isNavItemVisible(key: string) {
    // Off by default for every plan, so it stays hidden until the school is confirmed to have it.
    if (key === 'daily-quiz') return enabledFeatures?.has('daily-quiz') ?? false
    if (key === 'weekly-test') return enabledFeatures?.has('weekly-test') ?? false
    if (key === 'search') return enabledFeatures?.has('student-search') ?? false
    if (key === 'screen-time') return enabledFeatures?.has('screen-time') ?? false
    // Wellbeing (#671) holds the daily check-in and the stress helper: shown when the school has either one.
    // Wellbeing (#671): the check-in, the stress helper and booking a psychologist, in one place.
    if (key === 'wellbeing') return (enabledFeatures?.has('mood-checkin') || enabledFeatures?.has('stress-helper') || enabledFeatures?.has('expert-sessions')) ?? false
    // Class 8 to 10 only, for the child being looked at; the API checks the same.
    if (key === 'careers') return (enabledFeatures?.has('careers') ?? false) && isCareerGrade(student?.grade)
    if (key === 'bus') return enabledFeatures?.has('bus-tracking') ?? false
    if (key === 'tuitions') return enabledFeatures?.has('tuitions') ?? false
    // AI tutor add-on (#697): not a school plan feature; shown while this child has it or the parent can buy it.
    if (key === 'ai-tutor') return aiTutorOffered
    if (key === 'teacher-chat') return enabledFeatures?.has('teacher-chat') ?? false
    if (!RESTRICTABLE_NAV_KEYS.has(key)) return true
    // Fail closed: hidden until the school's plan confirms it, so a feature the plan leaves out never flashes.
    return enabledFeatures?.has(PORTAL_NAV_KEY_ALIASES[key] ?? key) ?? false
  }

  // Gates the whole "Pay online via UPI" sub-flow inside the Fees tab —
  // separate from isNavItemVisible('fees')/'fee-management', which only
  // controls whether the Fees tab itself is reachable. A school can have
  // Fee Management on (so the tab, ledger, and history all show) without
  // Online Payments on — in that case the tab still shows everything except
  // the Pay button/QR/transaction-ID flow.
  const hasOnlinePayments = enabledFeatures?.has('online-payments') ?? false

  // Per-section data


  const [feeLedger, setFeeLedger] = useState<FeeLedger[]>([])
  const [feePayments, setFeePayments] = useState<FeePayment[]>([])
  const [feeWaivers, setFeeWaivers] = useState<FeeWaiver[]>([])
  const [feeSummary, setFeeSummary] = useState<FeeSummary | null>(null)
  const [feeFailed, setFeeFailed] = useState(false)
  const [priorDues, setPriorDues] = useState<PriorDues | null>(null)
  const [feeLoading, setFeeLoading] = useState(false)
  const [feeAcYear, setFeeAcYear] = useState('')
  const [feeAcYears, setFeeAcYears] = useState<string[]>([])
  const [payingLedger, setPayingLedger] = useState<FeeLedger | null>(null)
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<Set<number>>(new Set())
  const [payAmount, setPayAmount] = useState('')
  const [payUPI, setPayUPI] = useState('')
  const [payLoading, setPayLoading] = useState(false)
  // The school takes fees through its own Cashfree account (#652): pay on Cashfree's page, recorded by itself.
  const [payOnline, setPayOnline] = useState(false)
  const [cashfreeStarting, setCashfreeStarting] = useState(false)
  const [paySuccess, setPaySuccess] = useState<{ receipt_number: string; total_amount: number; entries_count: number } | null>(null)
  const [payStep, setPayStep] = useState<'form' | 'method' | 'upi-id' | 'qr' | 'txn'>('form')
  const [upiParentId, setUpiParentId] = useState('')
  const [qrRevealed, setQrRevealed] = useState(false)
  const [upiInfo, setUpiInfo] = useState<{ upi_id: string; school_name: string } | null>(null)
  const [upiCopied, setUpiCopied] = useState(false)
  const [payTimerSecs, setPayTimerSecs] = useState(0)
  const payTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // Stable per-attempt key so a flaky connection's retry reuses the same key
  // instead of the server treating it as a second payment — see
  // lib/idempotency.ts. Cleared on success/cancel so the next payment gets a
  // fresh one.
  const payIdemKeyRef = useRef<string | null>(null)


  const [ackingId, setAckingId] = useState<number | null>(null)
  const [ackSaving, setAckSaving] = useState(false)
  const [ackError, setAckError]   = useState('')

  // Per-subject breakdown for a result card, loaded on demand when the
  // parent expands it — the summary list only ever carried the overall
  // total, never a subject-by-subject view.
  const [expandedResultId, setExpandedResultId] = useState<number | null>(null)
  const [resultSubjects, setResultSubjects] = useState<Record<number, SubjectMark[] | 'loading' | 'error'>>({})

  async function toggleResultDetail(examId: number) {
    if (expandedResultId === examId) { setExpandedResultId(null); return }
    setExpandedResultId(examId)
    if (resultSubjects[examId] || !student) return
    setResultSubjects(prev => ({ ...prev, [examId]: 'loading' }))
    try {
      const data = await fetch(`/api/students/${student.id}/exams?school_id=${student.school_id}&class_id=${student.class_id}`).then(readJson)
      const exam = Array.isArray(data) ? data.find((e: { exam_id: number }) => e.exam_id === examId) : null
      setResultSubjects(prev => ({ ...prev, [examId]: exam?.subjects ?? 'error' }))
    } catch {
      setResultSubjects(prev => ({ ...prev, [examId]: 'error' }))
    }
  }

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { counts: baseNavCounts, latest: navLatest } = useNavNotifications('parent')
  const unreadAnnouncements = useUnreadAnnouncements(student?.school_id)
  const navCounts: Record<string, number> = { ...baseNavCounts, announcements: unreadAnnouncements }
  const [launcherOpen, setLauncherOpen] = useState(false)

  const [lang, setLang] = useState<Lang>('en')
  useEffect(() => {
    const saved = localStorage.getItem('parent_lang') as Lang | null
    if (saved === 'en' || saved === 'te') setLang(saved)
  }, [])
  function changeLang(l: Lang) { setLang(l); localStorage.setItem('parent_lang', l) }
  const T = TRANSLATIONS[lang]

  const trackOpen = useFeatureTracking('parent')

  function navigateTo(key: string) {
    setSidebarOpen(false)
    navigateSection(key)
    trackOpen(key)
  }

  // ── Data loaders ─────────────────────────────────────────────────────────────
  async function loadSummary(s: Student) {
    try {
      const summaryRes = await fetch(`/api/parent/child-summary?school_id=${s.school_id}&student_id=${s.id}&class_id=${s.class_id}`)
      if (summaryRes.ok) setSummary(await summaryRes.json())
    } catch { /* non-critical */ }
  }

  const loadFees = useCallback(async (s: Student, year: string) => {
    setFeeLoading(true); setFeeFailed(false)
    try {
      const r = await fetch(`/api/parent/fees?school_id=${s.school_id}&student_id=${s.id}&academic_year=${year}`)
      const d = await readJson(r)
      setFeeLedger(d.ledger || [])
      setFeePayments(d.payments || [])
      setFeeWaivers(d.waivers || [])
      setFeeSummary(d.summary || null)
      setPriorDues(d.prior_dues && d.prior_dues.total > 0 ? d.prior_dues : null)
      setPayOnline(d.pay_online === true)
    } catch { setPayOnline(false); setFeeLedger([]); setFeePayments([]); setFeeWaivers([]); setFeeSummary(null); setFeeFailed(true) }
    setFeeLoading(false)
  }, [])


  // Load section data on first visit
  useEffect(() => {
    if (!student) return
    if (activeNav === 'fees' && !feeLedger.length && !feeLoading) loadFees(student, feeAcYear)
  }, [activeNav, student]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auth ──────────────────────────────────────────────────────────────────────
  // keepTab: the automatic pick on page load (only one child) keeps the section in the URL, so a link
  // like /parent?tab=announcements opens that section. Switching children goes back to Overview.
  async function selectChild(child: Child, opts: { keepTab?: boolean } = {}) {
    // Resolve class_id from grade + section
    let cid = 0
    try {
      const classRes = await fetch(`/api/classes?school_id=${child.school_id}`)
      if (classRes.ok) {
        const classes = await classRes.json()
        const cls = (classes as { id: number; grade: string; section: string }[])
          .find(c => c.grade === child.grade && c.section === child.section)
        if (cls) cid = cls.id
      }
    } catch { /* non-critical */ }

    const s: Student = { ...child, class_id: cid, parent_name: null, parent_phone: null }
    setStudent(s)
    setShowChildPicker(false)
    setSummary(null); setFeeLedger([]); setFeePayments([]); setFeeWaivers([]); setFeeSummary(null); setPriorDues(null)
    setContact(null)
    if (!opts.keepTab) { resetNav('overview'); setVisited(new Set(['overview'])) }

    setAiTutorOffered(false)
    fetch(`/api/parent/ai-addon?student_id=${child.id}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() as Promise<{ offered?: boolean }> : null)
      .then(d => setAiTutorOffered(!!d?.offered))
      .catch(() => { /* the section stays hidden */ })
    fetch(`/api/parent/subjects?student_id=${child.id}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => setContact(d ? { class_teacher: d.class_teacher ?? null, school: d.school ?? null } : null))
      .catch(() => setContact(null))

    await loadSummary(s)
    Promise.all([
      fetch(`/api/academic-year/current?school_id=${child.school_id}`).then(r => r.ok ? r.json() : null),
      fetch(`/api/academic-years?school_id=${child.school_id}`).then(r => r.ok ? r.json() : []),
    ]).then(([current, all]) => {
      const allLabels: string[] = Array.isArray(all) ? all.map((y: { label: string }) => y.label) : []
      const currentLabel: string = current?.label ?? allLabels[0] ?? '2025-26'
      if (!allLabels.length) allLabels.push(currentLabel)
      setFeeAcYears(allLabels)
      setFeeAcYear(currentLabel)
      // Overview's "Outstanding Fees" tile reads feeSummary immediately, but
      // fee data was previously only ever fetched lazily on first visit to
      // the Fees tab — so a parent landing on Overview (the default screen)
      // always saw a bare "—" regardless of real outstanding dues, even
      // though the same student's ledger correctly showed a balance
      // everywhere else (e.g. school-admin's Fee Collection view). Load it
      // here too, as soon as the real current year resolves, so the tile is
      // accurate on first paint.
      loadFees(s, currentLabel)
    }).catch(() => { setFeeAcYears(['2025-26']); setFeeAcYear('2025-26') })
  }

  // Shared by the initial load and by the periodic revocation poll below —
  // both need identical "kicked out" behavior when the session is no longer
  // valid (either never was, or the school just disabled portal access).
  async function redirectToLogin(r: Response) {
    const data = await r.json().catch(() => null)
    const notice = data?.error === 'access_revoked' ? data.message : null
    router.replace(notice ? `/parent/login?notice=${encodeURIComponent(notice)}` : '/parent/login')
  }

  useEffect(() => {
    fetch('/api/parent/auth/me')
      .then(async r => {
        if (r.status === 401 || r.status === 404) { await redirectToLogin(r); return }
        const data = await readJson(r)
        setParentInfo(data)
        fetch(`/api/school/enabled-features?school_id=${data.school_id}&portal=parent`)
          .then(r => r.ok ? r.json() : null)
          .then(d => { if (d?.enabled) setEnabledFeatures(new Set<string>(d.enabled)) })
          .catch(() => {})
        if (data.children.length === 1) {
          await selectChild(data.children[0], { keepTab: true })
        } else if (data.children.length > 1) {
          setShowChildPicker(true)
        }
      })
      .catch(setStartError)
      .finally(() => setLoading(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Catches a Parent Portal Access toggle flipped off by the school while
  // this tab is already open and idle — otherwise the parent wouldn't be
  // signed out until their next full page load. 60s matches the existing
  // usage heartbeat cadence; only runs once we actually have parentInfo.
  useEffect(() => {
    if (!parentInfo) return
    const interval = setInterval(() => {
      fetch('/api/parent/auth/me').then(r => { if (r.status === 401) redirectToLogin(r) }).catch(() => {})
    }, 60_000)
    return () => clearInterval(interval)
  }, [parentInfo]) // eslint-disable-line react-hooks/exhaustive-deps

  useUsageHeartbeat()

  async function handleLogout() {
    const usageSessionId = getUsageSessionId()
    await unregisterPushDevice()
    const res = await fetch('/api/parent/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usageSessionId }),
    })
    if (!res.ok) { toast.error('You are still signed in. Please check your internet and sign out again.'); return }
    clearUsageSessionId()
    router.replace('/parent/login')
  }

  // Acknowledgement is now identity-verified server-side against the
  // logged-in parent's own account (student_parents) — no name is typed
  // here anymore. This closed a real gap where a student could sign on a
  // parent's behalf just by knowing their name.
  async function acknowledgeMarks(examId: number) {
    if (!student) return
    setAckSaving(true); setAckError('')
    try {
      const res = await fetch(`/api/exams/${examId}/acknowledge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_id: student.id, school_id: student.school_id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to save')
      if (student) loadSummary(student)
    } catch (e: unknown) {
      setAckError(e instanceof Error ? e.message : 'Failed to save')
    }
    setAckSaving(false)
  }

  async function submitPayment(upiRef?: string) {
    if (!student) return
    setPayLoading(true)
    try {
      const isMulti = selectedLedgerIds.size > 0
      const ref = upiRef !== undefined ? upiRef : payUPI
      if (!payIdemKeyRef.current) payIdemKeyRef.current = crypto.randomUUID()
      // Single-entry mode was missing `transaction_ref` — only multi sent it,
      // so a single-bill submission left the backend's structured reference
      // column null (the text survives in `notes` via upi_id, but reference
      // lookup, exports and the printed receipt's "Transaction Ref" field all
      // read transaction_ref specifically, not notes).
      const body = isMulti
        ? { school_id: student.school_id, student_id: student.id, ledger_ids: Array.from(selectedLedgerIds), total_amount: parseFloat(payAmount), transaction_ref: ref || null, upi_id: ref || null, idempotency_key: payIdemKeyRef.current }
        : { school_id: student.school_id, student_id: student.id, ledger_id: payingLedger?.id, amount: parseFloat(payAmount), transaction_ref: ref || null, upi_id: ref || null, idempotency_key: payIdemKeyRef.current }
      const r = await fetch('/api/parent/fees', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      // The key is kept on a failure, so trying again can never record the payment twice.
      if (!r.ok) await saveFailed(r, 'Your payment was not recorded. Please try again.')
      else {
        const d = await r.json()
        payIdemKeyRef.current = null
        setPaySuccess({ receipt_number: d.receipt_number, total_amount: d.total_amount || parseFloat(payAmount), entries_count: d.entries_count || 1 })
        setPayingLedger(null); setSelectedLedgerIds(new Set()); setPayAmount(''); setPayUPI('')
        setPayStep('form'); setUpiParentId(''); setQrRevealed(false); stopPayTimer()
        loadFees(student, feeAcYear)
      }
    } catch { toast.error('We could not confirm your payment. Please try again; it will not be counted twice.') }
    setPayLoading(false)
  }

  // Opens Cashfree's payment page for the chosen fees. The payment is recorded only when Cashfree confirms it,
  // and Cashfree brings the parent back to /pay/done, which says whether it went through.
  async function payWithCashfree() {
    if (!student || cashfreeStarting) return
    const ledgerIds = selectedLedgerIds.size > 0 ? Array.from(selectedLedgerIds) : payingLedger && payingLedger.id > 0 ? [payingLedger.id] : []
    if (!ledgerIds.length) return
    setCashfreeStarting(true)
    try {
      const r = await fetch('/api/parent/fees/pay-online', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: student.school_id, student_id: student.id, ledger_ids: ledgerIds, amount: parseFloat(payAmount) }),
      })
      if (!r.ok) { await saveFailed(r, 'Online payment could not start. Please try again.'); setCashfreeStarting(false); return }
      const d = await r.json() as { url?: string }
      if (d.url && /^https:\/\//.test(d.url)) { window.location.href = d.url; return }
      toast.error('Online payment could not start. Please try again.')
    } catch { toast.error('Online payment could not start. Please try again.') }
    setCashfreeStarting(false)
  }

  function startPayTimer() {
    if (payTimerRef.current) clearInterval(payTimerRef.current)
    setPayTimerSecs(300)
    payTimerRef.current = setInterval(() => {
      setPayTimerSecs(s => {
        if (s <= 1) { clearInterval(payTimerRef.current!); payTimerRef.current = null; return 0 }
        return s - 1
      })
    }, 1000)
  }

  function stopPayTimer() {
    if (payTimerRef.current) { clearInterval(payTimerRef.current); payTimerRef.current = null }
    setPayTimerSecs(0)
  }

  function fmtTimer(secs: number) {
    const m = Math.floor(secs / 60).toString().padStart(2, '0')
    const s = (secs % 60).toString().padStart(2, '0')
    return `${m}:${s}`
  }

  function cancelPayment() {
    payIdemKeyRef.current = null
    setPayingLedger(null); setSelectedLedgerIds(new Set())
    setPayAmount(''); setPayUPI('')
    setPayStep('form'); setUpiParentId(''); setQrRevealed(false); stopPayTimer()
  }

  async function handleIvePaid() {
    stopPayTimer()
    await submitPayment(upiParentId || undefined)
  }

  function printParentReceipt(pmt: FeePayment) {
    const modeLabel: Record<string, string> = { cash: 'Cash', cheque: 'Cheque', dd: 'Demand Draft', upi: 'UPI', online: 'Online Transfer' }
    // A multi-bill payment allocates across several bills but shares ONE
    // receipt_number across all of them (see POST /api/parent/fees) — printing
    // just the clicked row's own amount as "Total Paid" produced two different
    // printouts for the SAME receipt number with two different totals (e.g. a
    // ₹1,000 payment split ₹600/₹400 across two bills). Group every completed
    // allocation sharing this receipt number and print them as line items with
    // one combined total, so what's on paper actually matches the receipt number on it.
    const allocations = feePayments.filter(p => p.receipt_number === pmt.receipt_number && p.payment_status === 'completed')
    const rows = allocations.length > 0 ? allocations : [pmt]
    const combinedTotal = rows.reduce((sum, p) => sum + Number(p.amount), 0)
    const isPartial = rows.length > 1
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Receipt ${pmt.receipt_number}</title>
<style>
  body{font-family:Arial,sans-serif;padding:32px;color:#222;max-width:680px;margin:0 auto}
  .hdr{text-align:center;border-bottom:2px solid #333;padding-bottom:14px;margin-bottom:20px}
  .school{font-size:20px;font-weight:bold}
  .rtitle{font-size:14px;font-weight:bold;margin-top:6px;letter-spacing:1px}
  .rno{font-size:12px;color:#555;margin-top:4px}
  .note{font-size:11px;color:#888;margin-top:2px}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}
  .lbl{font-size:11px;color:#888;margin-bottom:2px}
  .val{font-size:13px;font-weight:500}
  table{width:100%;border-collapse:collapse;margin:12px 0}
  th{background:#f3f4f6;padding:8px 10px;text-align:left;font-size:12px;border:1px solid #ddd}
  td{padding:8px 10px;font-size:13px;border:1px solid #ddd}
  .tot td{font-weight:bold;background:#f9fafb}
  .ftr{margin-top:24px;text-align:center;font-size:11px;color:#aaa;border-top:1px solid #eee;padding-top:10px}
  @media print{body{padding:0}}
</style></head><body>
<div class="hdr">
  <div class="school">Fee Receipt</div>
  <div class="rtitle">PAYMENT CONFIRMATION</div>
  <div class="rno">Receipt No: <strong>${escHtml(pmt.receipt_number)}</strong></div>
  ${isPartial ? `<div class="note">Covers ${rows.length} bills paid together under this one receipt</div>` : ''}
</div>
<table>
  <thead><tr><th>Fee Category</th><th>Period</th><th>Amount Paid</th></tr></thead>
  <tbody>
    ${rows.map(r => `<tr><td>${escHtml(r.category_name)}</td><td>${escHtml(r.period_label)}</td><td>₹${Number(r.amount).toLocaleString('en-IN')}</td></tr>`).join('')}
  </tbody>
  <tfoot><tr class="tot"><td colspan="2" style="text-align:right">Total Paid:</td><td>₹${combinedTotal.toLocaleString('en-IN')}</td></tr></tfoot>
</table>
<div class="grid2">
  <div><div class="lbl">Payment Mode</div><div class="val">${escHtml(modeLabel[pmt.payment_mode] || pmt.payment_mode)}</div></div>
  <div><div class="lbl">Payment Date</div><div class="val">${escHtml(pmt.paid_date)}</div></div>
  ${pmt.transaction_ref ? `<div><div class="lbl">Transaction Ref</div><div class="val">${escHtml(pmt.transaction_ref)}</div></div>` : ''}
</div>
<div class="ftr">Generated on ${new Date().toLocaleString('en-IN')} · Computer-generated receipt · No signature required.</div>
</body></html>`
    const win = window.open('', '_blank', 'width=720,height=580')
    if (win) { win.document.write(html); win.document.close(); win.print() }
  }

  // ── Loading / child picker screens ───────────────────────────────────────────
  if (loading) return <FullPageLoader portal="parent" message="Loading parent dashboard" sub="Fetching your child's progress…" />
  if (startError) return <ErrorScreen error={startError} onRetry={() => window.location.reload()} />

  if (showChildPicker && parentInfo) return (
    <div data-portal="parent" className="portal-loader items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <WlylTile className="mx-auto mb-4 !h-12 !w-12" />
          <h2 className="font-display text-2xl font-semibold tracking-tight text-gray-900">Select a Child</h2>
          <p className="mt-1 text-sm text-muted-foreground">Welcome back, {parentInfo.name}</p>
        </div>
        <div className="divide-y divide-gray-100 overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-md">
          {parentInfo.children.map(child => (
            <button key={child.id} onClick={() => selectChild(child)}
              className="w-full flex items-center gap-4 px-5 py-4 hover:bg-accent transition-colors text-left">
              <div className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-full bg-role-soft">
                <span className="text-sm font-semibold text-role">{child.name.charAt(0)}</span>
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-gray-900 text-sm">{child.name}</p>
                <p className="text-xs text-muted-foreground">Grade {child.grade}-{child.section} · Roll {child.roll_number}</p>
              </div>
              <svg className="w-4 h-4 text-gray-300 ml-auto flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          ))}
        </div>
        <button onClick={handleLogout}
          className="w-full mt-4 text-sm text-muted-foreground hover:text-red-500 py-2 transition-colors">
          Sign out
        </button>
      </div>
    </div>
  )

  // The child left the school, or was never linked: without this the parent saw an empty white page.
  if (!student && parentInfo) return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6 text-center" data-testid="parent-no-children">
      <h1 className="text-xl font-bold text-gray-900">{lang === 'te' ? 'మీ ఖాతాకు పిల్లలు ఎవరూ జోడించబడలేదు' : 'No child is linked to your account'}</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-600">{lang === 'te' ? 'దయచేసి పాఠశాల కార్యాలయాన్ని సంప్రదించండి.' : `Please ask the office at ${parentInfo.school_name || 'your school'} to link your child, then open this page again.`}</p>
      <button type="button" onClick={handleLogout} data-testid="parent-no-children-logout" className="mt-6 min-h-11 rounded-lg border border-gray-300 bg-white px-5 text-sm font-semibold text-gray-800">{lang === 'te' ? 'సైన్ అవుట్' : 'Sign out'}</button>
    </div>
  )
  if (!student) return null

  // ── Portal ────────────────────────────────────────────────────────────────────
  const latestResult = summary?.released_results[0]
  const latestPct = latestResult?.total_obtained !== null && latestResult?.total_max
    ? Math.round((latestResult.total_obtained! / latestResult.total_max!) * 100) : null

  // "All features" window: the same visible items as the sidebar, grouped by purpose. Fees and Results
  // carry the same overdue / to-sign counts the sidebar badges show (not the raw notification counts).
  const visibleNav = NAV.filter(item => isNavItemVisible(item.key))
  const launcherItem = (key: string) => {
    const item = visibleNav.find(i => i.key === key)
    return item ? [{
      key,
      label: T.nav[key as keyof typeof T.nav],
      icon: <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={item.icon} /></svg>,
    }] : []
  }
  const launcherSections: LauncherSection[] = ([
    { id: 'home', label: T.navGroups.home, icon: <Home className="w-3.5 h-3.5" aria-hidden="true" />, keys: ['overview'] },
    { id: 'learning', label: T.navGroups.learning, icon: <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />, keys: ['weekly-test', 'attendance', 'results', 'exams', 'syllabus', 'library', 'search', 'screen-time', 'wellbeing', 'careers', 'tuitions', 'ai-tutor', 'rewards'] },
    { id: 'school', label: T.navGroups.school, icon: <School className="w-3.5 h-3.5" aria-hidden="true" />, keys: ['today', 'calendar', 'bus', 'fees'] },
    { id: 'account', label: T.navGroups.account, icon: <UserRound className="w-3.5 h-3.5" aria-hidden="true" />, keys: ['profile', 'help'] },
  ] as const)
    .map(section => ({ id: section.id, label: section.label, icon: section.icon, items: section.keys.flatMap(launcherItem) }))
    .filter(section => section.items.length > 0)
  const launcherCounts: Record<string, number> = {
    ...navCounts,
    fees: feeSummary?.overdue_count ?? 0,
    results: summary?.unacknowledged_count ?? 0,
  }
  const launcherHints: Record<string, string> = {
    ...((feeSummary?.overdue_count ?? 0) > 0 ? { fees: T.feeOverdue(feeSummary!.overdue_count) } : {}),
    ...((summary?.unacknowledged_count ?? 0) > 0 ? { results: T.resultsToSign(summary!.unacknowledged_count) } : {}),
  }
  const totalUnread = visibleNav.reduce((n, i) => n + (launcherCounts[i.key] ?? 0), 0)

  return (
    <div className="portal-root" data-portal="parent">
      <a href="#parent-content" className="portal-skip-link">Skip to content</a>
      {/* Header */}
      <header className="portal-topbar">
        <div className="flex min-w-0 max-sm:flex-1 items-center gap-2 sm:gap-3">
          <button onClick={() => setSidebarOpen(o => !o)} aria-label="Open navigation" aria-expanded={sidebarOpen} aria-controls="portal-navigation" data-testid="parent-menu-toggle" className="portal-icon-button lg:hidden">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <Link href="/" className="portal-icon-button hidden sm:inline-flex" aria-label={T.home.replace('← ', '')} title={T.home.replace('← ', '')}><Home className="h-[18px] w-[18px]" aria-hidden="true" /></Link>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-role-soft text-sm font-semibold text-role" aria-hidden="true">{student.name.charAt(0)}</span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900">{student.name}</p>
            <p className="text-xs text-muted-foreground truncate">{T.grade} {student.grade}-{student.section} · {parentInfo?.school_name}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {feeAcYear && (
            <span
              data-testid="academic-year-badge"
              title="Active academic year — all data on this screen is scoped to this year"
              className="wl-topchip max-lg:hidden"
            >
              <CalendarDays size={14} aria-hidden="true" /> {feeAcYear}
            </span>
          )}
          {isNavItemVisible('results') && summary?.unacknowledged_count ? (
            <button onClick={() => navigateTo('results')}
              className="inline-flex min-h-8 items-center rounded-full bg-destructive-soft px-3 text-xs font-semibold text-destructive hover:bg-red-100 max-md:hidden">
              {T.resultsToSign(summary.unacknowledged_count)}
            </button>
          ) : null}
          {isNavItemVisible('fees') && (feeSummary?.overdue_count ?? 0) > 0 && (
            <button onClick={() => navigateTo('fees')}
              className="inline-flex min-h-8 items-center rounded-full bg-warning-soft px-3 text-xs font-semibold text-warning hover:bg-amber-100 max-md:hidden">
              {T.feeOverdue(feeSummary!.overdue_count)}
            </button>
          )}
          {parentInfo?.id && <NotificationBell parentId={parentInfo.id} onNavigate={key => navigateTo(key)} />}
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-white/70 p-0.5">
            {(['en', 'te'] as Lang[]).map(l => (
              <button key={l} onClick={() => changeLang(l)} aria-pressed={lang === l} aria-label={l === 'en' ? 'English' : 'తెలుగు'}
                className={`min-h-9 min-w-9 rounded-[10px] px-2 text-xs font-semibold transition-colors ${lang === l ? 'bg-role text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                {l === 'en' ? 'EN' : 'తె'}
              </button>
            ))}
          </div>
          {(parentInfo?.children?.length ?? 0) > 1 && (
            <button onClick={() => setShowChildPicker(true)}
              className="wl-topchip !min-h-9 max-md:hidden">
              {T.switchChild}
            </button>
          )}
          <button onClick={handleLogout}
            className="min-h-10 rounded-[11px] px-3 text-sm font-medium text-gray-600 transition-colors hover:bg-destructive-soft hover:text-destructive">
            Logout
          </button>
        </div>
      </header>

      <div className="portal-body">
        {/* Sidebar */}
        <PortalSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} label={lang === 'te' ? 'నావిగేషన్' : 'Parent navigation'} portal="parent">
          <div className="portal-identity">
            <div className="flex items-center gap-3">
              <WlylTile />
              <div className="min-w-0">
                <p className="truncate font-display text-[15px] font-semibold tracking-tight">{parentInfo?.school_name}</p>
                <p className="text-xs text-muted-foreground">WeLearnYouLearn</p>
              </div>
            </div>
          </div>
          <nav className="flex-1 overflow-y-auto p-3" aria-label={lang === 'te' ? 'నావిగేషన్' : 'Parent workspace'}>
          {/* All-features window: every icon + name, grouped, one click to open */}
          <div className="pb-3">
            <FeatureLauncherButton label={T.allFeatures} unread={totalUnread} onClick={() => setLauncherOpen(true)} />
            <FeatureLauncher
              open={launcherOpen}
              onOpenChange={setLauncherOpen}
              sections={launcherSections}
              activeNav={activeNav}
              counts={launcherCounts}
              latest={navLatest}
              hints={launcherHints}
              text={{ title: T.allFeatures, findPlaceholder: T.findFeature, close: T.closeAllFeatures, whatsNew: T.whatsNew, unread: T.unreadCount, more: T.moreCount, noMatch: T.noFeatureMatch }}
              onSelect={navigateTo}
            />
          </div>
          {NAV.filter(item => isNavItemVisible(item.key)).map(item => (
            <button key={item.key} onClick={() => navigateTo(item.key)} aria-current={activeNav === item.key ? 'page' : undefined}
              className="portal-nav-item" data-testid={`parent-nav-${item.key}`}>
              <span className="flex w-5 shrink-0 items-center justify-center">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={item.icon} />
                </svg>
              </span>
              {T.nav[item.key as keyof typeof T.nav]}
              {item.key !== 'fees' && item.key !== 'results' && <NavBadge count={navCounts[item.key]} navKey={item.key} />}
              {item.key === 'fees' && (feeSummary?.overdue_count ?? 0) > 0 && (
                <span className="ml-auto bg-red-500 text-white text-xs font-bold w-4 h-4 rounded-full flex items-center justify-center">
                  {feeSummary!.overdue_count}
                </span>
              )}
              {item.key === 'results' && (summary?.unacknowledged_count ?? 0) > 0 && (
                <span className="ml-auto bg-amber-500 text-white text-xs font-bold w-4 h-4 rounded-full flex items-center justify-center">
                  {summary!.unacknowledged_count}
                </span>
              )}
            </button>
          ))}
          </nav>
          <div className="portal-account">
            <p className="truncate text-sm font-medium">{parentInfo?.name}</p>
            <p className="mt-1 text-xs text-muted-foreground">{T.yourChild}: {student.name}</p>
            {(parentInfo?.children?.length ?? 0) > 1 && (
              <button type="button" onClick={() => { setSidebarOpen(false); setShowChildPicker(true) }} data-testid="parent-switch-child-menu"
                className="mt-2 min-h-11 w-full rounded-xl border border-border bg-white text-sm font-semibold text-role-deep md:hidden">
                {T.switchChild}
              </button>
            )}
          </div>
        </PortalSidebar>

        {/* Main */}
        <main id="parent-content" tabIndex={-1} className="portal-main">

          {/* ── OVERVIEW ───────────────────────────────────────────────────── */}
          {visited.has('overview') && (
          <div hidden={activeNav !== 'overview'} className="mx-auto max-w-6xl space-y-5">
            {/* Who this is about, and how the month is going */}
            <section className="wl-hero" aria-label={T.yourChild}>
              <WlylMark className="wl-hero-mark" />
              <div className="flex flex-wrap items-center justify-between gap-5">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-white/75">{T.yourChild}</p>
                  <h1 className="mt-1">{student.name}</h1>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="wl-hero-chip">{T.grade} {student.grade} · {T.section} {student.section}</span>
                    <span className="wl-hero-chip">{T.roll} {student.roll_number}</span>
                  </div>
                </div>
                {isNavItemVisible('attendance') && summary?.attendance_pct !== null && summary?.attendance_pct !== undefined && (
                  <button type="button" onClick={() => navigateTo('attendance')} data-testid="parent-hero-attendance"
                    className="flex items-center gap-4 rounded-2xl bg-white/10 p-3 pr-5 text-left hover:bg-white/15 focus-visible:outline-white">
                    <RingGauge value={summary.attendance_pct} size={78} stroke={8} label={T.nav.attendance} />
                    <span>
                      <span className="block text-sm font-semibold">{T.nav.attendance}</span>
                      <span className="block text-[13px] text-white/75">{T.thisMonth}</span>
                    </span>
                  </button>
                )}
              </div>
            </section>

            {/* Anything waiting for the parent comes before everything else */}
            {isNavItemVisible('results') && summary?.released_results.filter(r => !r.parent_acknowledged).map(r => {
              const p = r.total_obtained !== null && r.total_max ? Math.round((r.total_obtained / r.total_max) * 100) : null
              return (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-warning-soft px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-amber-900">{r.exam_name} — {T.signOffNeeded}</p>
                    <p className="mt-0.5 text-[13px] text-amber-800">{EXAM_TYPE_LABELS[r.exam_type] || r.exam_type} · {r.exam_date}{p !== null ? ` · Score: ${p}%` : ''}</p>
                  </div>
                  <button onClick={() => { setAckingId(r.id); navigateTo('results') }} data-testid={`parent-sign-${r.id}`}
                    className="min-h-10 shrink-0 rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-strong">
                    {T.signNow}
                  </button>
                </div>
              )
            })}

            {/* Quick stats — each tile deep-links to a nav section, so it's
                hidden right alongside that section rather than pointing
                somewhere the school's plan doesn't actually include. */}
            <div className="wl-stats">
              {isNavItemVisible('exams') && (
                <StatTile icon={<CalendarDays />} label={T.upcomingExams} value={<CountUp value={summary?.upcoming_exams?.length ?? 0} />} onClick={() => navigateTo('exams')} testId="parent-stat-exams" />
              )}
              {isNavItemVisible('results') && (
                <StatTile icon={<GraduationCap />} label={T.pendingSignoff} tone={summary?.unacknowledged_count ? 'warning' : 'neutral'} value={<CountUp value={summary?.unacknowledged_count ?? 0} />} onClick={() => navigateTo('results')} testId="parent-stat-results" />
              )}
              {isNavItemVisible('fees') && (
                <StatTile icon={<IndianRupee />} label={T.outstandingFees} tone={(feeSummary?.overdue_count ?? 0) > 0 ? 'danger' : 'neutral'} value={feeSummary ? <CountUp value={feeSummary.total_outstanding} format={fmt} /> : '—'}
                  hint={(feeSummary?.overdue_count ?? 0) > 0 ? T.feeOverdue(feeSummary!.overdue_count) : undefined} onClick={() => navigateTo('fees')} testId="parent-stat-fees" />
              )}
            </div>

            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
              <div className="min-w-0 space-y-5">
                {isNavItemVisible('daily-quiz') && (
                  <ParentDailyReportCard key={student.id} studentId={student.id} studentName={student.name} onOpen={() => navigateTo('daily-quiz')} />
                )}
                {isNavItemVisible('weekly-test') && (
                  <ParentWeeklyTestCard key={`weekly-${student.id}`} studentId={student.id} studentName={student.name} onOpen={() => navigateTo('weekly-test')} />
                )}

                {/* Upcoming exams */}
                {isNavItemVisible('exams') && summary?.upcoming_exams && summary.upcoming_exams.length > 0 && (
                  <Panel id="parent-upcoming-exams" icon={<CalendarDays />} title={T.upcomingExams}
                    action={<button onClick={() => navigateTo('exams')} className="min-h-9 shrink-0 text-[13px] font-semibold text-primary hover:underline">{T.viewFullCalendar}</button>}>
                    <div className="wl-rows">
                      {summary.upcoming_exams.slice(0, 5).map(e => {
                        const days = Math.round((new Date(e.exam_date).getTime() - new Date().setHours(0,0,0,0)) / 86400000)
                        return (
                          <div key={e.id} className="wl-row">
                            <span className="grid w-12 shrink-0 place-items-center rounded-xl bg-role-soft py-1.5 leading-none text-role-deep" aria-hidden="true">
                              <b className="font-display text-lg font-semibold">{new Date(e.exam_date).getDate()}</b>
                              <span className="mt-0.5 text-xs">{new Date(e.exam_date).toLocaleDateString('en-IN', { month: 'short' })}</span>
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-gray-900">{e.exam_name}</p>
                              <p className="truncate text-[13px] text-muted-foreground">{e.subjects.slice(0,3).join(', ')}{e.subjects.length > 3 ? ` +${e.subjects.length - 3}` : ''}</p>
                            </div>
                            <p className={`shrink-0 text-[13px] font-semibold ${days <= 3 ? 'text-destructive' : days <= 7 ? 'text-warning' : 'text-muted-foreground'}`}>
                              {days === 0 ? T.today : days === 1 ? T.tomorrow : T.daysAway(days)}
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  </Panel>
                )}

                {/* Notices: unread marks, animated greeting cards, acknowledgement (Telugu supported) */}
                <NoticeCenter schoolId={student.school_id} lang={lang} schoolName={parentInfo?.school_name} />
              </div>

              <div className="min-w-0 space-y-5">
                {/* Latest result */}
                {isNavItemVisible('results') && latestResult && (
                  <Panel id="parent-latest-result" icon={<GraduationCap />} title={T.latestResult}>
                    <div className="flex items-center gap-4">
                      <span className={latestPct !== null ? (latestPct >= latestResult.passing_pct ? 'text-success [--ring-color:#18a66b]' : 'text-destructive [--ring-color:#dd4457]') : 'text-muted-foreground'}>
                        <RingGauge value={latestPct} size={76} stroke={8} label={T.latestResult} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">{latestResult.exam_name}</p>
                        <p className="mt-0.5 text-[13px] text-muted-foreground">{EXAM_TYPE_LABELS[latestResult.exam_type] || latestResult.exam_type} · {latestResult.exam_date}</p>
                        {latestResult.total_obtained !== null && <p className="mt-0.5 text-[13px] font-medium text-gray-700">{latestResult.total_obtained}/{latestResult.total_max}</p>}
                      </div>
                    </div>
                  </Panel>
                )}

                {/* Contact & Support — who to call, right from Overview */}
                {contact && (contact.class_teacher || contact.school) && (
                  <Panel id="parent-contact" icon={<Phone />} title="Contact &amp; Support">
                    <div className="wl-rows">
                      {contact.class_teacher && (
                        <div className="wl-row">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-gray-900">{contact.class_teacher.name}</p>
                            <p className="text-[13px] text-muted-foreground">Class teacher</p>
                          </div>
                          {contact.class_teacher.phone && (
                            <a href={telHref(contact.class_teacher.phone)} data-testid="call-class-teacher"
                              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary-soft text-primary transition-colors hover:bg-primary hover:text-white" title={`Call ${contact.class_teacher.name}`}>
                              <Phone size={17} aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      )}
                      {contact.school && (
                        <div className="wl-row">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-gray-900">{contact.school.name}</p>
                            <p className="text-[13px] text-muted-foreground">School administration</p>
                          </div>
                          {contact.school.phone && (
                            <a href={telHref(contact.school.phone)} data-testid="call-administration"
                              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary-soft text-primary transition-colors hover:bg-primary hover:text-white" title={`Call ${contact.school.name}`}>
                              <Phone size={17} aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                    {contact.school?.address && (
                      <p className="mt-2 px-2 text-[13px] text-muted-foreground whitespace-pre-line">{contact.school.address}</p>
                    )}
                  </Panel>
                )}
              </div>
            </div>
          </div>
          )}

          {/* ── DAILY REPORT (the nav key stays 'daily-quiz') ─────────────────────────────────────────────────── */}
          {visited.has('daily-quiz') && isNavItemVisible('daily-quiz') && (
          <div hidden={activeNav !== 'daily-quiz'}>
            <ParentDailyReport key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {/* ── WEEKLY TEST: done or missed, then the child's own results ──── */}
          {visited.has('weekly-test') && isNavItemVisible('weekly-test') && (
          <div hidden={activeNav !== 'weekly-test'}>
            <ParentWeeklyTest key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {/* ── TEACHER CHATS: this child's chats, read only ──────────────── */}
          {visited.has('teacher-chat') && isNavItemVisible('teacher-chat') && (
          <div hidden={activeNav !== 'teacher-chat'} className="mx-auto w-full max-w-5xl">
            <TeacherChat key={student.id} role="parent" studentId={student.id} studentName={student.name} active={activeNav === 'teacher-chat'} />
          </div>
          )}

          {/* ── ANNOUNCEMENTS: popup once per notice, full list in this tab ── */}
          <AnnouncementPopup schoolId={student.school_id} lang={lang} schoolName={parentInfo?.school_name} />
          {visited.has('announcements') && (
          <div hidden={activeNav !== 'announcements'}>
            <NoticeCenter schoolId={student.school_id} lang={lang} schoolName={parentInfo?.school_name} mode="page" />
          </div>
          )}

          {/* ── SYLLABUS ──────────────────────────────────────────────────── */}
          {visited.has('syllabus') && isNavItemVisible('syllabus') && (
          <div hidden={activeNav !== 'syllabus'}>
            <ParentSyllabus
              schoolId={student.school_id}
              classId={student.class_id}
              studentId={student.id}
              studentName={student.name}
              grade={student.grade}
              section={student.section}
            />
          </div>
          )}

          {/* ── REWARDS (order for this child from the child's own points) ──── */}
          {visited.has('rewards') && isNavItemVisible('rewards') && (
          <div hidden={activeNav !== 'rewards'}>
            <RewardsShop
              key={student.id}
              viewUrl={`/api/parent/rewards?student_id=${student.id}`}
              orderUrl="/api/parent/rewards"
              cancelUrl={id => `/api/parent/rewards/orders/${id}/cancel`}
              extraBody={{ student_id: student.id }}
              childName={student.name.split(' ')[0]}
            />
          </div>
          )}

          {/* ── DIGITAL LIBRARY ───────────────────────────────────────────── */}
          {visited.has('library') && isNavItemVisible('library') && (
          <div hidden={activeNav !== 'library'}>
            <DigitalLibrary apiUrl={`/api/school/library?school_id=${student.school_id}&student_id=${student.id}`} />
          </div>
          )}

          {/* ── STUDENT SEARCH: consent and this child's searches ──────────── */}
          {visited.has('search') && isNavItemVisible('search') && (
          <div hidden={activeNav !== 'search'}>
            <ParentSearch key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {/* ── SCREEN TIME: daily limit and eye protection for this child ──── */}
          {visited.has('screen-time') && isNavItemVisible('screen-time') && (
          <div hidden={activeNav !== 'screen-time'}>
            <ParentScreenTime key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {/* ── WELLBEING (#671): the daily check-in and the stress helper in one place, and a way to book a psychologist ── */}
          {visited.has('wellbeing') && isNavItemVisible('wellbeing') && (
          <div hidden={activeNav !== 'wellbeing'} className="space-y-6">
            {enabledFeatures?.has('mood-checkin') && <ParentMood key={`m${student.id}`} studentId={student.id} studentName={student.name} />}
            {enabledFeatures?.has('stress-helper') && (
              <ParentStress key={`s${student.id}`} studentId={student.id} studentName={student.name}
                onBook={enabledFeatures?.has('expert-sessions') ? () => document.getElementById('parent-wellbeing-book')?.scrollIntoView({ behavior: 'smooth' }) : undefined} />
            )}
            {enabledFeatures?.has('expert-sessions') && (
              <div id="parent-wellbeing-book" className="scroll-mt-20">
                <ParentExperts key={`e${student.id}`} studentId={student.id} studentName={student.name} kind="psychologist" />
              </div>
            )}
          </div>
          )}

          {/* ── CAREERS: free career guidance, Class 8 to 10 ──────────────────── */}
          {visited.has('careers') && isNavItemVisible('careers') && (
          <div hidden={activeNav !== 'careers'}>
            <ParentCareers key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {/* ── BUS: this child's school bus while a trip runs ─────────────── */}
          {visited.has('bus') && isNavItemVisible('bus') && (
          <div hidden={activeNav !== 'bus'}>
            <ParentBus key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {/* ── AI TUTOR (#697): the parent buys the AI tutor for this child, paid to WLYL ── */}
          {visited.has('ai-tutor') && isNavItemVisible('ai-tutor') && (
          <div hidden={activeNav !== 'ai-tutor'}>
            <ParentAiAddon key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {/* ── TUITIONS (#666, #671): a one-hour doubt session, daily one-to-one plans and group classes, paid through Cashfree ── */}
          {visited.has('tuitions') && isNavItemVisible('tuitions') && (
          <div hidden={activeNav !== 'tuitions'}>
            <ParentTuitions key={student.id} studentId={student.id} studentName={student.name} />
          </div>
          )}

          {visited.has('help') && (
          <div hidden={activeNav !== 'help'}>
            <PortalHelp role="parent" />
          </div>
          )}

          {/* ── PROFILE ────────────────────────────────────────────────────── */}
          {visited.has('profile') && parentInfo && (
          <div hidden={activeNav !== 'profile'}>
            <ParentProfile parentInfo={parentInfo} />
          </div>
          )}

          {/* ── ATTENDANCE ──────────────────────────────────────────────
              Month calendar, percentages and trend for THIS child only (the API refuses any
              student who is not linked to the logged-in parent). */}
          {visited.has('attendance') && (
          <div hidden={activeNav !== 'attendance'} className="mx-auto w-full max-w-5xl space-y-5">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">{T.nav.attendance} {parentInfo?.id && <NotificationBell parentId={parentInfo.id} group="attendance" />}</h2>
            <AttendanceCalendar key={student.id} endpoint={`/api/parent/attendance?student_id=${student.id}`} who="parent" />
          </div>
          )}

          {/* ── TODAY'S SCHEDULE ── */}
          {visited.has('today') && isNavItemVisible('today') && (
          <div hidden={activeNav !== 'today'}>
            <ParentTodaySchedule key={student.id} schoolId={student.school_id} classId={student.class_id} grade={student.grade} section={student.section} lang={lang} />
          </div>
          )}

          {/* ── SCHOOL CALENDAR (read-only; the school admin manages it) ── */}
          {visited.has('calendar') && (
          <div hidden={activeNav !== 'calendar'} className="mx-auto w-full max-w-5xl space-y-5">
            <h2 className="text-xl font-bold text-gray-900">{T.nav.calendar}</h2>
            <SchoolCalendarView />
          </div>
          )}

          {/* ── FEES ───────────────────────────────────────────────────────── */}
          {visited.has('fees') && (
          <div hidden={activeNav !== 'fees'} className="mx-auto w-full max-w-5xl space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-900">{T.feeDetails}</h2>
              <div className="flex gap-2">
                <select value={feeAcYear} onChange={e => { setFeeAcYear(e.target.value); loadFees(student, e.target.value); setSelectedLedgerIds(new Set()); setPayingLedger(null) }}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white">
                  {feeAcYears.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
                <button onClick={() => loadFees(student, feeAcYear)} className="text-xs text-primary border border-input px-3 py-1.5 rounded-lg">{T.refresh}</button>
              </div>
            </div>

            {/* Pay success — Receipt */}
            {paySuccess && (
              <div className="bg-white border-2 border-green-200 rounded-lg overflow-hidden shadow-sm">
                <div className="bg-green-500 px-5 py-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                    <p className="text-white font-bold">{T.paymentSuccess}</p>
                  </div>
                  <button onClick={() => setPaySuccess(null)} className="text-green-200 hover:text-white text-xl font-bold leading-none">×</button>
                </div>
                <div className="px-5 py-4">
                  <p className="text-xs text-gray-500 mb-1">Receipt Number</p>
                  <p className="text-xl font-semibold font-mono text-gray-800 tracking-wide">{paySuccess.receipt_number}</p>
                  <div className="mt-3 pt-3 border-t border-dashed border-gray-200 flex items-center justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">Amount Paid</p>
                      <p className="text-base font-bold text-gray-700">{fmt(paySuccess.total_amount)}</p>
                    </div>
                    {paySuccess.entries_count > 1 && (
                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">Entries</p>
                        <p className="text-base font-bold text-gray-700">{paySuccess.entries_count}</p>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 bg-amber-50 rounded-xl px-4 py-2.5 flex items-start gap-2">
                    <svg className="w-4 h-4 text-amber-500 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    <p className="text-xs text-amber-700">{T.adminVerify} Share receipt number <span className="font-bold font-mono">{paySuccess.receipt_number}</span> with school admin if needed.</p>
                  </div>
                </div>
              </div>
            )}

            {feeLoading ? (
              <div className="space-y-2" role="status" aria-live="polite" aria-busy="true">
                <span className="sr-only">Loading fee details</span>
                {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-16" />)}
              </div>
            ) : (
              <>
                {/* Summary */}
                {feeSummary && (
                  <div className={`grid gap-3 ${feeSummary.total_waived > 0 ? 'grid-cols-4' : 'grid-cols-3'}`}>
                    <div className="bg-white border border-border rounded-2xl p-4 text-center shadow-xs">
                      <p className="text-xs text-muted-foreground">{T.totalDue}</p>
                      <p className="text-xl font-semibold text-gray-800 mt-1">{fmt(feeSummary.total_due)}</p>
                    </div>
                    <div className="bg-green-50 border border-green-100 rounded-xl p-4 text-center">
                      <p className="text-xs text-green-600">{T.paid}</p>
                      <p className="text-xl font-semibold text-green-700 mt-1">{fmt(feeSummary.total_paid)}</p>
                    </div>
                    {feeSummary.total_waived > 0 && (
                      <div className="bg-purple-50 border border-purple-100 rounded-xl p-4 text-center">
                        <p className="text-xs text-purple-600">Waived</p>
                        <p className="text-xl font-semibold text-purple-700 mt-1">{fmt(feeSummary.total_waived)}</p>
                      </div>
                    )}
                    <div className={`${feeSummary.total_outstanding > 0 ? 'bg-red-50 border-red-100' : 'bg-gray-50 border-gray-100'} border rounded-xl p-4 text-center`}>
                      <p className={`text-xs ${feeSummary.total_outstanding > 0 ? 'text-red-500' : 'text-muted-foreground'}`}>{T.outstanding}</p>
                      <p className={`text-xl font-semibold mt-1 ${feeSummary.total_outstanding > 0 ? 'text-red-600' : 'text-muted-foreground'}`}>{fmt(feeSummary.total_outstanding)}</p>
                      {Number(feeSummary.carried_outstanding) > 0 && (
                        <p className="text-[11px] text-amber-700 mt-1">incl. {fmt(Number(feeSummary.carried_outstanding))} carried from an earlier year</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Unpaid bills from earlier years are not in the figures above — show them so they are never invisible */}
                {priorDues && (
                  <div data-testid="parent-prior-dues" className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                    <p className="text-sm font-semibold text-amber-900">
                      {fmt(priorDues.total)} from earlier years is still unpaid
                    </p>
                    <p className="text-xs text-amber-800 mt-0.5">
                      This is <strong>not included</strong> in the totals above. Please contact the school office to pay it.
                    </p>
                    <ul className="mt-2 space-y-0.5 text-xs text-amber-900">
                      {[...new Set(priorDues.items.map(i => i.academic_year))].map(y => (
                        <li key={y}>{y === 'passout' ? 'Passout dues' : y}: {fmt(priorDues.items.filter(i => i.academic_year === y).reduce((s, i) => s + Number(i.balance), 0))}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {!hasOnlinePayments && feeSummary && feeSummary.total_outstanding > 0 && (
                  <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 flex items-start gap-2">
                    <svg className="w-4 h-4 text-blue-500 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    <p className="text-xs text-blue-700">Online payment isn&apos;t available for this school yet. Please pay the outstanding balance directly at the school office.</p>
                  </div>
                )}

                {/* Multi-select pay bar */}
                {hasOnlinePayments && selectedLedgerIds.size > 0 && !payingLedger && (() => {
                  const selectedEntries = feeLedger.filter(e => selectedLedgerIds.has(e.id))
                  const totalSelected = selectedEntries.reduce((s, e) => s + Number(e.balance), 0)
                  return (
                    <div className="bg-primary rounded-xl p-4 text-white">
                      <div className="flex items-center justify-between mb-3">
                        <p className="text-sm font-semibold">{selectedLedgerIds.size} {selectedLedgerIds.size === 1 ? 'entry' : 'entries'} selected · Total {fmt(totalSelected)}</p>
                        <button onClick={() => setSelectedLedgerIds(new Set())} className="text-blue-200 hover:text-white text-xs">Clear</button>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => { setPayAmount(String(totalSelected)); setPayingLedger({ id: -1 } as FeeLedger) }}
                          className="flex-1 bg-white text-primary font-semibold py-2 rounded-lg text-sm hover:bg-primary-soft"
                        >
                          Pay {fmt(totalSelected)}
                        </button>
                      </div>
                    </div>
                  )
                })()}

                {/* Payment form (multi or single) */}
                {hasOnlinePayments && payingLedger && (
                  <div className="bg-white border border-blue-200 rounded-2xl overflow-hidden shadow-sm">
                    {/* Payment header */}
                    <div className="bg-blue-600 px-5 py-4">
                      {selectedLedgerIds.size > 0 ? (
                        <div>
                          <p className="text-white font-bold text-sm">{selectedLedgerIds.size} fee entries</p>
                          <div className="mt-1.5 space-y-0.5">
                            {feeLedger.filter(e => selectedLedgerIds.has(e.id)).map(e => (
                              <div key={e.id} className="flex justify-between text-xs text-blue-100">
                                <span>{e.category_name} · {e.period_label}</span>
                                <span>{fmt(e.balance)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <p className="text-white font-bold text-sm">{payingLedger.category_name} · {payingLedger.period_label}</p>
                          <p className="text-blue-100 text-xs mt-0.5">Balance due: {fmt(payingLedger.balance)}</p>
                        </div>
                      )}
                    </div>

                    <div className="p-5">
                      {/* Step 1: Enter amount */}
                      {payStep === 'form' && (
                        <div className="space-y-4">
                          <div>
                            <label className="text-xs font-semibold text-gray-600 block mb-1">Payment Amount (₹)</label>
                            <input type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)}
                              placeholder="Enter amount"
                              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-lg font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/25" />
                            <p className="text-xs text-muted-foreground mt-1">Enter less for partial payment</p>
                          </div>
                          {payOnline && (
                            <div className="space-y-1">
                              <button type="button" data-testid="parent-pay-cashfree" onClick={() => void payWithCashfree()}
                                disabled={cashfreeStarting || !payAmount || Number(payAmount) <= 0}
                                className="w-full bg-primary text-white py-3 rounded-xl text-sm font-bold disabled:opacity-40 hover:bg-primary-strong">
                                {cashfreeStarting ? 'Opening Cashfree…' : `Pay ${payAmount ? fmt(payAmount) : '₹0'} online (UPI)`}
                              </button>
                              <p className="text-xs text-muted-foreground text-center">Opens Cashfree&apos;s secure page. Your receipt comes as soon as the payment goes through.</p>
                            </div>
                          )}
                          <div className="flex gap-2">
                            <button
                              data-testid="parent-pay-upi-qr"
                              onClick={() => {
                                setPayStep('qr'); setQrRevealed(false)
                                if (!upiInfo) {
                                  fetch(`/api/fees/upi-qr/info?school_id=${student.school_id}`)
                                    .then(readJson)
                                    .then(d => { if (d.upi_id) setUpiInfo(d) })
                                    .catch(() => {})
                                }
                              }}
                              disabled={!payAmount || Number(payAmount) <= 0}
                              className={payOnline
                                ? 'flex-1 border border-gray-200 text-gray-700 py-3 rounded-xl text-sm font-semibold disabled:opacity-40 hover:bg-gray-50'
                                : 'flex-1 bg-primary text-white py-3 rounded-xl text-sm font-bold disabled:opacity-40 hover:bg-primary-strong'}>
                              {payOnline ? 'Pay by the school’s UPI QR instead' : <>Continue — Pay {payAmount ? fmt(payAmount) : '₹0'}</>}
                            </button>
                            <button onClick={cancelPayment}
                              className="px-4 border border-gray-200 text-gray-500 rounded-xl text-sm hover:bg-gray-50">
                              {T.cancel}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Step 2 (method) and Step 3a (upi-id) — disabled, kept for future use */}
                      {false && payStep === 'method' && null}
                      {false && payStep === 'upi-id' && null}

                      {/* Step 2: QR Code — scan and pay */}
                      {payStep === 'qr' && (
                        <div className="space-y-4">
                          <p className="text-sm font-bold text-gray-700 text-center">Scan QR &amp; Pay {fmt(payAmount)}</p>

                          <div className="flex flex-col items-center py-2">
                            <div
                              className="relative cursor-pointer select-none"
                              onClick={() => { if (!qrRevealed) setQrRevealed(true) }}>
                              <img
                                src={`/api/fees/upi-qr?amount=${encodeURIComponent(payAmount)}&school_id=${student.school_id}`}
                                alt="UPI QR Code"
                                width={220}
                                height={220}
                                className={`rounded-lg border-2 border-gray-200 transition-all duration-500 ${!qrRevealed ? 'blur-xl scale-95' : 'blur-0 scale-100'}`}
                              />
                              {!qrRevealed && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg">
                                  <div className="w-14 h-14 bg-white rounded-lg shadow-lg flex items-center justify-center border border-gray-200">
                                    <svg className="w-7 h-7 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                    </svg>
                                  </div>
                                  <p className="text-xs font-bold text-gray-700 mt-2.5 bg-white/90 px-3 py-1.5 rounded-full shadow-sm">Tap to reveal QR code</p>
                                </div>
                              )}
                            </div>
                          </div>

                          {qrRevealed ? (
                            <div className="space-y-3">
                              <div className="bg-purple-50 border border-purple-100 rounded-xl p-3 text-center">
                                <p className="text-xs font-semibold text-purple-800">Scan with GPay, PhonePe, Paytm or any UPI app</p>
                                <p className="text-xs text-purple-500 mt-0.5">Amount: {fmt(payAmount)} · School Fee Payment</p>
                              </div>
                              {upiInfo?.upi_id && (
                                <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5">
                                  <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Or pay manually to</p>
                                    <p className="text-sm font-mono font-semibold text-gray-800 truncate">{upiInfo.upi_id}</p>
                                  </div>
                                  <button
                                    onClick={() => {
                                      navigator.clipboard?.writeText(upiInfo.upi_id).then(() => {
                                        setUpiCopied(true)
                                        setTimeout(() => setUpiCopied(false), 1500)
                                      }).catch(() => {})
                                    }}
                                    className="flex-shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-primary hover:bg-primary-soft">
                                    {upiCopied ? 'Copied!' : 'Copy'}
                                  </button>
                                </div>
                              )}
                              <button
                                onClick={() => setPayStep('txn')}
                                className="w-full bg-primary hover:bg-primary-strong text-white py-3 rounded-xl text-sm font-bold">
                                ✓ Payment Done — Enter Transaction ID
                              </button>
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground text-center">Tap the QR above to reveal</p>
                          )}

                          <button onClick={() => { setPayStep('form'); setQrRevealed(false) }} className="text-xs text-muted-foreground hover:text-gray-600 flex items-center gap-1">
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                            Back
                          </button>
                        </div>
                      )}

                      {/* Step 3: Paste UPI Transaction ID */}
                      {payStep === 'txn' && (
                        <div className="space-y-4">
                          <div className="text-center">
                            <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-2">
                              <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                            </div>
                            <p className="text-sm font-bold text-gray-800">Payment Done! Enter Transaction ID</p>
                            <p className="text-xs text-muted-foreground mt-1">Copy the UPI transaction ID from your GPay / PhonePe / Paytm receipt and paste it below</p>
                          </div>

                          <div>
                            <label className="text-xs font-semibold text-gray-600 block mb-1">UPI Transaction ID</label>
                            <input
                              type="text"
                              placeholder="e.g. 4278563901234567 or T2506161234..."
                              value={payUPI}
                              onChange={e => setPayUPI(e.target.value)}
                              className="w-full border border-gray-300 rounded-xl px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/25"
                            />
                            <p className="text-xs text-muted-foreground mt-1">Found in your UPI app under payment history / receipt</p>
                          </div>

                          <div className="bg-gray-50 rounded-xl p-3 text-xs text-gray-500 space-y-1">
                            <p><span className="font-semibold text-gray-700">Amount:</span> {fmt(payAmount)}</p>
                            <p><span className="font-semibold text-gray-700">Purpose:</span> School Fee Payment</p>
                          </div>

                          <div className="flex gap-2">
                            <button
                              onClick={() => submitPayment(payUPI || undefined)}
                              disabled={payLoading || !payUPI.trim()}
                              className="flex-1 bg-primary hover:bg-primary-strong text-white py-3 rounded-xl text-sm font-bold disabled:opacity-40">
                              {payLoading ? 'Submitting…' : 'Submit for Verification'}
                            </button>
                            <button onClick={() => setPayStep('qr')} className="px-4 border border-gray-200 text-gray-500 rounded-xl text-sm hover:bg-gray-50">
                              Back
                            </button>
                          </div>

                          <p className="text-xs text-muted-foreground text-center">School admin will verify your transaction ID and confirm the payment</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Ledger with checkboxes */}
                {feeFailed ? (
                  <div role="alert" data-testid="parent-fees-failed" className="bg-white rounded-2xl border border-amber-200 p-10 text-center">
                    <p className="text-sm text-gray-700">{lang === 'te' ? 'ఫీజు వివరాలు లోడ్ కాలేదు. దయచేసి మళ్లీ ప్రయత్నించండి.' : 'Fee details could not be loaded. Please try again.'}</p>
                    <button type="button" data-testid="parent-fees-retry" onClick={() => loadFees(student, feeAcYear)} className="mt-4 min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-white">{lang === 'te' ? 'మళ్లీ ప్రయత్నించండి' : 'Try again'}</button>
                  </div>
                ) : feeLedger.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-dashed border-border p-12 text-center">
                    <p className="text-muted-foreground text-sm">{T.noFeeEntries(feeAcYear)}</p>
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
                    <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{T.feeLedger} — {feeAcYear}</p>
                      {hasOnlinePayments && feeLedger.some(e => ['pending','partial','overdue'].includes(e.status)) && !payingLedger && (
                        <button
                          onClick={() => {
                            const pendingIds = feeLedger.filter(e => ['pending','partial','overdue'].includes(e.status)).map(e => e.id)
                            const totalBal = feeLedger.filter(e => ['pending','partial','overdue'].includes(e.status)).reduce((s, e) => s + Number(e.balance), 0)
                            setSelectedLedgerIds(new Set(pendingIds))
                            setPayAmount(String(totalBal))
                            setPayingLedger({ id: -1 } as FeeLedger)
                          }}
                          className="text-xs bg-primary text-white px-3 py-1 rounded-lg hover:bg-primary-strong font-medium"
                        >
                          Pay All Pending
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-gray-50">
                      {feeLedger.map(entry => {
                        const isPending = ['pending','partial','overdue'].includes(entry.status)
                        const isSelected = selectedLedgerIds.has(entry.id)
                        return (
                          <div key={entry.id} className={`px-4 py-3 flex items-center gap-2 sm:gap-3 hover:bg-gray-50 ${isSelected ? 'bg-blue-50' : ''}`}>
                            {hasOnlinePayments && isPending && !payingLedger && (
                              <input type="checkbox" checked={isSelected}
                                onChange={e => {
                                  const next = new Set(selectedLedgerIds)
                                  if (e.target.checked) next.add(entry.id)
                                  else next.delete(entry.id)
                                  setSelectedLedgerIds(next)
                                }}
                                className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-primary/25 flex-shrink-0" />
                            )}
                            {(!hasOnlinePayments || !isPending || payingLedger) && <div className="w-4 flex-shrink-0" />}
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-800">
                                {entry.category_name}
                                {entry.source_academic_year && <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">carried from {entry.source_academic_year}</span>}
                              </p>
                              <p className="text-xs text-muted-foreground">{entry.period_label} · {T.dueDate} {entry.due_date}</p>
                            </div>
                            <div className="flex items-center gap-3 flex-shrink-0 max-sm:max-w-36 max-sm:flex-wrap max-sm:justify-end max-sm:gap-2">
                              <div className="text-right max-sm:w-full">
                                <p className="text-sm font-bold text-gray-800">{fmt(entry.amount_due)}</p>
                                {Number(entry.balance) > 0 && <p className="text-xs text-red-500">{T.balance} {fmt(entry.balance)}</p>}
                              </div>
                              <span className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${STATUS_COLOR[entry.status] || 'bg-gray-100 text-gray-600'}`}>
                                {entry.status}
                              </span>
                              {hasOnlinePayments && isPending && !payingLedger && selectedLedgerIds.size === 0 && (
                                <button onClick={() => { setPayingLedger(entry); setPayAmount(String(entry.balance)); setSelectedLedgerIds(new Set()) }}
                                  className="text-xs bg-primary text-white px-3 py-1 rounded-lg hover:bg-primary-strong font-medium">
                                  {T.pay}
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Waivers / concessions */}
                {feeWaivers.length > 0 && (
                  <div className="bg-purple-50 rounded-xl border border-purple-100 overflow-hidden">
                    <div className="px-4 py-3 border-b border-purple-100">
                      <p className="text-xs font-semibold text-purple-700 uppercase tracking-wide">Fee Concessions / Waivers</p>
                    </div>
                    <div className="divide-y divide-purple-50">
                      {feeWaivers.map(w => (
                        <div key={w.id} className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <p className="text-sm font-medium text-gray-800">{w.category_name} · {w.period_label}</p>
                            <p className="text-xs text-muted-foreground">{w.reason}{w.granted_by_name ? ` · Approved by ${w.granted_by_name}` : ''}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold text-purple-700">−{fmt(w.waiver_amount)}</p>
                            <p className="text-xs text-purple-400 capitalize">{w.waiver_type.replace('_', ' ')} waiver</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Payment history */}
                {feePayments.length > 0 && (
                  <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
                    <div className="px-4 py-3 border-b border-gray-100">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{T.paymentHistory}</p>
                    </div>
                    <div className="divide-y divide-gray-50">
                      {feePayments.map(pmt => (
                        <div key={pmt.id} className={`px-4 py-3 ${pmt.payment_status === 'rejected' ? 'bg-red-50' : pmt.payment_status === 'cancelled' ? 'bg-gray-50' : ''}`}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-800">{pmt.category_name} · {pmt.period_label}</p>
                              <p className="text-xs text-muted-foreground">{pmt.paid_date} · {pmt.payment_mode.toUpperCase()}{pmt.transaction_ref ? ` · ${pmt.transaction_ref}` : ''}</p>
                              {pmt.payment_status === 'rejected' && pmt.rejection_reason && (
                                <p className="text-xs text-red-600 mt-1 font-medium">Rejected: {pmt.rejection_reason}</p>
                              )}
                              {pmt.payment_status === 'cancelled' && (
                                <p className="text-xs text-gray-500 mt-1 font-medium">This payment was cancelled by the school — it no longer counts toward your balance.</p>
                              )}
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className={`text-sm font-bold ${pmt.payment_status === 'cancelled' ? 'text-muted-foreground line-through' : 'text-green-700'}`}>{fmt(pmt.amount)}</p>
                              <div className="flex items-center gap-1.5 justify-end mt-0.5">
                                <span className="text-xs font-mono text-muted-foreground">{pmt.receipt_number}</span>
                                <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${
                                  pmt.payment_status === 'completed'           ? 'bg-green-100 text-green-700' :
                                  pmt.payment_status === 'rejected'            ? 'bg-red-100 text-red-600' :
                                  pmt.payment_status === 'cancelled'           ? 'bg-gray-200 text-gray-600' :
                                  'bg-yellow-100 text-yellow-700'
                                }`}>
                                  {pmt.payment_status === 'pending_verification' ? T.pendingVerify :
                                   pmt.payment_status === 'rejected' ? 'Rejected' :
                                   pmt.payment_status === 'cancelled' ? 'Cancelled' : T.confirmed}
                                </span>
                              </div>
                              {pmt.payment_status === 'completed' && (
                                <button
                                  onClick={() => printParentReceipt(pmt)}
                                  className="mt-1 text-xs text-primary hover:text-primary-strong underline"
                                >
                                  Download Receipt
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          )}

          {/* ── EXAM CALENDAR ─────────────────────────────────────────────── */}
          {visited.has('exams') && (
          <div hidden={activeNav !== 'exams'} className="mx-auto w-full max-w-5xl space-y-4">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">{T.examCalendar} {parentInfo?.id && <NotificationBell parentId={parentInfo.id} group="exams" />}</h2>
            <TestCalendar mode="parent" schoolId={student.school_id} studentId={student.id} />
            {summary?.upcoming_exams && summary.upcoming_exams.length > 0 ? (
              <div className="space-y-3">
                {summary.upcoming_exams.map(e => {
                  const days = Math.round((new Date(e.exam_date).getTime() - new Date().setHours(0,0,0,0)) / 86400000)
                  return (
                    <div key={e.id} className={`bg-white rounded-xl border p-4 ${days <= 3 ? 'border-red-200' : days <= 7 ? 'border-amber-200' : 'border-gray-200'}`}>
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="font-semibold text-gray-800">{e.exam_name}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">{EXAM_TYPE_LABELS[e.exam_type] || e.exam_type} · Grade {student.grade}-{student.section}</p>
                          {e.subjects.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {e.subjects.map(s => (
                                <span key={s} className="text-xs bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full">{s}</span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0 ml-3">
                          <p className="text-sm font-bold text-gray-700">{new Date(e.exam_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                          <p className={`text-xs font-bold mt-0.5 ${days === 0 ? 'text-red-600' : days <= 3 ? 'text-red-500' : days <= 7 ? 'text-amber-500' : 'text-muted-foreground'}`}>
                            {days === 0 ? `${T.today}!` : days === 1 ? T.tomorrow : T.daysAway(days)}
                          </p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-dashed border-border p-12 text-center">
                <p className="text-muted-foreground text-sm">{T.noUpcomingExams}</p>
              </div>
            )}
          </div>
          )}

          {/* ── RESULTS ───────────────────────────────────────────────────── */}
          {visited.has('results') && (
          <div hidden={activeNav !== 'results'} className="mx-auto w-full max-w-5xl space-y-4">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">{T.nav.results} & {T.parentSignoff} {parentInfo?.id && <NotificationBell parentId={parentInfo.id} group="marks" />}</h2>
            {(!summary?.released_results || summary.released_results.length === 0) ? (
              <div className="bg-white rounded-2xl border border-border py-16 text-center shadow-xs">
                <p className="text-muted-foreground text-sm">{T.noResults}</p>
              </div>
            ) : summary.released_results.map(r => {
              const p = r.total_obtained !== null && r.total_max ? Math.round((r.total_obtained / r.total_max) * 100) : null
              const pass = p !== null ? p >= r.passing_pct : null
              return (
                <div key={r.id} className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                    <div>
                      <p className="font-semibold text-gray-800 text-sm">{r.exam_name}</p>
                      <p className="text-xs text-muted-foreground">{EXAM_TYPE_LABELS[r.exam_type] || r.exam_type} · {r.exam_date}</p>
                    </div>
                    <div className="text-right">
                      {p !== null && (
                        <>
                          <div className={`text-xl font-semibold ${pass ? 'text-green-600' : 'text-red-600'}`}>{p}%</div>
                          <div className={`text-xs font-bold ${pass ? 'text-green-500' : 'text-red-400'}`}>{pass ? T.passing.toUpperCase() : 'FAIL'} · {r.total_obtained}/{r.total_max}</div>
                        </>
                      )}
                    </div>
                  </div>
                  <button onClick={() => toggleResultDetail(r.id)}
                    className="w-full flex items-center justify-between px-4 py-2 text-xs font-semibold text-primary border-b border-gray-100 hover:bg-primary-soft/50 transition-colors">
                    {expandedResultId === r.id ? 'Hide subject-wise marks' : 'View subject-wise marks'}
                    <span className={`transition-transform ${expandedResultId === r.id ? 'rotate-180' : ''}`}>⌄</span>
                  </button>
                  {expandedResultId === r.id && (
                    <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/50">
                      {resultSubjects[r.id] === 'loading' ? (
                        <Loading label="Loading subjects…" inline />
                      ) : resultSubjects[r.id] === 'error' || !resultSubjects[r.id] ? (
                        <p className="text-xs text-red-500 text-center py-2">Couldn&rsquo;t load subject marks.</p>
                      ) : (
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-muted-foreground">
                              <th className="font-semibold pb-1.5">Subject</th>
                              <th className="font-semibold pb-1.5 text-right">Marks</th>
                              <th className="font-semibold pb-1.5 text-right pl-3">Result</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {(resultSubjects[r.id] as SubjectMark[]).map(sub => (
                              <tr key={sub.subject_name}>
                                <td className="py-1.5 text-gray-700">{sub.subject_name}</td>
                                <td className="py-1.5 text-right tabular-nums text-gray-700">
                                  {sub.is_absent ? 'Absent' : sub.marks_obtained !== null ? `${sub.marks_obtained}/${sub.max_marks}` : '—'}
                                </td>
                                <td className="py-1.5 text-right pl-3">
                                  {sub.pass === null ? <span className="text-gray-300">—</span> :
                                    <span className={`font-bold px-1.5 py-0.5 rounded-full ${sub.pass ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                                      {sub.pass ? 'Pass' : 'Fail'}
                                    </span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                  <div className="px-4 py-3">
                    {r.parent_acknowledged ? (
                      <div className="flex items-center gap-2 text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2">
                        <svg className="w-4 h-4 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        {T.acknowledged}
                      </div>
                    ) : ackingId === r.id ? (
                      <div className="space-y-2">
                        {ackError && <p className="text-xs text-red-600">{ackError}</p>}
                        <div className="flex gap-2">
                          <button onClick={() => acknowledgeMarks(r.id)} disabled={ackSaving}
                            className="flex-1 bg-primary text-white text-sm rounded-lg py-2 font-semibold disabled:opacity-50">
                            {ackSaving ? T.saving : T.confirm}
                          </button>
                          <button onClick={() => { setAckingId(null); setAckError('') }}
                            className="px-4 text-sm text-gray-500 border border-gray-200 rounded-lg">{T.cancel}</button>
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => setAckingId(r.id)}
                        className="w-full flex items-center justify-center gap-2 border border-dashed border-amber-300 text-amber-700 text-xs font-semibold rounded-lg py-2 hover:bg-amber-50 transition-colors">
                        <Glyph name="pencil" /> {T.signoffHint}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          )}


        </main>
      </div>
    </div>
  )
}

export default function ParentPortalPage() {
  return (
    <Suspense>
      <ParentDashboard />
    </Suspense>
  )
}
