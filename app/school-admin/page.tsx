'use client'

import { useEffect, useState, useCallback, Suspense } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { motion, MotionConfig } from 'framer-motion'
import { FeaturesProvider } from '@/lib/features-context'
import NotificationBell from '../components/NotificationBell'
import { useNavNotifications, NavBadge } from '../components/navNotifications'
import CommandBar from './components/CommandBar'
import { useRouter } from 'next/navigation'
import { FullPageLoader } from '@/components/loaders'
import { useUsageHeartbeat } from '@/lib/useUsageHeartbeat'
import { useFeatureTracking } from '@/lib/useFeatureTracking'
import { useSectionNav } from '@/lib/useSectionNav'
import { getUsageSessionId, clearUsageSessionId } from '@/lib/usageSession'
import { ALL_FEATURES, PORTAL_NAV_KEY_ALIASES } from '@/lib/features'
import PortalSidebar from '@/components/portal/PortalSidebar'
import FeatureLauncher, { type LauncherSection } from '@/components/portal/FeatureLauncher'
import FeatureLauncherButton from '@/components/portal/FeatureLauncherButton'
import { hueForSection } from '@/components/portal/sectionHues'
import { Skeleton } from '@/components/ui/skeleton'
import { WlylTile } from '@/components/brand/WlylMark'

// Always-loaded (small, needed immediately)
import { Brain, BookOpen, Building2, CalendarClock, CalendarDays, ChevronDown, ClipboardCheck, Download, GraduationCap, Home, LayoutDashboard, Library, GripVertical, LayoutGrid, LifeBuoy, History, LineChart, ListChecks, Megaphone, MessageSquareText, MessagesSquare, NotebookPen, Receipt, RefreshCcw, School, SlidersHorizontal, Users, Wallet, Wrench, Gift, Bus, HeartHandshake, MessageCircle } from 'lucide-react'
import Overview from './components/Overview'
import StaffProfile from './components/StaffProfile'
import { unregisterPushDevice } from '@/lib/pushClient'
import SectionBoundary from '@/components/SectionBoundary'
import { toast } from 'sonner'
import ErrorScreen from '@/components/ErrorScreen'
import { readJson } from '@/lib/network/readJson'
import { isSchoolRole, schoolNavAllowed, schoolRoleLabel, type SchoolPermission } from '@/lib/school/roles'

// Lazy-loaded — only downloaded when first opened
function ModuleSkeleton() {
  return (
    <div role="status" aria-label="Loading section" className="space-y-5">
      <Skeleton className="h-7 w-48" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[1,2,3].map(i => <Skeleton key={i} className="h-24" />)}
      </div>
      <Skeleton className="h-56" />
    </div>
  )
}
// Turbopack requires inline object literals for next/dynamic options
const AttendanceDashboard   = dynamic(() => import('./components/AttendanceDashboard'),   { loading: () => <ModuleSkeleton /> })
const TimetableManagement   = dynamic(() => import('./components/TimetableManagement'),    { loading: () => <ModuleSkeleton /> })
const AcademicCalendar      = dynamic(() => import('./components/AcademicCalendar'),      { loading: () => <ModuleSkeleton /> })
const StaffOnboarding       = dynamic(() => import('./components/StaffOnboarding'),        { loading: () => <ModuleSkeleton /> })
const StudentOnboarding     = dynamic(() => import('./components/StudentOnboarding'),      { loading: () => <ModuleSkeleton /> })
const ClassManagement       = dynamic(() => import('./components/ClassManagement'),        { loading: () => <ModuleSkeleton /> })
const CurriculumCustomizer   = dynamic(() => import('./components/CurriculumCustomizer'),   { loading: () => <ModuleSkeleton /> })
const DigitalLibrary         = dynamic(() => import('@/app/components/library/DigitalLibrary'), { loading: () => <ModuleSkeleton /> })
const SchoolDailyQuiz        = dynamic(() => import('./components/SchoolDailyQuiz'),        { loading: () => <ModuleSkeleton /> })
const SchoolTeacherChat      = dynamic(() => import('./components/SchoolTeacherChat'),      { loading: () => <ModuleSkeleton /> })
const SchoolDoubts           = dynamic(() => import('./components/SchoolDoubts'),           { loading: () => <ModuleSkeleton /> })
const AcademicAnalytics      = dynamic(() => import('./components/AcademicAnalytics'),      { loading: () => <ModuleSkeleton /> })
const ExamSchedule          = dynamic(() => import('./components/ExamSchedule'),           { loading: () => <ModuleSkeleton /> })
const TeachersManagement    = dynamic(() => import('./components/TeachersManagement'),     { loading: () => <ModuleSkeleton /> })
const StudentsManagement    = dynamic(() => import('./components/StudentsManagement'),     { loading: () => <ModuleSkeleton /> })
const AnnouncementBoard     = dynamic(() => import('./components/AnnouncementBoard'),      { loading: () => <ModuleSkeleton /> })
const RewardsDelivery       = dynamic(() => import('./components/RewardsDelivery'),        { loading: () => <ModuleSkeleton /> })
const StudentSessions       = dynamic(() => import('./components/StudentSessions'),        { loading: () => <ModuleSkeleton /> })
const BusTracking           = dynamic(() => import('./components/BusTracking'),            { loading: () => <ModuleSkeleton /> })
const WhatsAppCredits       = dynamic(() => import('./components/WhatsAppCredits'),        { loading: () => <ModuleSkeleton /> })
const FeedbackManagement    = dynamic(() => import('./components/FeedbackManagement'),      { loading: () => <ModuleSkeleton /> })
const ExportCenter          = dynamic(() => import('./components/ExportCenter'),           { loading: () => <ModuleSkeleton /> })
const SchoolSettings        = dynamic(() => import('./components/SchoolSettings'),         { loading: () => <ModuleSkeleton /> })
const FeeManagement         = dynamic(() => import('./components/FeeManagement'),          { loading: () => <ModuleSkeleton /> })
const ExpenseManagement     = dynamic(() => import('./components/ExpenseManagement'),      { loading: () => <ModuleSkeleton /> })
const YearRollover          = dynamic(() => import('./components/YearRollover'),           { loading: () => <ModuleSkeleton /> })
const PortalHelp            = dynamic(() => import('@/app/components/help/PortalHelp'),   { loading: () => <ModuleSkeleton /> })
const SchoolTraffic         = dynamic(() => import('./components/SchoolTraffic'),          { loading: () => <ModuleSkeleton /> })
const SchoolActivity        = dynamic(() => import('./components/SchoolActivity'),         { loading: () => <ModuleSkeleton /> })

type School = {
  id: number
  name: string
  type: string
  city: string
  country: string
  status: string
  logo_url?: string | null
  logo_align?: 'left' | 'center' | 'right' | null
  receipt_header_blocks?: { text: string; size: 'sm' | 'md' | 'lg' | 'xl'; bold: boolean; italic: boolean; align: 'left' | 'center' | 'right' }[]
}

type Tier = 'none' | 'basic' | 'standard' | 'premium'

type NavItem = {
  key: string
  label: string
  icon: React.ReactNode
  tier?: Tier[]  // kept for reference only — actual visibility driven by platform feature config
}

// Section grouping for sidebar — ordered by how often a school admin reaches for each
// area: who (people) → money → the school day → teaching content → outreach → admin tools.
// Within a section, the most-used / primary item comes first.
// `label` is the stable key (saved order, test ids); `shortLabel` is what the header shows when it must fit 240px.
const NAV_SECTIONS: { label: string; shortLabel?: string; keys: string[]; icon: React.ReactNode }[] = [
  { label: 'OVERVIEW',      keys: ['overview'], icon: <LayoutDashboard className="w-3.5 h-3.5" aria-hidden="true" /> },
  { label: 'PEOPLE',        keys: ['students', 'staff', 'class-management'], icon: <Users className="w-3.5 h-3.5" aria-hidden="true" /> },
  { label: 'MONEY MANAGEMENT', shortLabel: 'MONEY', keys: ['fee-management', 'expenses'], icon: <Wallet className="w-3.5 h-3.5" aria-hidden="true" /> },
  { label: 'SCHEDULING',    keys: ['attendance', 'timetable', 'academic-calendar', 'exam-schedule'], icon: <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" /> },
  { label: 'ACADEMICS',     keys: ['curriculum', 'syllabus-tracking', 'daily-quiz', 'library'], icon: <BookOpen className="w-3.5 h-3.5" aria-hidden="true" /> },
  { label: 'COMMUNICATION', keys: ['announcements', 'whatsapp', 'teacher-chat', 'feedback-management'], icon: <Megaphone className="w-3.5 h-3.5" aria-hidden="true" /> },
  { label: 'TOOLS',         keys: ['settings', 'export', 'traffic', 'activity', 'year-rollover'], icon: <Wrench className="w-3.5 h-3.5" aria-hidden="true" /> },
  { label: 'HELP',          keys: ['help'], icon: <LifeBuoy className="w-3.5 h-3.5" aria-hidden="true" /> },
]

type NavOrder = { sections: string[]; items: Record<string, string[]> }
const NAV_ORDER_KEY = 'wlyl_sa_nav_order'
const NAV_RECENT_KEY = 'wlyl_sa_nav_recent'
const NAV_RECENT_MAX = 3

// Saved order first (in saved sequence); anything new or unsaved keeps its default position at the end.
function applyOrder<T>(defaults: T[], saved: string[] | undefined, keyOf: (t: T) => string): T[] {
  if (!saved || saved.length === 0) return defaults
  const rank = (t: T) => { const i = saved.indexOf(keyOf(t)); return i === -1 ? saved.length + defaults.indexOf(t) : i }
  return [...defaults].sort((a, b) => rank(a) - rank(b))
}

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(key) : null
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch { return fallback }
}

function writeStored(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage unavailable */ }
}

function MoveButtons({ label, testId, canUp, canDown, onMove }: {
  label: string
  testId: string
  canUp: boolean
  canDown: boolean
  onMove: (dir: -1 | 1) => void
}) {
  const cls = 'w-7 h-7 flex items-center justify-center rounded text-foreground hover:bg-border disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-primary'
  return (
    <span className="flex flex-shrink-0">
      <button type="button" className={cls} disabled={!canUp} onClick={() => onMove(-1)} aria-label={`Move ${label} up`} data-testid={`${testId}-up`}>
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 15l7-7 7 7" /></svg>
      </button>
      <button type="button" className={cls} disabled={!canDown} onClick={() => onMove(1)} aria-label={`Move ${label} down`} data-testid={`${testId}-down`}>
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg>
      </button>
    </span>
  )
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'overview',
    label: 'Overview',
    tier: ['basic', 'standard', 'premium'],
    icon: (<LayoutDashboard className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'attendance',
    label: 'Attendance',
    tier: ['basic', 'standard', 'premium'],
    icon: (<ClipboardCheck className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'timetable',
    label: 'Timetable',
    tier: ['basic', 'standard', 'premium'],
    icon: (<CalendarClock className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'academic-calendar',
    label: 'Academic Calendar',
    tier: ['basic', 'standard', 'premium'],
    icon: (<CalendarDays className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'class-management',
    label: 'Class Management',
    tier: ['basic', 'standard', 'premium'],
    icon: (<School className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'staff',
    label: 'Staff Management',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Users className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'curriculum',
    label: 'Syllabus Customizer',
    tier: ['basic', 'standard', 'premium'],
    icon: (<SlidersHorizontal className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'library',
    label: 'Digital Library',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Library className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'syllabus-tracking',
    label: 'Syllabus Tracking',
    tier: ['basic', 'standard', 'premium'],
    icon: (<ListChecks className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'daily-quiz',
    label: 'Daily Quiz',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Brain className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'exam-schedule',
    label: 'Exam Schedule',
    tier: ['basic', 'standard', 'premium'],
    icon: (<NotebookPen className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'students',
    label: 'Student Management',
    tier: ['basic', 'standard', 'premium'],
    icon: (<GraduationCap className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'announcements',
    label: 'Announcements',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Megaphone className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    tier: ['basic', 'standard', 'premium'],
    icon: (<MessageCircle className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'teacher-chat',
    label: 'Teacher Chat',
    tier: ['basic', 'standard', 'premium'],
    icon: (<MessagesSquare className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'rewards',
    label: 'Rewards delivery',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Gift className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'student-sessions',
    label: 'Student sessions',
    tier: ['basic', 'standard', 'premium'],
    icon: (<HeartHandshake className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'bus-tracking',
    label: 'Bus tracking',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Bus className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'feedback-management',
    label: 'Feedback',
    tier: ['basic', 'standard', 'premium'],
    icon: (<MessageSquareText className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'export',
    label: 'Export Data',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Download className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'settings',
    label: 'School Profile',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Building2 className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'fee-management',
    label: 'Fee Management',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Wallet className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'expenses',
    label: 'Expenses',
    tier: ['basic', 'standard', 'premium'],
    icon: (<Receipt className="w-4 h-4" aria-hidden="true" />),
  },
  {
    key: 'year-rollover',
    label: 'Year Rollover',
    tier: ['basic', 'standard', 'premium'],
    icon: (<RefreshCcw className="w-4 h-4" aria-hidden="true" />),
  },
  {
    // Not a plan feature: always on for school admin + principal (see canSeeTraffic).
    key: 'traffic',
    label: 'Traffic',
    icon: (<LineChart className="w-4 h-4" aria-hidden="true" />),
  },
  {
    // Not a plan feature: the school's audit trail, for roles with the 'audit' permission (#624).
    key: 'activity',
    label: 'Activity log',
    icon: (<History className="w-4 h-4" aria-hidden="true" />),
  },
  {
    // Not a plan feature: help is always on, for every staff role.
    key: 'help',
    label: 'WLYL Help',
    icon: (<LifeBuoy className="w-4 h-4" aria-hidden="true" />),
  },
]


function SchoolAdmin() {
  const router = useRouter()
  const [selectedSchool, setSelectedSchool] = useState<School | null>(null)
  const [academicYear, setAcademicYear] = useState('')
  const [tier, setTier] = useState<Tier>('none')
  const [enabledFeatures, setEnabledFeatures] = useState<Set<string>>(new Set())
  // Sidebar section nav lives in the URL's `tab` param — real navigation, so
  // the browser/phone Back button moves through the portal's own screens.
  const { current: requestedNav, navigate: navigateSection, reset: resetSection } = useSectionNav<string>('overview')
  const [visited, setVisited] = useState<Set<string>>(new Set([requestedNav]))
  // Onboarding panels mount on first open of their sub-tab (then stay mounted to keep form state).
  const [onboardOpened, setOnboardOpened] = useState<{ staff: boolean; students: boolean }>({ staff: false, students: true })
  // The student list likewise mounts (and fetches) on first open of its sub-tab, since Onboard Students is the default.
  const [studentListOpened, setStudentListOpened] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { counts: navCounts, latest: navLatest } = useNavNotifications('admin')
  const [navQuery, setNavQuery] = useState('')
  // Sidebar only renders after the school loads client-side, so reading storage here is hydration-safe
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => {
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem('wlyl_sa_nav_collapsed') : null
      return new Set(raw ? (JSON.parse(raw) as string[]) : [])
    } catch { return new Set() }
  })
  const toggleSection = (label: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label); else next.add(label)
      try { localStorage.setItem('wlyl_sa_nav_collapsed', JSON.stringify([...next])) } catch { /* ignore */ }
      return next
    })
  }

  const [arranging, setArranging] = useState(false)
  const [launcherOpen, setLauncherOpen] = useState(false)
  const [navOrder, setNavOrder] = useState<NavOrder>(() => {
    const saved = readStored<NavOrder>(NAV_ORDER_KEY, { sections: [], items: {} })
    // 'MANAGEMENT' section was renamed 'MONEY MANAGEMENT' — carry any saved order over
    const items = { ...saved.items }
    if (items['MANAGEMENT']) { items['MONEY MANAGEMENT'] = items['MANAGEMENT']; delete items['MANAGEMENT'] }
    return { sections: saved.sections.map(l => (l === 'MANAGEMENT' ? 'MONEY MANAGEMENT' : l)), items }
  })
  const [recentNav, setRecentNav] = useState<string[]>(() => readStored<string[]>(NAV_RECENT_KEY, []))
  const saveNavOrder = (next: NavOrder) => { setNavOrder(next); writeStored(NAV_ORDER_KEY, next) }
  const resetNavOrder = () => saveNavOrder({ sections: [], items: {} })
  const moveInList = (list: string[], key: string, dir: -1 | 1) => {
    const i = list.indexOf(key), j = i + dir
    if (i < 0 || j < 0 || j >= list.length) return list
    const next = [...list]; [next[i], next[j]] = [next[j], next[i]]
    return next
  }
  // Drag-and-drop reordering (arrange mode). `scope` is '' for sections, the section label for items,
  // so an item can only be dropped inside its own section.
  const [dragging, setDragging] = useState<{ scope: string; key: string } | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const dropBefore = (list: string[], from: string, to: string) => {
    if (from === to || !list.includes(from) || !list.includes(to)) return list
    const next = list.filter(k => k !== from)
    next.splice(list.indexOf(to), 0, from)
    return next
  }
  const dragProps = (scope: string, key: string, onDropOn: (from: string) => void) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      setDragging({ scope, key })
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', key) // Firefox needs data set to start a drag
    },
    onDragOver: (e: React.DragEvent) => {
      if (dragging && dragging.scope === scope) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOver(key) }
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      if (dragging && dragging.scope === scope) onDropOn(dragging.key)
      setDragging(null); setDragOver(null)
    },
    onDragEnd: () => { setDragging(null); setDragOver(null) },
  })
  const dropClass = (scope: string, key: string) =>
    dragging?.scope === scope && dragging.key === key ? 'opacity-40'
      : dragging?.scope === scope && dragOver === key ? 'ring-2 ring-primary ring-offset-1 ring-offset-canvas' : ''
  const moveSection = (visible: string[], label: string, dir: -1 | 1) =>
    saveNavOrder({ ...navOrder, sections: moveInList(visible, label, dir) })
  const moveItem = (sectionLabel: string, visible: string[], key: string, dir: -1 | 1) =>
    saveNavOrder({ ...navOrder, items: { ...navOrder.items, [sectionLabel]: moveInList(visible, key, dir) } })

  const [myRole, setMyRole] = useState<string>('school_admin')
  // What this staff member may do, from lib/school/roles.ts via /api/auth/me — the same table the server checks.
  const [myPermissions, setMyPermissions] = useState<string[]>([])
  const mayDo = (p: SchoolPermission) => myPermissions.includes(p)
  const [loading, setLoading] = useState(true)
  // The account could not be loaded. Not the same as signed out (401) or a removed account (404), which go to the sign-in page.
  const [startError, setStartError] = useState<unknown>(null)
  const [error, setError] = useState('')
  const [staffSubTab, setStaffSubTab] = useState<'directory' | 'onboard'>('directory')
  const [studentsSubTab, setStudentsSubTab] = useState<'list' | 'onboard'>('onboard')
  const [staffRefreshKey, setStaffRefreshKey] = useState(0)
  const [studentRefreshKey, setStudentRefreshKey] = useState(0)

  const requestedFeatureKey = PORTAL_NAV_KEY_ALIASES[requestedNav] ?? requestedNav
  const requestedFeature = ALL_FEATURES.find(feature => feature.key === requestedFeatureKey)
  const canSeeTraffic = mayDo('traffic')
  const requestedAllowed = requestedNav === 'profile'
    ? !mayDo('settings')
    : requestedNav === 'help' ? true
    : requestedNav === 'traffic' ? canSeeTraffic
    : requestedNav === 'activity' ? mayDo('audit')
    : !schoolNavAllowed(myPermissions, requestedNav) ? false
    : enabledFeatures.has(requestedFeatureKey) && (!requestedFeature || requestedFeature.portals.includes('school-admin'))
  const fallbackNav = NAV_ITEMS.find(item => {
    const key = PORTAL_NAV_KEY_ALIASES[item.key] ?? item.key
    const feature = ALL_FEATURES.find(candidate => candidate.key === key)
    return enabledFeatures.has(key) && (!feature || feature.portals.includes('school-admin')) && schoolNavAllowed(myPermissions, item.key)
  })?.key ?? 'overview'
  const activeNav = loading || tier === 'none' || requestedAllowed ? requestedNav : fallbackNav

  useEffect(() => {
    // Persist already-opened lazy modules so tab state survives portal navigation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisited(prev => (prev.has(activeNav) ? prev : new Set([...prev, activeNav])))
  }, [activeNav])
  useEffect(() => {
    if (!loading && tier !== 'none' && activeNav !== requestedNav) resetSection(activeNav)
  }, [activeNav, loading, requestedNav, resetSection, tier])

  const trackOpen = useFeatureTracking('school-admin')

  // `subTab` lets a caller land directly on a specific sub-tab (e.g. Class
  // Management's "Add Student" jumping straight to Students > Onboard
  // instead of the default sub-tab) — optional, existing callers that only
  // pass `key` keep the previous always-reset-to-default behavior.
  const navigateTo = useCallback((key: string, subTab?: string) => {
    setSidebarOpen(false)
    if (key === 'staff') setStaffSubTab((subTab as 'directory' | 'onboard') || 'directory')
    if (key === 'students') setStudentsSubTab((subTab as 'list' | 'onboard') || 'onboard')
    navigateSection(key)
    trackOpen(key)
    if (key !== 'overview' && key !== 'profile') {
      setRecentNav(prev => {
        const next = [key, ...prev.filter(k => k !== key)].slice(0, NAV_RECENT_MAX + 1)
        writeStored(NAV_RECENT_KEY, next)
        return next
      })
    }
  }, [navigateSection, trackOpen])

  useUsageHeartbeat()

  async function handleLogout() {
    const usageSessionId = getUsageSessionId()
    await unregisterPushDevice()
    const res = await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usageSessionId }),
    })
    if (!res.ok) { toast.error('You are still signed in. Please check your internet and sign out again.'); return }
    clearUsageSessionId()
    router.replace('/login')
  }

  useEffect(() => {
    async function init() {
      try {
        const meRes = await fetch('/api/auth/me')
        if (meRes.status === 401 || meRes.status === 404) { router.replace('/login?role=school'); return }
        const me = await readJson(meRes)
        if (!isSchoolRole(me.role) || !me.school_id) { router.replace('/login?role=school'); return }
        setMyRole(me.role)
        setMyPermissions(Array.isArray(me.permissions) ? me.permissions : [])

        // School and subscription both depend only on me.school_id, not on each
        // other — fire them together so the dashboard waits one round-trip
        // instead of two. allSettled (not all) so one failing fetch doesn't
        // reject the other's handling: the school fetch still falls back below
        // and the subscription still degrades to tier 'none'.
        const [schoolSettled, subSettled] = await Promise.allSettled([
          fetch(`/api/schools/${me.school_id}`),
          fetch(`/api/schools/${me.school_id}/subscription`),
        ])

        if (schoolSettled.status === 'rejected') throw schoolSettled.reason
        const schoolRes = schoolSettled.value
        const school = schoolRes.ok
          ? await schoolRes.json()
          : { id: me.school_id, name: me.school_name, type: '', city: '', country: '', status: 'active' }
        setSelectedSchool(school)

        // Ambient "which year am I looking at" badge — every feature already
        // scopes its own data to the active academic year server-side, but
        // used to give no visible signal when that year is wrong (silently
        // empty screens). One fetch here, shown once in the header, covers
        // every tab instead of adding it to each one individually.
        fetch(`/api/academic-year/current?school_id=${school.id}`)
          .then(r => r.ok ? r.json() : null)
          .then(d => { if (d?.label) setAcademicYear(d.label) })
          .catch(() => {})

        // Load subscription + features before showing UI — prevents "No Plan Assigned" flash
        // A failed check is not "no plan": it goes to the retry screen, never to "No Plan Assigned".
        {
          if (subSettled.status === 'rejected') throw subSettled.reason
          const subData = await readJson(subSettled.value)
          const t: Tier = subData.tier || 'none'
          setTier(t)
          if (t !== 'none') {
            const featRes = await fetch(`/api/school/enabled-features?school_id=${school.id}&portal=school-admin`, { cache: 'no-store' })
            const fd = await readJson(featRes)
            setEnabledFeatures(new Set(fd.enabled || []))
          } else setEnabledFeatures(new Set())
        }
      } catch (e) {
        setStartError(e)
      } finally {
        setLoading(false)
      }
    }
    init()
  }, [router])

  // Staff without the Settings permission get a Profile page in its place.
  const isStaffAccount = !mayDo('settings')

  // Only show nav items that are enabled in platform feature config for this tier
  // Staff accounts (principal/vice_principal) don't see Settings — they get a Profile page instead.
  // Syllabus Tracking isn't its own togglable feature — it's not a separate
  // thing a plan can include/exclude on its own, it's just the reporting view
  // over whatever a school already subscribed to via Syllabus Customizer. It
  // rides on 'curriculum's enablement instead of a 'syllabus-tracking' key
  // (which was never in ALL_FEATURES / plan_features, so checking it directly
  // here would have made this tab permanently invisible to every school).
  // A feature can be entitled without belonging in School Admin's own sidebar
  // at all — e.g. a student/parent-only feature whose ALL_FEATURES entry
  // doesn't list 'school-admin' in `portals`. Items with no ALL_FEATURES
  // entry (legacy keys not yet migrated into the catalog) default to visible
  // so nothing existing silently disappears.
  const isSchoolAdminScoped = (key: string) => {
    if (key === 'traffic') return canSeeTraffic
    if (key === 'activity') return mayDo('audit')
    const featureKey = PORTAL_NAV_KEY_ALIASES[key] ?? key
    const feature = ALL_FEATURES.find(f => f.key === featureKey)
    return !feature || feature.portals.includes('school-admin')
  }

  const navEnabled = (key: string) => key === 'traffic' || key === 'activity' || key === 'help' || enabledFeatures.has(PORTAL_NAV_KEY_ALIASES[key] ?? key)

  const enabledNavItems = NAV_ITEMS.filter(item =>
    tier !== 'none' &&
    navEnabled(item.key) &&
    isSchoolAdminScoped(item.key) &&
    !(isStaffAccount && item.key === 'settings') &&
    // Children's chats are for the school admin and principal only.
    !(item.key === 'teacher-chat' && !mayDo('children.chats')) &&
    // Each role sees only the areas it works in (lib/school/roles.ts); the server enforces the same table.
    schoolNavAllowed(myPermissions, item.key)
  )

  // Same grouping and saved order as the sidebar, flattened for the "All features" window.
  const launcherSections: LauncherSection[] = applyOrder(
    NAV_SECTIONS.filter(sec => sec.keys.some(k => enabledNavItems.some(i => i.key === k))),
    navOrder.sections,
    sec => sec.label,
  ).map(sec => ({
    label: sec.label,
    icon: sec.icon,
    items: applyOrder(sec.keys.filter(k => enabledNavItems.some(i => i.key === k)), navOrder.items[sec.label], k => k)
      .map(k => enabledNavItems.find(i => i.key === k))
      .filter((i): i is NavItem => i !== undefined),
  }))
  const sectionedKeys = NAV_SECTIONS.flatMap(s => s.keys)
  const strayItems = enabledNavItems.filter(i => !sectionedKeys.includes(i.key))
  if (strayItems.length > 0) launcherSections.push({ label: 'MORE', icon: <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />, items: strayItems })
  const totalUnread = enabledNavItems.reduce((n, i) => n + (navCounts[i.key] ?? 0), 0)

  if (loading) return <FullPageLoader portal="school-admin" sub="Setting up your school workspace…" />
  if (startError) return <ErrorScreen error={startError} onRetry={() => window.location.reload()} />

  return (
    <MotionConfig reducedMotion="user">
    <div className="portal-root" data-portal="school-admin">
      <a href="#portal-main" className="portal-skip-link">Skip to content</a>
      {/* Top bar */}
      <header className="portal-topbar">
        <div className="flex min-w-0 items-center gap-3">
          <motion.button whileTap={{ scale: 0.98 }} onClick={() => setSidebarOpen(o => !o)} aria-label="Open school navigation" aria-controls="portal-navigation" aria-expanded={sidebarOpen} className="portal-icon-button lg:hidden">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
          </motion.button>
          <Link href="/" className="portal-icon-button hidden sm:inline-flex" aria-label="Home" title="Home"><Home className="h-[18px] w-[18px]" aria-hidden="true" /></Link>

          {/* School name */}
          {selectedSchool && (
            <div className="min-w-0 text-sm font-semibold text-foreground">
              <span className="block truncate">{selectedSchool.name}</span>
            </div>
          )}

          {/* Active academic year — ambient, visible on every tab */}
          {academicYear && (
            <span
              data-testid="academic-year-badge"
              title="Active academic year — all data on this screen is scoped to this year"
              className="wl-topchip max-xl:hidden"
            >
              {academicYear}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {tier !== 'none' && (
            <span className="wl-topchip capitalize max-xl:hidden">
              {tier} plan
            </span>
          )}
          {selectedSchool && (
            <>
              <NotificationBell schoolId={selectedSchool.id} onNavigate={navigateSection} />
              <CommandBar schoolId={selectedSchool.id} onNavigate={navigateTo} />
            </>
          )}
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => { const e = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }); window.dispatchEvent(e) }}
            className="wl-topchip min-w-44 cursor-text !min-h-9 max-md:hidden"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <span className="flex-1 text-left">Search</span>
            <kbd className="rounded border border-border bg-muted px-1.5 font-mono text-[11px]">Ctrl K</kbd>
          </motion.button>
          <span className="wl-topchip max-xl:hidden">
            {schoolRoleLabel(myRole)}
          </span>
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            onClick={handleLogout}
            className="min-h-10 rounded-[11px] px-3 text-sm font-medium text-gray-600 transition-colors hover:bg-destructive-soft hover:text-destructive">
            Logout
          </motion.button>
        </div>
      </header>

      {error && (
        <div className="bg-red-50 border-b border-red-200 text-red-700 px-6 py-3 text-sm flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Dismiss error" className="portal-icon-button text-red-700 ml-4">✕</button>
        </div>
      )}

      {!selectedSchool ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <p className="text-muted-foreground text-lg">No active schools available.</p>
            <p className="text-gray-300 text-sm mt-2">Go to Platform Admin to create and activate a school first.</p>
            <Link href="/platform-admin" className="inline-block mt-4 bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium">
              Go to Platform Admin
            </Link>
          </div>
        </div>
      ) : (
        <div className="portal-body">
          {/* Sidebar */}
          <PortalSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} label="School navigation" portal="school-admin">
            {/* School branding */}
            <div className="portal-identity">
              <div className="flex items-center gap-3">
                {selectedSchool.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={selectedSchool.logo_url}
                    alt={selectedSchool.name}
                    className="h-9 w-9 flex-shrink-0 rounded-[11px] border border-border bg-white object-cover"
                  />
                ) : (
                  <WlylTile />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground leading-tight truncate" title={selectedSchool.name}>{selectedSchool.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{[selectedSchool.city, selectedSchool.country].filter(Boolean).join(', ') || selectedSchool.type || 'School'}</p>
                </div>
              </div>
            </div>

            {/* Nav */}
            <nav className="flex-1 min-h-0 px-3 py-3 overflow-y-auto overflow-x-hidden" aria-label="School sections">
              {tier === 'none' ? (
                <div className="px-4 py-4">
                  <div className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                    </svg>
                    <div>
                      <p className="text-xs text-foreground font-medium">No plan assigned</p>
                      <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">Contact WLYL Admin to activate a plan for your school.</p>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* All-features window: every icon + name, grouped by section, one click to open */}
                  <div className="px-1 pt-1 pb-2">
                    <FeatureLauncherButton label="All features" unread={totalUnread} onClick={() => setLauncherOpen(true)} />
                    <FeatureLauncher
                      open={launcherOpen}
                      onOpenChange={setLauncherOpen}
                      sections={launcherSections}
                      activeNav={activeNav}
                      counts={navCounts}
                      latest={navLatest}
                      onSelect={navigateTo}
                    />
                  </div>
                  <div className="px-1 pb-2">
                    <input
                      type="search"
                      value={navQuery}
                      onChange={e => setNavQuery(e.target.value)}
                      placeholder="Search menu…"
                      aria-label="Search menu"
                      data-testid="nav-search"
                      className="w-full h-9 px-3 rounded-lg border border-border bg-white text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary"
                    />
                  </div>
                  {navQuery.trim() && !enabledNavItems.some(i => i.label.toLowerCase().includes(navQuery.trim().toLowerCase())) && (
                    <p className="px-3 py-2 text-xs text-muted-foreground" data-testid="nav-search-empty">No menu items match “{navQuery.trim()}”.</p>
                  )}
                  {arranging && (
                    <p className="mx-1 mb-2 rounded-lg bg-primary-soft px-3 py-2 text-xs text-primary-strong" data-testid="nav-arrange-hint">
                      Drag sections or items to reorder them, or use the arrows. Tap <strong>Done</strong> when finished.
                    </p>
                  )}
                  {!navQuery.trim() && !arranging && (() => {
                    const recent = recentNav
                      .filter(k => k !== activeNav)
                      .map(k => enabledNavItems.find(i => i.key === k))
                      .filter((i): i is NavItem => i !== undefined)
                      .slice(0, NAV_RECENT_MAX)
                    if (recent.length === 0) return null
                    return (
                      <div className="px-1 pb-1" data-testid="nav-recent">
                        <p className="portal-nav-label !pt-1">Recent</p>
                        <div className="flex flex-wrap gap-1.5 px-2">
                          {recent.map(item => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => navigateTo(item.key)}
                              data-testid={`nav-recent-${item.key}`}
                              className="px-2 py-0.5 rounded-full border border-border bg-white text-xs text-foreground hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-primary"
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  })()}
                  {(() => {
                    const q = navQuery.trim().toLowerCase()
                    const visibleSections = applyOrder(
                      NAV_SECTIONS.filter(sec => sec.keys.some(k => enabledNavItems.some(i => i.key === k))),
                      navOrder.sections,
                      sec => sec.label,
                    )
                    const visibleLabels = visibleSections.map(sec => sec.label)
                    return visibleSections.map((section, sIdx) => {
                      const orderedKeys = applyOrder(
                        section.keys.filter(k => enabledNavItems.some(i => i.key === k)),
                        navOrder.items[section.label],
                        k => k,
                      )
                      const sectionEnabled = orderedKeys
                        .map(key => enabledNavItems.find(i => i.key === key))
                        .filter((i): i is NavItem => i !== undefined)
                        .filter(i => !q || i.label.toLowerCase().includes(q))
                      if (sectionEnabled.length === 0) return null
                      // A section with one item (Overview) needs no collapsible header.
                      const solo = section.keys.length === 1 && !arranging
                      const collapsed = !solo && !q && !arranging && collapsedSections.has(section.label)
                      // A collapsed section never hides what needs attention: the open page and any
                      // item with unread updates stay listed under the header; the rest fold away.
                      const shownItems = collapsed
                        ? sectionEnabled.filter(i => activeNav === i.key || (navCounts[i.key] ?? 0) > 0)
                        : sectionEnabled
                      const hiddenCount = sectionEnabled.length - shownItems.length
                      const hue = hueForSection()
                      const sectionUnread = sectionEnabled.reduce((n, i) => n + (navCounts[i.key] ?? 0), 0)
                      return (
                        <div key={section.label} className={solo ? 'mb-2 mt-3' : 'mb-2'}>
                          {!solo && (
                            <div
                              className={`flex items-center rounded-xl ${arranging ? `cursor-grab active:cursor-grabbing ${dropClass('', section.label)}` : ''}`}
                              data-testid={arranging ? `nav-drag-section-${section.label.toLowerCase()}` : undefined}
                              {...(arranging ? dragProps('', section.label, from => saveNavOrder({ ...navOrder, sections: dropBefore(visibleLabels, from, section.label) })) : {})}
                            >
                              {arranging && <GripVertical className="h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden="true" />}
                              <button
                                type="button"
                                onClick={() => toggleSection(section.label)}
                                aria-expanded={!collapsed}
                                data-testid={`nav-section-${section.label.toLowerCase()}`}
                                title={collapsed && hiddenCount > 0 ? `Show ${hiddenCount} more` : undefined}
                                className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3 py-1.5 text-left transition-colors hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                <span className="flex w-5 flex-shrink-0 items-center justify-center text-muted-foreground">
                                  {section.icon}
                                </span>
                                <span className={`min-w-0 flex-1 truncate text-xs font-semibold ${hue.head}`}>{section.shortLabel ?? section.label}</span>
                                {collapsed && sectionUnread > 0 && <NavBadge navKey={`section-${section.label.toLowerCase()}`} count={sectionUnread} className="!ml-0" />}
                                {collapsed && hiddenCount > 0 && (
                                  <span data-testid={`nav-section-hidden-${section.label.toLowerCase()}`} aria-label={`${hiddenCount} more items`} className="flex-shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
                                    +{hiddenCount}
                                  </span>
                                )}
                                <ChevronDown className={`h-3.5 w-3.5 flex-shrink-0 text-muted-foreground transition-transform ${collapsed ? '-rotate-90' : ''}`} aria-hidden="true" />
                              </button>
                              {arranging && (
                                <span className="flex pl-1">
                                  <MoveButtons
                                    label={`${section.label} section`}
                                    testId={`nav-move-section-${section.label.toLowerCase()}`}
                                    canUp={sIdx > 0}
                                    canDown={sIdx < visibleLabels.length - 1}
                                    onMove={dir => moveSection(visibleLabels, section.label, dir)}
                                  />
                                </span>
                              )}
                            </div>
                          )}
                          {shownItems.map((item, iIdx) => {
                            const isActive = activeNav === item.key
                            if (arranging) {
                              return (
                                <div
                                  key={item.key}
                                  className={`portal-nav-item !min-h-9 !gap-2 !rounded-lg !px-2 !py-1 cursor-grab active:cursor-grabbing ${dropClass(section.label, item.key)}`}
                                  data-testid={`nav-arrange-${item.key}`}
                                  {...dragProps(section.label, item.key, from => saveNavOrder({ ...navOrder, items: { ...navOrder.items, [section.label]: dropBefore(orderedKeys, from, item.key) } }))}
                                >
                                  <GripVertical className="!h-4 !w-4 text-muted-foreground" aria-hidden="true" />
                                  <span className="relative flex-shrink-0">{item.icon}</span>
                                  <span className="relative truncate flex-1">{item.label}</span>
                                  <MoveButtons
                                    label={item.label}
                                    testId={`nav-move-${item.key}`}
                                    canUp={iIdx > 0}
                                    canDown={iIdx < sectionEnabled.length - 1}
                                    onMove={dir => moveItem(section.label, orderedKeys, item.key, dir)}
                                  />
                                </div>
                              )
                            }
                            return (
                              <motion.button
                                key={item.key}
                                onClick={() => navigateTo(item.key)}
                                data-testid={`nav-${item.key}`}
                                title={item.label}
                                whileTap={{ scale: 0.98 }}
                                className="portal-nav-item group !min-h-9 !py-1"
                                aria-current={isActive ? 'page' : undefined}
                              >
                                <span className="flex w-5 flex-shrink-0 items-center justify-center">
                                  {item.icon}
                                </span>
                                <span className="relative truncate">{item.label}</span>
                                <NavBadge count={navCounts[item.key]} navKey={item.key}  />
                              </motion.button>
                            )
                          })}
                        </div>
                      )
                    })
                  })()}

                  {/* Items with no section mapping */}
                  {(() => {
                    const allSectioned = NAV_SECTIONS.flatMap(s => s.keys)
                    const unsectioned = enabledNavItems.filter(i => !allSectioned.includes(i.key))
                    if (unsectioned.length === 0) return null
                    return (
                      <div className="mb-1">
                        <p className="portal-nav-label">MORE</p>
                        {unsectioned.map(item => {
                          const isActive = activeNav === item.key
                          return (
                            <motion.button
                              key={item.key}
                              onClick={() => navigateTo(item.key)}
                              data-testid={`nav-${item.key}`}
                              title={item.label}
                              whileTap={{ scale: 0.98 }}
                              className="portal-nav-item"
                              aria-current={isActive ? 'page' : undefined}
                            >

                              <span className="relative">{item.icon}</span>
                              <span className="relative truncate">{item.label}</span>
                            <NavBadge count={navCounts[item.key]} navKey={item.key} />
                            </motion.button>
                          )
                        })}
                      </div>
                    )
                  })()}

                  {/* Locked features */}
                  {NAV_ITEMS.filter(item => isSchoolAdminScoped(item.key) && !navEnabled(item.key)).length > 0 && (
                    <div className="mt-4 pt-4 border-t border-border">
                      <p className="portal-nav-label">Upgrade to Unlock</p>
                      {NAV_ITEMS.filter(item => isSchoolAdminScoped(item.key) && !navEnabled(item.key)).map(item => (
                        <div key={item.key} className="flex items-center gap-3 px-3 py-2 text-sm text-muted-foreground select-none">
                          <svg className="w-4 h-4 flex-shrink-0 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                          </svg>
                          <span className="truncate text-[13px]">{item.label}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Menu customisation lives at the very bottom — it's a rare, secondary action */}
                  <div className="mt-3 px-2 pt-3 pb-1 flex items-center gap-3 border-t border-border">
                    <button
                      type="button"
                      onClick={() => setArranging(a => !a)}
                      data-testid="nav-arrange-toggle"
                      aria-pressed={arranging}
                      className="text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary rounded"
                    >
                      {arranging ? 'Done' : 'Arrange menu'}
                    </button>
                    {arranging && (
                      <button
                        type="button"
                        onClick={resetNavOrder}
                        data-testid="nav-arrange-reset"
                        className="text-xs text-muted-foreground hover:underline focus-visible:outline-2 focus-visible:outline-primary rounded"
                      >
                        Reset order
                      </button>
                    )}
                  </div>
                </>
              )}
            </nav>

            {/* Sidebar footer */}
            <div className="portal-account">
              {isStaffAccount && (
                <motion.button
                  onClick={() => navigateTo('profile')}

                  whileTap={{ scale: 0.98 }}
                  className="portal-nav-item" aria-current={activeNav === 'profile' ? 'page' : undefined}
                >

                  <svg className="relative w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span className="relative">My Profile</span>
                </motion.button>
              )}
              <p className="text-xs text-muted-foreground pt-1">WLYL School Management</p>
            </div>
          </PortalSidebar>

          {/* Main content */}
          <main id="portal-main" tabIndex={-1} className="portal-main">
            {tier === 'none' ? (
              <div className="flex items-center justify-center h-full min-h-[400px]">
                <div className="text-center max-w-sm">
                  <div className="w-20 h-20 bg-amber-50 border-2 border-amber-200 rounded-full flex items-center justify-center mx-auto mb-5">
                    <svg className="w-10 h-10 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                    </svg>
                  </div>
                  <h3 className="text-lg font-semibold text-gray-800 mb-2">No Plan Assigned</h3>
                  <p className="text-muted-foreground text-sm mb-1">
                    Your school doesn&apos;t have an active plan yet.
                  </p>
                  <p className="text-muted-foreground text-sm mb-5">
                    Please contact <span className="font-semibold text-gray-600">WLYL Admin</span> to activate a plan and unlock all features.
                  </p>
                  <div className="bg-gray-50 border border-gray-200 rounded-md px-4 py-3 text-sm text-gray-500">
                    <a href="mailto:support@welearnyoulearn.com" className="text-primary hover:underline font-medium">support@welearnyoulearn.com</a>
                  </div>
                </div>
              </div>
            ) : (
              <FeaturesProvider value={enabledFeatures}>
                {visited.has('overview')         && <div hidden={activeNav !== 'overview'}><SectionBoundary><Overview schoolId={selectedSchool.id} onNavigate={navigateTo} /></SectionBoundary></div>}
                {visited.has('attendance')       && <div hidden={activeNav !== 'attendance'}><SectionBoundary><AttendanceDashboard schoolId={selectedSchool.id} onNavigate={navigateTo} /></SectionBoundary></div>}
                {visited.has('academic-calendar') && <div hidden={activeNav !== 'academic-calendar'}><SectionBoundary><AcademicCalendar schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {/* ── Staff Hub: Directory + Onboarding combined ── */}
                {visited.has('staff') && (
                  <div hidden={activeNav !== 'staff'}>
                    <div className="mb-5">
                      <h2 className="text-xl font-bold text-gray-900 mb-1">Staff</h2>
                      <div className="flex max-w-full gap-1 overflow-x-auto border-b border-border">
                        {([['directory', 'Staff Directory'], ['onboard', 'Onboard Staff']] as const).map(([key, label]) => (
                          <button key={key} onClick={() => { setStaffSubTab(key); if (key === 'onboard') setOnboardOpened(o => ({ ...o, staff: true })) }}
                            aria-pressed={staffSubTab === key} className={`min-h-11 whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors ${staffSubTab === key ? 'border-primary text-primary' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div hidden={staffSubTab !== 'directory'}><SectionBoundary><TeachersManagement schoolId={selectedSchool.id} refreshKey={staffRefreshKey} /></SectionBoundary></div>
                    <div hidden={staffSubTab !== 'onboard'}><SectionBoundary>{(onboardOpened.staff || staffSubTab === 'onboard') && <StaffOnboarding schoolId={selectedSchool.id} onRefresh={() => { setStaffRefreshKey(k => k + 1); setStaffSubTab('directory') }} />}</SectionBoundary></div>
                  </div>
                )}

                {/* ── Students Hub: List + Onboarding combined ── */}
                {visited.has('students') && (
                  <div hidden={activeNav !== 'students'}>
                    <div className="mb-5">
                      <h2 className="text-xl font-bold text-gray-900 mb-1">Student Management</h2>
                      <div className="flex max-w-full gap-1 overflow-x-auto border-b border-border">
                        {([['onboard', 'Onboard Students'], ['list', 'Student List']] as const).map(([key, label]) => (
                          <button key={key} onClick={() => { setStudentsSubTab(key); if (key === 'onboard') setOnboardOpened(o => ({ ...o, students: true })); else setStudentListOpened(true) }}
                            aria-pressed={studentsSubTab === key} className={`min-h-11 whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors ${studentsSubTab === key ? 'border-primary text-primary' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div hidden={studentsSubTab !== 'list'}><SectionBoundary>{(studentListOpened || studentsSubTab === 'list') && <StudentsManagement schoolId={selectedSchool.id} refreshKey={studentRefreshKey} />}</SectionBoundary></div>
                    <div hidden={studentsSubTab !== 'onboard'}><SectionBoundary>{(onboardOpened.students || studentsSubTab === 'onboard') && <StudentOnboarding schoolId={selectedSchool.id} onRefresh={() => { setStudentRefreshKey(k => k + 1); setStudentsSubTab('list') }} />}</SectionBoundary></div>
                  </div>
                )}

                {visited.has('class-management') && <div hidden={activeNav !== 'class-management'}><SectionBoundary><ClassManagement schoolId={selectedSchool.id} onNavigate={navigateTo} /></SectionBoundary></div>}
                {visited.has('curriculum')       && <div hidden={activeNav !== 'curriculum'}><SectionBoundary><CurriculumCustomizer schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {visited.has('library')          && <div hidden={activeNav !== 'library'}><SectionBoundary><DigitalLibrary apiUrl={`/api/school/library?school_id=${selectedSchool.id}`} /></SectionBoundary></div>}
                {visited.has('syllabus-tracking') && <div hidden={activeNav !== 'syllabus-tracking'}><SectionBoundary><AcademicAnalytics schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {visited.has('daily-quiz') && navEnabled('daily-quiz') && <div hidden={activeNav !== 'daily-quiz'}><SectionBoundary><SchoolDailyQuiz extra={navEnabled('student-doubts') ? <SchoolDoubts /> : null} /></SectionBoundary></div>}
                {visited.has('timetable') && navEnabled('timetable') && <div hidden={activeNav !== 'timetable'}><SectionBoundary><TimetableManagement schoolId={selectedSchool.id} canPublish={mayDo('portal')} /></SectionBoundary></div>}
                {visited.has('exam-schedule')    && <div hidden={activeNav !== 'exam-schedule'}><SectionBoundary><ExamSchedule schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {visited.has('teacher-chat') && navEnabled('teacher-chat') && mayDo('children.chats') && <div hidden={activeNav !== 'teacher-chat'}><SectionBoundary><SchoolTeacherChat active={activeNav === 'teacher-chat'} /></SectionBoundary></div>}
                {visited.has('announcements')    && <div hidden={activeNav !== 'announcements'}><SectionBoundary><AnnouncementBoard schoolId={selectedSchool.id} schoolName={selectedSchool.name} /></SectionBoundary></div>}
                {visited.has('rewards')          && <div hidden={activeNav !== 'rewards'}><SectionBoundary><RewardsDelivery /></SectionBoundary></div>}
                {visited.has('student-sessions') && <div hidden={activeNav !== 'student-sessions'}><SectionBoundary><StudentSessions /></SectionBoundary></div>}
                {visited.has('bus-tracking')     && <div hidden={activeNav !== 'bus-tracking'}><SectionBoundary><BusTracking /></SectionBoundary></div>}
                {visited.has('whatsapp')         && <div hidden={activeNav !== 'whatsapp'}><SectionBoundary><WhatsAppCredits /></SectionBoundary></div>}
                {visited.has('feedback-management') && <div hidden={activeNav !== 'feedback-management'}><SectionBoundary><FeedbackManagement schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {visited.has('export')           && <div hidden={activeNav !== 'export'}><SectionBoundary><ExportCenter schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {visited.has('settings')         && <div hidden={activeNav !== 'settings'}><SectionBoundary><SchoolSettings schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {visited.has('profile')          && <div hidden={activeNav !== 'profile'}><SectionBoundary><StaffProfile /></SectionBoundary></div>}
                {visited.has('fee-management')   && <div hidden={activeNav !== 'fee-management'}><SectionBoundary><FeeManagement schoolId={selectedSchool.id} schoolName={selectedSchool.name} schoolLogoUrl={selectedSchool.logo_url ?? null} schoolLogoAlign={selectedSchool.logo_align ?? 'center'} schoolHeaderBlocks={selectedSchool.receipt_header_blocks ?? []} onGoToYearRollover={() => navigateTo('year-rollover')} /></SectionBoundary></div>}
                {visited.has('expenses')         && <div hidden={activeNav !== 'expenses'}><SectionBoundary><ExpenseManagement schoolId={selectedSchool.id} /></SectionBoundary></div>}
                {visited.has('help')             && <div hidden={activeNav !== 'help'}><SectionBoundary><PortalHelp role="school-admin" /></SectionBoundary></div>}
                {visited.has('traffic')          && <div hidden={activeNav !== 'traffic'}><SectionBoundary><SchoolTraffic /></SectionBoundary></div>}
                {visited.has('activity') && mayDo('audit') && <div hidden={activeNav !== 'activity'}><SectionBoundary><SchoolActivity /></SectionBoundary></div>}
                {visited.has('year-rollover')    && <div hidden={activeNav !== 'year-rollover'}><SectionBoundary><YearRollover schoolId={selectedSchool.id} onGoToFeeYearEnd={() => navigateTo('fee-management')} /></SectionBoundary></div>}
              </FeaturesProvider>
            )}
          </main>
        </div>
      )}
    </div>
    </MotionConfig>
  )
}

export default function SchoolAdminPage() {
  return (
    <Suspense>
      <SchoolAdmin />
    </Suspense>
  )
}
