'use client'

import { useEffect, useRef, useState, Suspense } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { isCareerGrade } from '@/lib/careers/rules'
import NotificationBell from '../components/NotificationBell'
import { useNavNotifications, NavBadge } from '../components/navNotifications'
import { useUsageHeartbeat } from '@/lib/useUsageHeartbeat'
import { useFeatureTracking } from '@/lib/useFeatureTracking'
import { useSectionNav } from '@/lib/useSectionNav'
import { getUsageSessionId, clearUsageSessionId } from '@/lib/usageSession'
import { PORTAL_NAV_KEY_ALIASES } from '@/lib/features'
import PortalSidebar from '@/components/portal/PortalSidebar'
import FeatureLauncher, { type LauncherSection } from '@/components/portal/FeatureLauncher'
import StudentLauncherButton from '@/components/portal/StudentLauncherButton'
import { LogOut, Menu } from 'lucide-react'
import NoticeCenter from '@/components/announcements/NoticeCenter'
import AnnouncementPopup from '@/components/announcements/AnnouncementPopup'
import { useUnreadAnnouncements } from '@/components/announcements/useUnreadAnnouncements'
import { Skeleton } from '@/components/ui/skeleton'
import { Sticker, type StickerName } from './components/stickers'
import StudentDial from '@/components/dial/StudentDial'

// Always-loaded (landing tab, and small enough not to be worth its own chunk)
import StudentDashboard from './components/StudentDashboard'
import AttendanceCalendar from '../components/AttendanceCalendar'
import SchoolCalendarView from '../components/SchoolCalendarView'
import { useOutfitOwner } from './components/outfitStore'
import StudentProfile from './components/StudentProfile'
import Infi from './components/Infi'
import { CelebrationHost } from './components/celebrate'
import ScreenTimeGuard from './components/ScreenTimeGuard'
import { unregisterPushDevice } from '@/lib/pushClient'
import SectionBoundary from '@/components/SectionBoundary'
import { toast } from 'sonner'
import { readJson } from '@/lib/network/readJson'
import ErrorScreen from '@/components/ErrorScreen'

// Lazy-loaded — only downloaded when first opened
function ModuleSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-live="polite" aria-busy="true">
      <div className="flex items-center gap-3"><Infi mood="think" size={84} /><Sticker name="pencil" size="lg" tilt={-12} className="motion-safe:animate-bounce" /><p className="sb-hand text-xl">Getting this page ready…</p></div>
      <Skeleton className="h-12 w-64 rounded-full" />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        {[1,2,3].map(i => <Skeleton key={i} className="h-32 rounded-[22px]" />)}
      </div>
      <Skeleton className="h-64 rounded-[22px]" />
    </div>
  )
}

function StudentBootLoader() {
  return (
    <div data-student-ui="" role="status" aria-live="polite" aria-busy="true" className="grid min-h-dvh place-items-center px-6" style={{ background: 'var(--sb-canvas)' }}>
      <div className="sb-card flex flex-col items-center gap-3 px-10 py-9 text-center">
        <span className="infi-with-sticker"><Infi mood="wave" size={150} /><Sticker name="rocket" size="hero" tilt={12} className="motion-safe:animate-bounce" /></span>
        <p className="sb-display text-3xl">Opening your workspace</p>
        <p className="sb-hand">fetching your lessons, marks &amp; more…</p>
      </div>
    </div>
  )
}
// Turbopack requires inline object literals for next/dynamic options
const StudentMarks     = dynamic(() => import('./components/StudentMarks'),     { loading: () => <ModuleSkeleton /> })
const StudentSyllabus  = dynamic(() => import('./components/StudentSyllabus'),  { loading: () => <ModuleSkeleton /> })
const StudentTimetable  = dynamic(() => import('./components/StudentTimetable'), { loading: () => <ModuleSkeleton /> })
const DigitalLibrary    = dynamic(() => import('../components/library/DigitalLibrary'), { loading: () => <ModuleSkeleton /> })
const TutorSearchSwitch = dynamic(() => import('./components/TutorSearchSwitch'))
const StudentAiHub      = dynamic(() => import('./components/StudentAiHub'),     { loading: () => <ModuleSkeleton /> })
const StudentDailyQuiz  = dynamic(() => import('./components/StudentDailyQuiz'), { loading: () => <ModuleSkeleton /> })
const StudentClassCircle = dynamic(() => import('./components/StudentClassCircle'), { loading: () => <ModuleSkeleton /> })
const StudentWeeklyTest = dynamic(() => import('./components/StudentWeeklyTest'), { loading: () => <ModuleSkeleton /> })
const StudentNewspaper  = dynamic(() => import('./components/StudentNewspaper'),  { loading: () => <ModuleSkeleton /> })
const TeacherChat       = dynamic(() => import('@/components/teacherChat/TeacherChat'), { loading: () => <ModuleSkeleton /> })
const StudentSearch     = dynamic(() => import('./components/StudentSearch'),     { loading: () => <ModuleSkeleton /> })
const PortalHelp        = dynamic(() => import('@/app/components/help/PortalHelp'), { loading: () => <ModuleSkeleton /> })
const StudentGames      = dynamic(() => import('./components/StudentGames'),      { loading: () => <ModuleSkeleton /> })
const StudentRewards    = dynamic(() => import('./components/StudentRewards'),    { loading: () => <ModuleSkeleton /> })
const StudentCareers    = dynamic(() => import('./components/StudentCareers'),    { loading: () => <ModuleSkeleton /> })
const StressHelper      = dynamic(() => import('./components/StressHelper'),      { loading: () => <ModuleSkeleton /> })
const MoodCheckIn       = dynamic(() => import('./components/MoodCheckIn'),       { loading: () => <ModuleSkeleton /> })
const MySessions        = dynamic(() => import('./components/MySessions'),        { loading: () => <ModuleSkeleton /> })

type Student = {
  id: number; name: string; grade: string; section: string; roll_number: string
  email: string | null; phone: string | null; parent_name: string | null; parent_phone: string | null
  school_id: number; school_name: string; school_city?: string | null; school_logo_url?: string | null; date_of_birth?: string | null
}

type NavItem    = { key: string; label: string; sticker: StickerName; comingSoon?: boolean }
type NavSection = { label: string; items: NavItem[] }

const NAV_SECTIONS: NavSection[] = [
  {
    label: 'HOME',
    items: [
      { key: 'dashboard', label: 'Overview', sticker: 'house' },
      { key: 'daily-quiz', label: 'Daily quiz', sticker: 'brain' },
      { key: 'weekly-test', label: 'Weekly test', sticker: 'trophy' },
      { key: 'teacher-chat', label: 'Ask your teacher', sticker: 'speech-balloon' },
      { key: 'announcements', label: 'Announcements', sticker: 'megaphone' },
      { key: 'syllabus', label: 'Syllabus', sticker: 'graduation-cap' },
      { key: 'library', label: 'Digital library', sticker: 'open-book' },
    ],
  },
  {
    label: 'LEARNING',
    items: [
      { key: 'newspaper', label: 'Today’s newspaper', sticker: 'scroll' },
      { key: 'search', label: 'Search', sticker: 'magnifying-glass' },
      { key: 'games', label: 'Games', sticker: 'soccer-ball' },
      { key: 'rewards', label: 'Rewards shop', sticker: 'wrapped-gift' },
      { key: 'careers', label: 'My future', sticker: 'rocket' },
      { key: 'wellbeing', label: 'Wellbeing', sticker: 'seedling' },
      { key: 'my-sessions', label: 'Classes & sessions', sticker: 'laptop' },
      { key: 'class-circle', label: 'Class circle', sticker: 'party-popper' },
    ],
  },
  {
    label: 'ACADEMIC',
    items: [
      { key: 'my-marks', label: 'My marks', sticker: 'trophy' },
      { key: 'attendance', label: 'My attendance', sticker: 'clipboard' },
      { key: 'timetable', label: 'My timetable', sticker: 'spiral-calendar' },
      { key: 'calendar', label: 'School calendar', sticker: 'calendar' },
    ],
  },
  {
    label: 'ACCOUNT',
    items: [
      { key: 'profile', label: 'My profile', sticker: 'bust-in-silhouette' },
      { key: 'help', label: 'WLYL Help', sticker: 'light-bulb' },
    ],
  },
  {
    // Hidden entirely unless the school has been assigned AI Basic/AI Pro —
    // see isNavItemVisible('ai-hub') and the empty-section filter below.
    label: 'AI HUB',
    items: [
      { key: 'ai-hub', label: 'AI Hub', sticker: 'robot' },
    ],
  },
]

const NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap(s => s.items)

// Sticker for each section's chip in the "All features" window.
const SECTION_STICKERS: Record<string, StickerName> = {
  'HOME': 'house', 'LEARNING': 'party-popper', 'ACADEMIC': 'trophy', 'ACCOUNT': 'bust-in-silhouette', 'AI HUB': 'robot',
}

// Only nav keys that map to a plan-gated ALL_FEATURES entry get checked
// against enabledFeatures — everything else (dashboard, profile) has always
// been unconditionally available and stays that way. 'syllabus'/
// 'my-marks' resolves through PORTAL_NAV_KEY_ALIASES to its real
// ALL_FEATURES key ('exam-marks').
// 'attendance' has no dedicated nav item — it only gates the Dashboard's
// engagement-score ring, so isNavItemVisible('attendance') is read directly
// by StudentDashboard, not used for a sidebar entry.
const RESTRICTABLE_NAV_KEYS = new Set(['syllabus', 'library', 'my-marks', 'attendance', 'calendar', 'timetable', 'newspaper', 'announcements', 'rewards'])

const BOTTOM_NAV: { key: string; label: string; sticker: StickerName }[] = [
  { key: 'dashboard', label: 'Home', sticker: 'house' },
  { key: 'daily-quiz', label: 'Quiz', sticker: 'brain' },
  { key: 'my-marks', label: 'Marks', sticker: 'trophy' },
  { key: 'profile', label: 'Profile', sticker: 'bust-in-silhouette' },
]

function StudentPortal() {
  const router = useRouter()
  const [student,     setStudent]     = useState<Student | null>(null)
  useOutfitOwner(student?.id)
  const [classId,     setClassId]     = useState(0)
  const [academicYear, setAcademicYear] = useState('')
  // Sidebar section nav lives in the URL's `tab` param — real navigation, so
  // the browser/phone Back button moves through the portal's own screens.
  const { current: activeNav, navigate: navigateSection } = useSectionNav<string>('dashboard')
  const [visitedNav,  setVisitedNav]  = useState<Set<string>>(new Set([activeNav]))
  useEffect(() => {
    setVisitedNav(prev => (prev.has(activeNav) ? prev : new Set([...prev, activeNav])))
  }, [activeNav])
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { counts: baseNavCounts, latest: navLatest } = useNavNotifications('student')
  const unreadAnnouncements = useUnreadAnnouncements(student?.school_id)
  const navCounts: Record<string, number> = { ...baseNavCounts, announcements: unreadAnnouncements }
  const [launcherOpen, setLauncherOpen] = useState(false)
  const [loading,     setLoading]     = useState(true)
  // The account could not be loaded. Not the same as signed out (401) or a removed account (404), which go to the sign-in page.
  const [startError, setStartError] = useState<unknown>(null)
  const [enabledFeatures, setEnabledFeatures] = useState<Set<string> | null>(null)
  const [aiAccessTier, setAiAccessTier] = useState<'ai_basic' | 'ai_pro' | 'none' | null>(null)
  const logoutInFlight = useRef(false)
  // A question the AI Tutor failed on, shown as a search (#538). The ref says which screen is open when it fails.
  const [tutorQuestion, setTutorQuestion] = useState<{ query: string; id: number } | null>(null)
  const activeNavRef = useRef(activeNav)
  useEffect(() => { activeNavRef.current = activeNav }, [activeNav])
  // Search needs the school's feature AND a parent's consent, so it is hidden until both are confirmed.
  const [searchAllowed, setSearchAllowed] = useState(false)
  const searchEnabled = enabledFeatures?.has('student-search') ?? false
  useEffect(() => {
    if (!searchEnabled) return
    fetch('/api/student/search', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(data => setSearchAllowed(data?.allowed === true))
      .catch(() => setSearchAllowed(false))
  }, [searchEnabled])

  // Filters out nav items gated by a plan feature the school doesn't have
  // enabled for this portal — null (still loading) means "show everything"
  // so the sidebar doesn't flash empty before the fetch resolves. AI Hub is
  // the opposite: unlike plan features (which default open), an unset AI
  // Access tier means the school never opted in, so it stays hidden while
  // loading and only appears once confirmed as ai_basic/ai_pro.
  function isNavItemVisible(key: string) {
    if (key === 'ai-hub') return aiAccessTier === 'ai_basic' || aiAccessTier === 'ai_pro'
    // Off by default for every plan, so it stays hidden until the school is confirmed to have it.
    if (key === 'daily-quiz') return enabledFeatures?.has('daily-quiz') ?? false
    if (key === 'weekly-test') return enabledFeatures?.has('weekly-test') ?? false
    if (key === 'teacher-chat') return enabledFeatures?.has('teacher-chat') ?? false
    if (key === 'newspaper') return enabledFeatures?.has('daily-newspaper') ?? false
    if (key === 'games') return enabledFeatures?.has(PORTAL_NAV_KEY_ALIASES.games) ?? false
    if (key === 'search') return searchEnabled && searchAllowed
    if (key === 'rewards') return enabledFeatures?.has(PORTAL_NAV_KEY_ALIASES.rewards) ?? false
    // Class 8 to 10 only; the API checks the same.
    if (key === 'careers') return (enabledFeatures?.has('careers') ?? false) && isCareerGrade(student?.grade)
    // Wellbeing (#671): today's check-in and the stress helper in one place.
    if (key === 'wellbeing') return (enabledFeatures?.has('mood-checkin') || enabledFeatures?.has('stress-helper')) ?? false
    if (key === 'my-sessions') return !!enabledFeatures && (enabledFeatures.has('expert-sessions') || enabledFeatures.has('tuitions'))
    if (!RESTRICTABLE_NAV_KEYS.has(key)) return true
    // Fail closed: hidden until the school's plan confirms it, so a feature the plan leaves out never flashes.
    return enabledFeatures?.has(PORTAL_NAV_KEY_ALIASES[key] ?? key) ?? false
  }

  const trackOpen = useFeatureTracking('student')

  function navigateTo(key: string) {
    setSidebarOpen(false)
    navigateSection(key)
    trackOpen(key)
  }

  function searchInstead(query: string) {
    if (activeNavRef.current !== 'ai-hub') return // the student has moved on; don't pull them away
    setTutorQuestion({ query, id: Date.now() })
    navigateTo('search')
  }

  // Shared by the initial load and by the periodic revocation poll below —
  // both need identical "kicked out" behavior when the session is no longer
  // valid (either never was, or the school just disabled portal access).
  async function redirectToLogin(r: Response) {
    const data = await r.json().catch(() => null)
    const notice = data?.error === 'access_revoked' ? data.message : null
    router.replace(notice ? `/student/login?notice=${encodeURIComponent(notice)}` : '/student/login')
  }

  useEffect(() => {
    fetch('/api/student/auth/me')
      .then(async r => {
        if (r.status === 401 || r.status === 404) { await redirectToLogin(r); return }
        const data = await readJson(r)
        setStudent(data)
        fetch(`/api/school/enabled-features?school_id=${data.school_id}&portal=student`)
          .then(r => r.ok ? r.json() : null)
          .then(d => { if (d?.enabled) setEnabledFeatures(new Set<string>(d.enabled)) })
          .catch(() => {})
        fetch(`/api/schools/${data.school_id}/ai-access`)
          .then(r => r.ok ? r.json() : null)
          .then(d => setAiAccessTier((d?.tier as 'ai_basic' | 'ai_pro' | 'none') ?? 'none'))
          .catch(() => setAiAccessTier('none'))
        const classRes = await fetch(`/api/classes?school_id=${data.school_id}`).catch(() => null)
        if (classRes?.ok) {
          const classes = await classRes.json()
          const cls = (classes as { id: number; grade: string; section: string }[])
            .find(c => c.grade === data.grade && c.section === data.section)
          if (cls) setClassId(cls.id)
        }
        // Ambient "which year am I looking at" badge — one fetch, shown once
        // in the header, covers every tab (syllabus, marks, ...).
        fetch(`/api/academic-year/current?school_id=${data.school_id}`)
          .then(r => r.ok ? r.json() : null)
          .then(d => { if (d?.label) setAcademicYear(d.label) })
          .catch(() => {})
      })
      .catch(setStartError)
      .finally(() => setLoading(false))
  }, [router])

  // Catches a Student Portal Access toggle flipped off by the school while
  // this tab is already open and idle — otherwise the student wouldn't be
  // signed out until their next full page load. 60s matches the existing
  // usage heartbeat cadence; only runs once we actually have a student.
  useEffect(() => {
    if (!student) return
    const interval = setInterval(() => {
      fetch('/api/student/auth/me').then(r => { if (r.status === 401) redirectToLogin(r) }).catch(() => {})
    }, 60_000)
    return () => clearInterval(interval)
  }, [student]) // eslint-disable-line react-hooks/exhaustive-deps

  useUsageHeartbeat()

  async function handleLogout() {
    if (logoutInFlight.current) return
    logoutInFlight.current = true
    const usageSessionId = getUsageSessionId()
    await unregisterPushDevice()
    const res = await fetch('/api/student/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usageSessionId }),
    })
    if (!res.ok) { logoutInFlight.current = false; toast.error('You are still signed in. Please check your internet and sign out again.'); return }
    clearUsageSessionId()
    router.replace('/student/login')
  }

  if (loading) return <StudentBootLoader />
  if (startError) return <ErrorScreen error={startError} onRetry={() => window.location.reload()} />

  if (!student) return null

  const firstName   = student.name.split(' ')[0]
  const currentItem = NAV_ITEMS.find(i => i.key === activeNav)
  // Shown on the AI screen and the Search screen, to a student who has both.
  const switchScreen = (activeNav === 'ai-hub' || activeNav === 'search') && isNavItemVisible('ai-hub') && isNavItemVisible('search') ? activeNav : null

  // "All features" window: the same visible items as the sidebar, grouped the same way.
  const launcherSections: LauncherSection[] = NAV_SECTIONS
    .map(section => ({
      id: section.label.toLowerCase().replace(/s+/g, '-'),
      label: section.label,
      icon: <Sticker name={SECTION_STICKERS[section.label] ?? 'sparkles'} size="xs" />,
      items: section.items
        .filter(item => !item.comingSoon && isNavItemVisible(item.key))
        .map(item => ({ key: item.key, label: item.label, icon: <Sticker name={item.sticker} size="md" /> })),
    }))
    .filter(section => section.items.length > 0)
  const totalUnread = launcherSections.flatMap(s => s.items).reduce((n, i) => n + (navCounts[i.key] ?? 0), 0)

  return (
    <div className="portal-root" data-portal="student" data-student-ui="" data-section={activeNav}>
      <a href="#student-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <header className="portal-topbar">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={() => setSidebarOpen(o => !o)} className="sb-icon-btn lg:hidden" aria-label="Open navigation" aria-controls="portal-navigation" aria-expanded={sidebarOpen} data-testid="student-menu-btn">
            <Menu size={20} aria-hidden="true" />
          </button>
          <p className="sb-crumb" data-testid="student-page-title">
            <Sticker name={currentItem?.sticker ?? 'house'} size="sm" tilt={-8} />
            <span className="truncate">{currentItem?.label || 'Overview'}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {academicYear && (
            <span data-testid="academic-year-badge" title="Active academic year — all data on this screen is scoped to this year" className="sb-chip hidden sm:inline-flex" data-tone="mint">
              <Sticker name="spiral-calendar" size="xs" />{academicYear}
            </span>
          )}
          <NotificationBell studentId={student.id} onNavigate={navigateTo} />
          <button onClick={handleLogout} className="sb-icon-btn" aria-label="Sign out" data-testid="student-logout-btn">
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="portal-body">
        <PortalSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} label="Student navigation" portal="student">
          <div className="portal-identity">
            <div className="flex items-center gap-3">
              {student.school_logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element -- school-uploaded logo from any host
                <img src={student.school_logo_url} alt={student.school_name} className="sb-school-logo" data-testid="student-school-logo" />
              ) : (
                <span className="sb-school-logo sb-school-logo-fallback" aria-hidden="true" data-testid="student-school-logo">{student.school_name.charAt(0).toUpperCase()}</span>
              )}
              <div className="min-w-0">
                <p className="sb-display line-clamp-2 text-[17px] leading-tight [overflow-wrap:anywhere]">{student.school_name}</p>
                <span className="sb-chip mt-1.5" data-tone="yellow">Student portal</span>
              </div>
            </div>
          </div>
          <nav className="flex-1 overflow-y-auto px-3 py-2" aria-label="Student sections">
            {/* All-features window: every icon + name, grouped, one click to open */}
            <div className="pb-2">
              <StudentLauncherButton label="All features" unread={totalUnread} onClick={() => setLauncherOpen(true)} />
              <FeatureLauncher
                colourful
                open={launcherOpen}
                onOpenChange={setLauncherOpen}
                sections={launcherSections}
                activeNav={activeNav}
                counts={navCounts}
                latest={navLatest}
                onSelect={navigateTo}
              />
            </div>
            {NAV_SECTIONS.map(section => {
              const visibleItems = section.items.filter(item => isNavItemVisible(item.key))
              if (visibleItems.length === 0) return null
              return (
                <div key={section.label} className="mb-1">
                  <p className="portal-nav-label">{section.label}</p>
                  {visibleItems.map(item => (
                    <button key={item.key} onClick={() => { if (!item.comingSoon) navigateTo(item.key) }} className="portal-nav-item" aria-current={activeNav === item.key ? 'page' : undefined} disabled={item.comingSoon} data-testid={`student-nav-${item.key}`}>
                      <Sticker name={item.sticker} size="sm" />
                      <span className="flex-1">{item.label}</span>
                      <NavBadge count={navCounts[item.key]} navKey={item.key} />
                      {item.comingSoon && <span className="text-xs">Soon</span>}
                    </button>
                  ))}
                </div>
              )
            })}
          </nav>
          <div className="portal-account">
            <button type="button" onClick={() => navigateTo('profile')} className="sb-account" data-testid="student-account-btn" aria-label={`${student.name} — open my profile`}>
              <span className="sb-avatar" data-tone="pink" aria-hidden="true">{firstName.charAt(0).toUpperCase()}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-extrabold">{student.name}</span>
                <span className="mt-0.5 block text-xs font-semibold text-[#6b604f]">Grade {student.grade} · Section {student.section}</span>
              </span>
            </button>
          </div>
        </PortalSidebar>

        {/* ── Main Content ──────────────────────────────────────────── */}
        <main id="student-content" tabIndex={-1} className="portal-main">
          {/* The tutor chat fills the screen height, so it is told how much the switch takes. */}
          <div className="mx-auto w-full max-w-5xl pb-28" style={switchScreen ? { '--student-switch': '54px' } as React.CSSProperties : undefined}>
            <AnnouncementPopup schoolId={student.school_id} />
            {switchScreen && <TutorSearchSwitch active={switchScreen} aiLabel={aiAccessTier === 'ai_pro' ? 'AI Tutor' : 'AI Hub'} onSelect={navigateTo} />}
            {visitedNav.has('dashboard')   && <div hidden={activeNav !== 'dashboard'}><SectionBoundary><StudentDashboard student={student} classId={classId} schoolId={student.school_id} onNavigate={navigateTo} isNavItemVisible={isNavItemVisible} /></SectionBoundary></div>}
            {visitedNav.has('daily-quiz') && isNavItemVisible('daily-quiz') && <div hidden={activeNav !== 'daily-quiz'}><SectionBoundary><StudentDailyQuiz studentId={student.id} doubtsEnabled={enabledFeatures?.has('student-doubts') ?? false} tutorEnabled={aiAccessTier === 'ai_pro'} chatEnabled={isNavItemVisible('teacher-chat')} /></SectionBoundary></div>}
            {visitedNav.has('weekly-test') && isNavItemVisible('weekly-test') && <div hidden={activeNav !== 'weekly-test'}><SectionBoundary><StudentWeeklyTest /></SectionBoundary></div>}
            {visitedNav.has('teacher-chat') && isNavItemVisible('teacher-chat') && <div hidden={activeNav !== 'teacher-chat'}><SectionBoundary><TeacherChat role="student" active={activeNav === 'teacher-chat'} /></SectionBoundary></div>}
            {visitedNav.has('announcements') && <div hidden={activeNav !== 'announcements'}><SectionBoundary><NoticeCenter schoolId={student.school_id} experience="student" mode="page" /></SectionBoundary></div>}
            {visitedNav.has('newspaper') && isNavItemVisible('newspaper') && <div hidden={activeNav !== 'newspaper'}><SectionBoundary><StudentNewspaper /></SectionBoundary></div>}
            {visitedNav.has('games') && isNavItemVisible('games') && <div hidden={activeNav !== 'games'}><SectionBoundary><StudentGames /></SectionBoundary></div>}
            {visitedNav.has('rewards') && isNavItemVisible('rewards') && <div hidden={activeNav !== 'rewards'}><SectionBoundary><StudentRewards /></SectionBoundary></div>}
            {visitedNav.has('careers') && isNavItemVisible('careers') && <div hidden={activeNav !== 'careers'}><SectionBoundary><StudentCareers /></SectionBoundary></div>}
            {visitedNav.has('wellbeing') && isNavItemVisible('wellbeing') && (
              <div hidden={activeNav !== 'wellbeing'} className="space-y-6">
                {enabledFeatures?.has('mood-checkin') && <MoodCheckIn />}
                {enabledFeatures?.has('stress-helper') && <SectionBoundary><StressHelper /></SectionBoundary>}
              </div>
            )}
            {visitedNav.has('my-sessions') && isNavItemVisible('my-sessions') && <div hidden={activeNav !== 'my-sessions'}><SectionBoundary><MySessions /></SectionBoundary></div>}
            {visitedNav.has('search') && isNavItemVisible('search') && <div hidden={activeNav !== 'search'}><SectionBoundary><StudentSearch schoolBooks={isNavItemVisible('library')} tutorQuestion={tutorQuestion} onBackToTutor={() => navigateTo('ai-hub')} /></SectionBoundary></div>}
            {visitedNav.has('class-circle') && <div hidden={activeNav !== 'class-circle'}><SectionBoundary><StudentClassCircle active={activeNav === 'class-circle'} /></SectionBoundary></div>}
            {visitedNav.has('timetable') && isNavItemVisible('timetable') && <div hidden={activeNav !== 'timetable'}><SectionBoundary><StudentTimetable classId={classId} schoolId={student.school_id} grade={student.grade} section={student.section} /></SectionBoundary></div>}
            {visitedNav.has('attendance') && isNavItemVisible('attendance') && (
              <div hidden={activeNav !== 'attendance'}>
                <AttendanceCalendar endpoint="/api/student/attendance" who="student" />
              </div>
            )}
            {visitedNav.has('calendar') && isNavItemVisible('calendar') && (
              <div hidden={activeNav !== 'calendar'}>
                <SchoolCalendarView experience="student" />
              </div>
            )}
            {visitedNav.has('my-marks')    && <div hidden={activeNav !== 'my-marks'}><SectionBoundary><StudentMarks studentId={student.id} schoolId={student.school_id} classId={classId} /></SectionBoundary></div>}
            {visitedNav.has('syllabus') && isNavItemVisible('syllabus') && <div hidden={activeNav !== 'syllabus'}><SectionBoundary><StudentSyllabus schoolId={student.school_id} classId={classId} grade={student.grade} /></SectionBoundary></div>}
            {visitedNav.has('library') && isNavItemVisible('library') && <div hidden={activeNav !== 'library'}><SectionBoundary><DigitalLibrary apiUrl={`/api/school/library?school_id=${student.school_id}`} experience="student" studentId={student.id} /></SectionBoundary></div>}
            {visitedNav.has('profile')     && <div hidden={activeNav !== 'profile'}><SectionBoundary><StudentProfile student={student} /></SectionBoundary></div>}
            {visitedNav.has('help')        && <div hidden={activeNav !== 'help'}><SectionBoundary><PortalHelp role="student" /></SectionBoundary></div>}
            {visitedNav.has('ai-hub') && isNavItemVisible('ai-hub') && <div hidden={activeNav !== 'ai-hub'}><SectionBoundary><StudentAiHub tier={aiAccessTier} onCannotAnswer={isNavItemVisible('search') ? searchInstead : undefined} /></SectionBoundary></div>}
          </div>
        </main>
      </div>

      <nav className="sb-bottom-nav shrink-0 lg:hidden" aria-label="Quick navigation">
        {BOTTOM_NAV.filter(item => isNavItemVisible(item.key)).map(item => (
          <button key={item.key} onClick={() => navigateTo(item.key)} aria-current={activeNav === item.key ? 'page' : undefined} data-testid={`student-bottom-nav-${item.key}`}>
            <Sticker name={item.sticker} size="sm" />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <CelebrationHost />

      <ScreenTimeGuard enabled={enabledFeatures?.has('screen-time') ?? false} onSignOut={handleLogout} />

      {enabledFeatures !== null && (
        <StudentDial
          dailyQuiz={isNavItemVisible('daily-quiz')}
          doubts={enabledFeatures.has('student-doubts')}
          attendance={isNavItemVisible('attendance')}
          calendar={isNavItemVisible('calendar')}
          newspaper={isNavItemVisible('newspaper')}
          suspended={sidebarOpen || launcherOpen}
          onNavigate={navigateTo}
        />
      )}
    </div>
  )
}

export default function StudentPortalPage() {
  return (
    <Suspense>
      <StudentPortal />
    </Suspense>
  )
}
