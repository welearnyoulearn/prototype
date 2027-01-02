'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Brain, BookOpen, Library, ListChecks, School, Settings2, ChartNoAxesCombined, Activity, ClipboardList, LogOut, Menu, RefreshCw, Receipt, Newspaper, LifeBuoy, Ticket, Users, House, FlaskConical, BadgeIndianRupee, FolderOpen, SlidersHorizontal, ShieldCheck, Gift, HeartHandshake, MessageCircle, Sparkles } from 'lucide-react'
import { LoopLoader, WlylTile } from '@/components/brand/WlylMark'
import PortalSidebar from '@/components/portal/PortalSidebar'
import { getUsageSessionId, clearUsageSessionId } from '@/lib/usageSession'
import { ROLES, can, canOpenPage } from '@/lib/staff/roles'
import { StaffContext, type Staff } from './StaffContext'
import { toast } from 'sonner'

const NAV_SECTIONS = [
  { label: 'Workspace', items: [
    { key: 'home', label: 'Home', href: '/platform-admin/home', icon: House },
    { key: 'schools', label: 'Schools', href: '/platform-admin', icon: School },
    { key: 'renewals', label: 'Renewals', href: '/platform-admin/renewals', icon: RefreshCw },
    { key: 'billing', label: 'Billing', href: '/platform-admin/billing', icon: Receipt },
    { key: 'rewards', label: 'Rewards', href: '/platform-admin/rewards', icon: Gift },
    { key: 'experts', label: 'Experts', href: '/platform-admin/experts', icon: HeartHandshake },
    { key: 'whatsapp', label: 'WhatsApp Credits', href: '/platform-admin/whatsapp', icon: MessageCircle },
    { key: 'ai-addon', label: 'AI Tutor Add-on', href: '/platform-admin/ai-addon', icon: Sparkles },
    { key: 'support', label: 'Support Tickets', href: '/platform-admin/support', icon: Ticket },
    { key: 'demo', label: 'Demo School', href: '/platform-admin/demo', icon: FlaskConical },
  ] },
  { label: 'Sales', items: [
    { key: 'sales', label: 'Quotes', href: '/platform-admin/sales', icon: BadgeIndianRupee },
    { key: 'sales-kit', label: 'Sales Kit', href: '/platform-admin/sales/kit', icon: FolderOpen },
    { key: 'sales-settings', label: 'Quote Settings', href: '/platform-admin/sales/settings', icon: SlidersHorizontal },
  ] },
  { label: 'Company', items: [
    { key: 'team', label: 'Team', href: '/platform-admin/team', icon: Users },
  ] },
  { label: 'Content', items: [
    { key: 'curriculum', label: 'Master Syllabus', href: '/platform-admin/curriculum', icon: BookOpen },
    { key: 'library', label: 'Digital Library', href: '/platform-admin/library', icon: Library },
    { key: 'question-bank', label: 'Question Bank', href: '/platform-admin/question-bank', icon: ListChecks },
    { key: 'newspaper', label: 'Newspaper', href: '/platform-admin/newspaper', icon: Newspaper },
    { key: 'help', label: 'Help Centre', href: '/platform-admin/help', icon: LifeBuoy },
  ] },
  { label: 'Configuration', items: [
    { key: 'plans', label: 'Plans & Pricing', href: '/platform-admin/plans', icon: Settings2 },
    { key: 'daily-quiz', label: 'Daily Quiz', href: '/platform-admin/daily-quiz', icon: Brain },
  ] },
  { label: 'Monitoring', items: [
    { key: 'usage-analytics', label: 'Traffic', href: '/platform-admin/usage-analytics', icon: ChartNoAxesCombined },
    { key: 'logs', label: 'Watchline', href: '/platform-admin/logs', icon: Activity },
    { key: 'audit', label: 'Audit Log', href: '/platform-admin/audit', icon: ClipboardList },
  ] },
]

export default function PlatformAdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [newRenewals, setNewRenewals] = useState(0)
  const [newTickets, setNewTickets] = useState(0)
  const [staff, setStaff] = useState<Staff | null>(null)
  const [staffError, setStaffError] = useState('')
  const role = staff?.role ?? null

  // Read again on every navigation: a changed role or a switched-off account shows straight away.
  useEffect(() => {
    let cancelled = false
    fetch('/api/platform/me', { cache: 'no-store' }).then(async r => {
      if (cancelled) return
      if (r.status === 401) return router.replace('/login')
      if (!r.ok) throw new Error()
      const s = await r.json() as Staff
      setStaff(s); setStaffError('')
      // A team without the Schools screen starts on its own page instead.
      if (pathname === '/platform-admin' && s.role && !canOpenPage(s.role, pathname)) router.replace(ROLES[s.role].home)
    }).catch(() => { if (!cancelled) setStaffError('Could not load your account. Refresh the page.') })
    return () => { cancelled = true }
  }, [pathname, router])

  // Badges on "Renewals" and "Support Tickets": how many nobody has looked at yet. Refreshed on every navigation.
  useEffect(() => {
    let cancelled = false
    if (can(role, 'renewals')) fetch('/api/platform/renewals?status=active').then(r => r.ok ? r.json() : null).then(d => {
      if (!cancelled && d) setNewRenewals(d.open_count ?? 0)
    }).catch(() => {})
    if (can(role, 'tickets')) fetch('/api/platform/tickets?status=open').then(r => r.ok ? r.json() : null).then(d => {
      if (!cancelled && d) setNewTickets(d.counts?.open ?? 0)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [pathname, role])

  async function handleLogout() {
    const usageSessionId = getUsageSessionId()
    const res = await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usageSessionId }),
    })
    if (!res.ok) { toast.error('You are still signed in. Please check your internet and sign out again.'); return }
    clearUsageSessionId()
    router.push('/login')
  }

  function isActive(href: string) {
    if (href === '/platform-admin') return pathname === '/platform-admin'
    // Feature switches per plan are part of Plans & Pricing.
    if (href === '/platform-admin/plans' && pathname?.startsWith('/platform-admin/features')) return true
    if (href === '/platform-admin/sales' && /^\/platform-admin\/sales\/(kit|settings)/.test(pathname ?? '')) return false
    return pathname?.startsWith(href) ?? false
  }

  const sections = NAV_SECTIONS.map(s => ({ ...s, items: s.items.filter(i => canOpenPage(role, i.href)) })).filter(s => s.items.length)

  return (
    <div className="portal-root" data-portal="platform-admin">
      <a href="#portal-main" className="portal-skip-link">Skip to content</a>
      <header className="portal-topbar">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={() => setSidebarOpen(true)} aria-label="Open platform navigation" aria-controls="portal-navigation" aria-expanded={sidebarOpen} className="portal-icon-button lg:hidden">
            <Menu size={20} aria-hidden="true" />
          </button>
          <span className="font-display text-[17px] font-semibold tracking-tight">{sections.flatMap(x => x.items).find(i => isActive(i.href))?.label ?? 'WeLearnYouLearn'}</span>
                  </div>
        <button onClick={handleLogout} className="flex min-h-10 items-center gap-2 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-destructive">
          <LogOut size={16} aria-hidden="true" /><span>Sign out</span>
        </button>
      </header>
      <div className="portal-body">
        <PortalSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} label="Platform navigation" portal="platform-admin">
          <div className="portal-identity flex items-center gap-3">
            <WlylTile />
            <div className="min-w-0"><p className="truncate text-sm font-semibold" data-testid="staff-name">{staff?.name ?? 'WLYL team'}</p><p className="mt-0.5 text-xs text-muted-foreground" data-testid="staff-role">{role ? ROLES[role].label : '\u00a0'}</p></div>
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-3" aria-label="Platform sections">
            {sections.map(section => (
              <div key={section.label} className="mb-4">
                <p className="portal-nav-label">{section.label}</p>
                {section.items.map(item => {
                  const Icon = item.icon
                  return <Link key={item.key} href={item.href} onClick={() => setSidebarOpen(false)} aria-current={isActive(item.href) ? 'page' : undefined} className="portal-nav-item">
                    <Icon size={17} strokeWidth={1.7} aria-hidden="true" /><span>{item.label}</span>
                    {item.key === 'renewals' && newRenewals > 0 && (
                      <span data-testid="renewals-badge" className="ml-auto rounded-full bg-destructive px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">{newRenewals}</span>
                    )}
                    {item.key === 'support' && newTickets > 0 && (
                      <span data-testid="support-badge" className="ml-auto rounded-full bg-destructive px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">{newTickets}</span>
                    )}
                  </Link>
                })}
              </div>
            ))}
          </nav>
          <div className="portal-account">
            <Link href="/platform-admin/security" onClick={() => setSidebarOpen(false)} aria-current={isActive('/platform-admin/security') ? 'page' : undefined} className="portal-nav-item" data-testid="nav-security">
              <ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" /><span>Two-step sign-in</span>
              {staff && !staff.twoStepOn && <span className="ml-auto text-[11px] font-semibold text-destructive">Off</span>}
            </Link>
            <p className="text-xs text-muted-foreground">WeLearnYouLearn</p>
          </div>
        </PortalSidebar>
        <main id="portal-main" className="portal-main !p-0" tabIndex={-1}>
          {!staff ? (
            <div className="grid min-h-[60vh] place-items-center content-center gap-3 p-6 text-sm text-muted-foreground" role={staffError ? 'alert' : 'status'}>
              {!staffError && <LoopLoader />}<p>{staffError || 'Loading…'}</p>
            </div>
          )
            : pathname === '/platform-admin/security' ? <StaffContext.Provider value={staff}>{children}</StaffContext.Provider>
            : staff.twoStepNeeded ? <div className="p-6" data-testid="two-step-needed"><h1 className="text-xl font-bold">Turn on two-step sign-in first</h1><p className="mt-1 text-sm text-muted-foreground">WLYL requires it for all staff. It takes about a minute with an authenticator app on your phone.</p><Link href="/platform-admin/security" className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white">Set it up</Link></div>
            : canOpenPage(role, pathname ?? '') ? <StaffContext.Provider value={staff}>{children}</StaffContext.Provider>
            : <div className="p-6" data-testid="no-access"><h1 className="text-xl font-bold">This page is not part of your role</h1><p className="mt-1 text-sm text-muted-foreground">{role ? 'Use the menu to open your work. If you need this page, ask your manager.' : 'Your account has no role yet. Ask a founder to choose one in Team.'}</p></div>}
        </main>
      </div>
    </div>
  )
}
