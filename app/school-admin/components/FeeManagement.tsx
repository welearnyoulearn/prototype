'use client'

import { useEffect, useRef, useState, useCallback, Fragment } from 'react'
import { useFeature } from '@/lib/features-context'
import type {
  FeeCategory, FeeStructure, StructureLock, Amendment,
  LedgerEntry, FeeStats, PaymentRecord, StudentRow, PassbookData,
  RecentPayment, GradeStat, PassoutData, PassoutStudent,
  ReceiptHeaderBlock,
} from './fee-management/types'
import { classForYear } from './fee-management/format'
import { carriedBilled } from './fee-management/dues'
import { escapeHtml, printDualCopyReceipt, writeAndPrint, renderHeaderBlocks } from './fee-management/receipts'
import FeeArchiveTab from './fee-management/FeeArchiveTab'
import { feeColorMap } from './fee-management/feeTypeColor'
import FeeLeaversTab, { type RemovedStudent } from './fee-management/FeeLeaversTab'
import FeeReportsTab from './fee-management/FeeReportsTab'
import FeeYearEndTab from './fee-management/FeeYearEndTab'
import FeeCollectTab from './fee-management/FeeCollectTab'
import FeePassbookTab from './fee-management/FeePassbookTab'
import FeeOverviewTab from './fee-management/FeeOverviewTab'
import FeeSetupTab from './fee-management/FeeSetupTab'
import { useFeeStore } from '@/lib/stores/feeStore'

// ─── Constants ────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<string, string> = {
  paid:     'bg-green-100 text-green-700',
  partial:  'bg-yellow-100 text-yellow-700',
  pending:  'bg-gray-100 text-gray-600',
  overdue:  'bg-red-100 text-red-700',
  waived:   'bg-purple-100 text-purple-700',
  settled:  'bg-teal-100 text-teal-700',
  passout:  'bg-indigo-100 text-indigo-700',
}

function fmt(n: number | string) {
  return `₹${Number(n).toLocaleString('en-IN')}`
}
function fmtDate(d: string) {
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

// ─── Component ────────────────────────────────────────────────────────────────

import dynamic from 'next/dynamic'
import { Glyph } from '@/components/ui/glyph'
import { Loading } from '@/components/ui/loading'

export default function FeeManagement({
  schoolId, adminName, schoolName, schoolLogoUrl, schoolLogoAlign, schoolHeaderBlocks, onGoToYearRollover,
}: {
  schoolId: number
  // Opens the Year Rollover tab (the only place a new academic year is created and made current)
  onGoToYearRollover?: () => void
  adminName?: string
  // Passed down from the school-admin page's already-loaded `selectedSchool` (fetched
  // before this component ever mounts) rather than fetched again here — avoids a race
  // where a print button could be clicked before a fresh in-component fetch resolved,
  // which showed a blank/placeholder school name on printed receipts.
  schoolName?: string
  schoolLogoUrl?: string | null
  schoolLogoAlign?: 'left' | 'center' | 'right' | null
  schoolHeaderBlocks?: ReceiptHeaderBlock[]
}) {
  type Tab = 'overview' | 'setup' | 'applicability' | 'ledger' | 'collect' | 'students' | 'reports' | 'yearend' | 'leavers' | 'archive'
  const [activeTab, setActiveTab] = useState<Tab>('overview')
  const [moreTabsOpen, setMoreTabsOpen] = useState(false)
  // Tabs picked from More stay in the bar (like browser tabs) until closed with ×
  const [openedTabs, setOpenedTabs] = useState<Tab[]>([])
  const moreTabsRef = useRef<HTMLDivElement>(null)
  // Any route into a More tab (e.g. Overview shortcuts) also pins it to the bar
  useEffect(() => {
    if (!['overview', 'collect'].includes(activeTab)) setOpenedTabs(o => o.includes(activeTab) ? o : [...o, activeTab])
  }, [activeTab])
  // Close the More menu on an outside click — without a full-screen backdrop, which would
  // swallow the first click on Overview / Ledger instead of navigating.
  useEffect(() => {
    if (!moreTabsOpen) return
    const onDown = (e: MouseEvent) => { if (!moreTabsRef.current?.contains(e.target as Node)) setMoreTabsOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreTabsOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [moreTabsOpen])

  const hasOnlinePayments = useFeature('online-payments')

  // Receipt branding — set once in School Profile, read here for every print function.
  // Seeded from props (the school-admin page's `selectedSchool`, already loaded before
  // this component ever mounts) so there's never an empty-window race where a print
  // button could be clicked before branding data exists. The fetch below just refreshes
  // it in case School Profile was edited earlier in the same session without a reload.
  const [branding, setBranding] = useState<{ school_name: string; logo_url: string | null; logo_align: 'left' | 'center' | 'right'; receipt_header_blocks: ReceiptHeaderBlock[] }>({
    school_name: schoolName ?? '', logo_url: schoolLogoUrl ?? null, logo_align: schoolLogoAlign ?? 'center', receipt_header_blocks: schoolHeaderBlocks ?? [],
  })
  useEffect(() => {
    fetch(`/api/schools/${schoolId}`).then(r => r.ok ? r.json() : null).then(d => {
      if (d) setBranding({ school_name: d.name ?? '', logo_url: d.logo_url ?? null, logo_align: d.logo_align ?? 'center', receipt_header_blocks: d.receipt_header_blocks ?? [] })
    }).catch(() => {})
  }, [schoolId])

  // Shared
  const [academicYear, setAcademicYear]   = useState('')
  const [academicYears, setAcademicYears] = useState<string[]>([])
  const [closedYears, setClosedYears]     = useState<Set<string>>(new Set())


  // Section-level load errors — keyed by section name, cleared on successful load.
  // Shown as a banner inside each section so failures are never silent.
  const [loadErrors, setLoadErrors]   = useState<Record<string, string>>({})
  const setLoadError   = (key: string, msg: string) => setLoadErrors(prev => ({ ...prev, [key]: msg }))
  const clearLoadError = (key: string)               => setLoadErrors(prev => { const n = { ...prev }; delete n[key]; return n })

  // Overview
  const [stats, setStats]             = useState<FeeStats | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [recentPayments, setRecentPayments] = useState<RecentPayment[]>([])
  const [gradeStats, setGradeStats] = useState<GradeStat[]>([])

  // Setup
  // Starts true (not false) so the Setup tab doesn't render on the very first
  // paint using the default empty categories/structureLock, before loadSetup()
  // (only fired once the Setup tab is actually visited — see below) resolves.
  const [setupLoading, setSetupLoading] = useState(true)
  const [categories, setCategories]     = useState<FeeCategory[]>([])
  const [structures, setStructures]     = useState<FeeStructure[]>([])
  const [structureLock, setStructureLock] = useState<StructureLock>(null)
  const [amendments, setAmendments]     = useState<Amendment[]>([])
  // Grades with at least one active student — "all grades must have an amount" only
  // applies to grades the school actually enrolls, not every grade in the master list
  // (e.g. a school with no Nursery/LKG/UKG section shouldn't be blocked on those).
  const [enrolledGrades, setEnrolledGrades] = useState<string[] | null>(null)
  const [editAmounts, setEditAmounts]   = useState<Record<string, string>>({})

  // Overview tab's setup-wizard banner used to force the full loadSetup() below to
  // run on every tab, not just Setup — 5 requests (one of them a JOIN against the
  // whole student_fee_ledger table) purely to compute 3 booleans. This is the
  // lightweight replacement: one small endpoint, no ledger-count join, used only by
  // the banner; loadSetup() itself now only ever runs once the Setup tab is visited.
  const [setupStatus, setSetupStatus] = useState<{ has_categories: boolean; amounts_complete: boolean; is_locked: boolean } | null>(null)
  const [setupStatusLoading, setSetupStatusLoading] = useState(true)

  // Opens the shared Passbook Modal — also used by Collect via onOpenPassbook
  const [showPassbookModal, setShowPassbookModal] = useState(false)

  // ── Student Passbook (Tab 4) — shared with the Passbook Modal, which is why
  // this state stays here rather than moving into FeePassbookTab. Types live in
  // fee-management/types.ts since both the modal and the tab need them. ──
  const [pbErr, setPbErr]                        = useState('')
  const [pbData, setPbData]                     = useState<PassbookData | null>(null)
  const [pbLoading, setPbLoading]               = useState(false)
  const [pbSection, setPbSection]               = useState<'timeline' | 'bills' | 'payments' | 'waivers' | 'receipts'>('bills')
  // Derived passbook data filtered to the selected academic year
  const pbYearGroup = pbData?.ledger_by_year.find(y => y.academic_year === academicYear) ?? null
  const pbSummary   = pbYearGroup
    ? { total_billed: pbYearGroup.total_billed, total_paid: pbYearGroup.total_paid, total_waived: pbYearGroup.total_waived, discretionary_waived: pbYearGroup.discretionary_waived ?? pbYearGroup.total_waived, written_off: pbYearGroup.written_off ?? 0, carried_forward: pbYearGroup.carried_forward ?? 0, outstanding: pbYearGroup.outstanding }
    : { total_billed: 0, total_paid: 0, total_waived: 0, discretionary_waived: 0, written_off: 0, carried_forward: 0, outstanding: 0 }
  const pbPayments  = pbData?.payments.filter(p => p.bill_year === academicYear) ?? []
  // One receipt_number can span several fee-category rows in pbPayments (one
  // payment covering multiple categories at once) — group them here so the
  // Print Receipts tab lists one entry per actual receipt, not one per line.
  const pbReceipts = (() => {
    const byReceipt = new Map<string, { receipt_number: string; paid_date: string; total: number; cancelled: boolean; lineCount: number }>()
    for (const p of pbPayments) {
      const existing = byReceipt.get(p.receipt_number)
      const isCancelled = p.payment_status === 'cancelled'
      if (existing) {
        existing.total += isCancelled ? 0 : Number(p.amount)
        existing.lineCount += 1
        existing.cancelled = existing.cancelled && isCancelled
      } else {
        byReceipt.set(p.receipt_number, {
          receipt_number: p.receipt_number, paid_date: p.paid_date,
          total: isCancelled ? 0 : Number(p.amount), cancelled: isCancelled, lineCount: 1,
        })
      }
    }
    return Array.from(byReceipt.values()).sort((a, b) => new Date(b.paid_date).getTime() - new Date(a.paid_date).getTime())
  })()
  const pbWaivers   = pbData?.waivers.filter(w => w.bill_year === academicYear) ?? []
  const pbTimeline  = pbData?.timeline.filter(t => t.academic_year === academicYear) ?? []
  const pbYearOnly  = pbYearGroup ? [pbYearGroup] : []
  const feeColors = feeColorMap(pbYearOnly.flatMap(y => y.entries.map(e => e.category_name)))
  // Revoked waivers — fetched lazily on first "Show Revoked" click, shared by the
  // Modal here and FeePassbookTab (which keeps its own local copy since it also
  // needs this outside the modal flow).
  const [pbShowRevoked, setPbShowRevoked]       = useState(false)
  const [pbRevokedWaivers, setPbRevokedWaivers] = useState<PassbookData['waivers']>([])
  // Payment cancel / correct
  const [cancelPmtId, setCancelPmtId]           = useState<number | null>(null)
  const [cancelMode, setCancelMode]             = useState<'cancel' | 'correct'>('cancel')
  const [cancelReason, setCancelReason]         = useState('')
  const [correctAmount, setCorrectAmount]       = useState('')
  const [cancelBusy, setCancelBusy]             = useState(false)
  const [cancelMsg, setCancelMsg]               = useState('')
  // ledger balance at the time Cancel/Correct is opened — used to cap corrected amount
  const [cancelPmtMaxCorrect, setCancelPmtMaxCorrect] = useState<number | null>(null)
  // Waiver revoke / correct
  const [cancelWaiverId, setCancelWaiverId]     = useState<number | null>(null)
  const [cancelWaiverMode, setCancelWaiverMode] = useState<'revoke' | 'correct'>('revoke')
  const [cancelWaiverReason, setCancelWaiverReason] = useState('')
  const [correctWaiverAmount, setCorrectWaiverAmount] = useState('')
  const [cancelWaiverBusy, setCancelWaiverBusy] = useState(false)
  const [cancelWaiverMsg, setCancelWaiverMsg]   = useState('')
  // max allowed for corrected waiver = ledger balance + current waiver amount
  const [waiverMaxCorrect, setWaiverMaxCorrect] = useState<number | null>(null)


  // Passout ledger panel state
  const [passoutData, setPassoutData] = useState<PassoutData | null>(null)
  const [passoutLoading, setPassoutLoading] = useState(false)

  // ── Leavers & Dues: students removed from the school (status != 'active', not
  // in the passout ledger) who still carry an unresolved balance from a prior year ──
  // Leavers tab is extracted (fee-management/FeeLeaversTab.tsx); this function
  // stays here because it primes several pieces of Collect-tab state that this
  // component owns — the tab itself just calls it via a prop.
  async function collectRemovedStudent(s: RemovedStudent) {
    try {
      const allEntries: LedgerEntry[] = []
      for (const yr of s.academic_years) {
        const res = await fetch(`/api/fees/ledger?school_id=${schoolId}&student_id=${s.student_id}&academic_year=${encodeURIComponent(yr)}`)
        if (res.ok) allEntries.push(...(await res.json() as LedgerEntry[]))
      }
      const open = allEntries.filter(e => ['pending', 'partial', 'overdue'].includes(e.status))
      if (open.length === 0) throw new Error('No outstanding dues found for this student')
      const row: StudentRow = {
        student_id: s.student_id, student_name: s.student_name, roll_number: s.roll_number,
        school_roll_number: s.school_roll_number ?? null, grade: s.grade ?? '—', section: s.section ?? '',
        email: null, phone: null, parent_name: null, parent_phone: null, parent_email: null,
        student_status: s.student_status,
        total_billed: open.reduce((a, e) => a + Number(e.amount_due), 0),
        total_paid: 0,
        outstanding: s.outstanding,
        open_entries: open, all_entries: allEntries,
        has_overdue: open.some(e => e.status === 'overdue'), never_paid: false,
      }
      setActiveTab('collect' as Tab)
      // Collect owns its own collect-form state since the extraction — hand the
      // synthesized row off via the shared store instead of poking it directly.
      useFeeStore.getState().requestCollect(row)
    } catch (e) {
      throw e instanceof Error ? e : new Error('Network error — could not load this student\'s dues')
    }
  }

  // ── Extracted tabs (fee-management/*.tsx): lazy-mount-once + hidden, same
  // pattern app/school-admin/page.tsx already uses for whole portal components —
  // keeps each tab's own fetched data alive across switching away and back,
  // instead of refetching from an empty state every time.
  const [archiveVisited, setArchiveVisited] = useState(false)
  useEffect(() => { if (activeTab === 'archive') setArchiveVisited(true) }, [activeTab])
  const [leaversVisited, setLeaversVisited] = useState(false)
  useEffect(() => { if (activeTab === 'leavers') setLeaversVisited(true) }, [activeTab])
  const [reportsVisited, setReportsVisited] = useState(false)
  useEffect(() => { if (activeTab === 'reports') setReportsVisited(true) }, [activeTab])
  const [yearEndVisited, setYearEndVisited] = useState(false)
  useEffect(() => { if (activeTab === 'yearend') setYearEndVisited(true) }, [activeTab])
  const bumpReports = useFeeStore(s => s.bumpReports)
  const bumpLedger = useFeeStore(s => s.bumpLedger)
  // pendingPayments (online payments awaiting verification) is read here too —
  // the nav tab pill and the Overview "Needs Attention" banner both need the
  // count, and Collect is where it's actually fetched.
  const pendingPayments = useFeeStore(s => s.pendingPayments)
  const [collectVisited, setCollectVisited] = useState(false)
  useEffect(() => { if (activeTab === 'collect') setCollectVisited(true) }, [activeTab])
  const [passbookVisited, setPassbookVisited] = useState(false)
  useEffect(() => { if (activeTab === 'students') setPassbookVisited(true) }, [activeTab])
  const [setupVisited, setSetupVisited] = useState(false)
  useEffect(() => { if (activeTab === 'setup') setSetupVisited(true) }, [activeTab])

  // Jump from an archived year's card into the existing Reports/Ledger tabs, scoped
  // to that year — reuses those tabs' own data-fetching rather than duplicating a
  // drill-down view here.
  function viewArchiveYear(year: string, dest: 'reports' | 'collect') {
    setAcademicYear(year)
    setActiveTab(dest as Tab)
    if (dest === 'collect') useFeeStore.getState().requestCollectionView('counter')
  }

  // 15-day banner: days until year end (null = not loaded yet, -1 = not applicable)
  const [daysUntilYearEnd, setDaysUntilYearEnd] = useState<number | null>(null)
  const [yearEndDate, setYearEndDate]           = useState<string | null>(null)
  // First-login wizard: true when school has no academic years at all
  const [showYearWizard, setShowYearWizard]     = useState(false)
  const [wizLabel, setWizLabel]                 = useState('')
  const [wizStart, setWizStart]                 = useState('')
  const [wizEnd, setWizEnd]                     = useState('')
  const [wizSaving, setWizSaving]               = useState(false)
  const [wizMsg, setWizMsg]                     = useState('')
  // Fee setup wizard: shown after first academic year is created, tracks setup steps
  const [setupWizardDismissed, setSetupWizardDismissed] = useState(false)

  // ── Load academic years ──────────────────────────────────────────────────────
  // A failed fetch (network error, 500, DB connection-pool exhaustion, etc.)
  // must never be mistaken for "this school genuinely has zero academic
  // years" — that misread is exactly what showed the "Create your Academic
  // Year" first-login wizard to a school that already has real years, purely
  // because one transient request failed. r.ok distinguishes "the request
  // succeeded and truly returned nothing" from "the request itself failed."
  const loadAcademicYears = useCallback(() => {
    Promise.all([
      fetch(`/api/academic-year/current?school_id=${schoolId}`).then(r => r.ok ? r.json() : null),
      fetch(`/api/academic-years?school_id=${schoolId}`).then(r => r.ok ? { ok: true, data: r.json() } : { ok: false, data: null }),
      fetch(`/api/fees/year-rollover?school_id=${schoolId}`).then(r => r.ok ? r.json() : []),
    ]).then(async ([current, yearsResult, closed]) => {
      if (!yearsResult.ok) {
        // The years list itself failed to load — show a retry banner, never
        // the "no years exist yet" wizard, and leave whatever state was
        // already on screen alone rather than clearing it out from under the
        // admin.
        setLoadError('academicYears', 'Could not load academic years — try refreshing')
        return
      }
      clearLoadError('academicYears')

      const all = await yearsResult.data
      const allYears: { label: string; end_date: string }[] = Array.isArray(all) ? all : []
      const labels: string[] = allYears.map((y) => y.label)
      const cur: string = current?.label ?? labels[0] ?? ''
      setAcademicYears(labels)
      setAcademicYear(cur)
      const closedSet = new Set<string>(Array.isArray(closed) ? closed.map((c: { academic_year: string }) => c.academic_year) : [])
      setClosedYears(closedSet)

      // Show first-login wizard only now that we know the request genuinely
      // succeeded and the school genuinely has zero academic years.
      if (labels.length === 0) {
        setShowYearWizard(true)
        return
      }

      // Compute days until current year's end_date for 15-day banner
      const curYear = allYears.find(y => y.label === cur)
      if (curYear?.end_date && !closedSet.has(cur)) {
        const today = new Date(); today.setHours(0, 0, 0, 0)
        const end = new Date(curYear.end_date); end.setHours(0, 0, 0, 0)
        const diff = Math.ceil((end.getTime() - today.getTime()) / 86400000)
        setDaysUntilYearEnd(diff)
        setYearEndDate(curYear.end_date)
      } else {
        setDaysUntilYearEnd(null)
      }
    }).catch(() => {
      setLoadError('academicYears', 'Network error — could not load academic years')
    })
  }, [schoolId])

  useEffect(() => { loadAcademicYears() }, [loadAcademicYears])

  // ── Overview stats ───────────────────────────────────────────────────────────
  const loadPassout = useCallback(async () => {
    setPassoutLoading(true)
    try {
      const res = await fetch(`/api/fees/passout?school_id=${schoolId}`)
      if (res.ok) { clearLoadError('passout'); setPassoutData(await res.json()) }
      else setLoadError('passout', 'Could not load passout dues — try refreshing')
    } catch { setLoadError('passout', 'Network error — could not load passout dues') }
    finally { setPassoutLoading(false) }
  }, [schoolId])

  // Passout collect: load a passout student's open ledger entries, then open the payment form
  const [passoutCollectLoading, setPassoutCollectLoading] = useState<number | null>(null)
  const [passoutCollectError, setPassoutCollectError] = useState('')

  async function collectPassoutStudent(s: PassoutStudent) {
    setPassoutCollectLoading(s.student_id); setPassoutCollectError('')
    try {
      const res = await fetch(`/api/fees/ledger?school_id=${schoolId}&student_id=${s.student_id}&academic_year=passout`)
      if (!res.ok) { setPassoutCollectError('Could not load passout dues — please try again'); setPassoutCollectLoading(null); return }
      const entries: LedgerEntry[] = await res.json()
      const open = entries.filter(e => ['pending', 'partial', 'overdue'].includes(e.status))
      if (open.length === 0) { setPassoutCollectError('No outstanding dues found for this student'); setPassoutCollectLoading(null); return }
      // Reuse the existing counter collect flow: switch to Collect and hand the
      // synthesized row off via the shared store — Collect owns the collect-form
      // state (openStudent/collectChecked/payAmount/etc.) since the extraction.
      const row: StudentRow = {
        student_id: s.student_id, student_name: s.student_name, roll_number: s.roll_number,
        school_roll_number: s.school_roll_number ?? null, grade: s.grade, section: s.section,
        email: null, phone: null, parent_name: null, parent_phone: null, parent_email: null,
        student_status: 'left',
        total_billed: open.reduce((a, e) => a + Number(e.amount_due), 0),
        total_paid: 0,
        outstanding: s.outstanding,
        open_entries: open, all_entries: entries,
        has_overdue: open.some(e => e.status === 'overdue'), never_paid: false,
      }
      setActiveTab('collect' as Tab)
      useFeeStore.getState().requestCollect(row)
    } catch { setPassoutCollectError('Network error — could not load passout dues') }
    setPassoutCollectLoading(null)
  }

  // The Overview opens on the headline figures only (/api/fees/stats?scope=summary). The heavier
  // breakdowns — class-wise analysis, top defaulters, payment modes, recent payments, passout dues —
  // are fetched when the user presses "View details", then kept fresh on later refreshes.
  const [detailsLoaded, setDetailsLoaded]   = useState(false)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const detailsLoadedRef = useRef(false)

  const loadDetails = useCallback(async () => {
    if (!academicYear) return
    setDetailsLoading(true)
    try {
      const [detRes, pmtRes] = await Promise.all([
        fetch(`/api/fees/stats?school_id=${schoolId}&academic_year=${academicYear}&scope=details`),
        fetch(`/api/fees/payments?school_id=${schoolId}&academic_year=${encodeURIComponent(academicYear)}`),
      ])
      if (detRes.ok) {
        const dd = await detRes.json()
        setStats(prev => prev ? { ...prev, monthly_trend: dd.monthly_trend, top_defaulters: dd.top_defaulters, by_payment_mode: dd.by_payment_mode, by_class: dd.by_class } : prev)
        setGradeStats(Array.isArray(dd.by_class) ? dd.by_class : [])
        clearLoadError('stats')
        detailsLoadedRef.current = true; setDetailsLoaded(true)
      } else setLoadError('stats', 'Could not load the detailed breakdown — try again')
      if (pmtRes.ok) {
        const all = await pmtRes.json() as Array<RecentPayment & { payment_status?: string }>
        setRecentPayments(all.filter(p => p.payment_status === 'completed' || !p.payment_status).slice(0, 6))
      }
    } catch { setLoadError('stats', 'Network error — the detailed breakdown could not be loaded') }
    finally { setDetailsLoading(false) }
    loadPassout()
  }, [schoolId, academicYear, loadPassout])

  const loadStats = useCallback(async () => {
    if (!academicYear) return
    setStatsLoading(true)
    try {
      const statsRes = await fetch(`/api/fees/stats?school_id=${schoolId}&academic_year=${academicYear}&scope=summary`)
      if (statsRes.ok) {
        clearLoadError('stats')
        const sd = await statsRes.json()
        // keep any detail sections the user has already opened; otherwise start them empty
        setStats(prev => ({
          ...sd,
          monthly_trend: prev?.monthly_trend ?? [], top_defaulters: prev?.top_defaulters ?? [],
          by_payment_mode: prev?.by_payment_mode ?? [], by_class: prev?.by_class ?? [],
        }))
      } else setLoadError('stats', 'Could not load fee summary — try refreshing the page')
    } catch { setLoadError('stats', 'Network error — fee summary could not be loaded') }
    finally { setStatsLoading(false) }
    if (detailsLoadedRef.current) loadDetails()
  }, [schoolId, academicYear, loadDetails])

  // A different year is a different set of figures: collapse the details back to the button.
  useEffect(() => {
    detailsLoadedRef.current = false; setDetailsLoaded(false)
    setStats(null); setGradeStats([]); setRecentPayments([])
  }, [schoolId, academicYear])
  useEffect(() => { if (academicYear) loadStats() }, [loadStats, academicYear])

  // ── Setup: categories + structures + lock + amendments ───────────────────────
  const loadSetup = useCallback(async () => {
    if (!academicYear) return
    setSetupLoading(true)
    try {
      const [catRes, strRes, lockRes, amendRes, gradesRes] = await Promise.all([
        fetch(`/api/fees/categories?school_id=${schoolId}`),
        fetch(`/api/fees/structures?school_id=${schoolId}&academic_year=${academicYear}`),
        fetch(`/api/fees/structures/lock?school_id=${schoolId}&academic_year=${academicYear}`),
        fetch(`/api/fees/structures/amend?school_id=${schoolId}&academic_year=${academicYear}`),
        fetch(`/api/students?school_id=${schoolId}&grades_only=1`),
      ])
      const cats: FeeCategory[] = catRes.ok ? await catRes.json() : []
      const strs: FeeStructure[] = strRes.ok ? await strRes.json() : []
      const lock = lockRes.ok ? await lockRes.json() : null
      const amends: Amendment[] = amendRes.ok ? await amendRes.json() : []
      const grades: string[] = gradesRes.ok ? await gradesRes.json() : []
      setCategories(cats)
      setStructures(strs)
      setStructureLock(lock)
      setAmendments(amends)
      clearLoadError('setup')
      setEnrolledGrades(grades.length > 0 ? grades : null)
      const init: Record<string, string> = {}
      strs.forEach(s => { init[`${s.fee_category_id}_${s.grade}`] = String(s.amount) })
      setEditAmounts(init)
    } catch { setLoadError('setup', 'Network error — fee plan could not be loaded') }
    finally { setSetupLoading(false) }
  }, [schoolId, academicYear])

  // Only load the full setup payload (5 requests, one a JOIN across the whole
  // ledger table) once the Setup tab is actually visited — every other tab gets
  // the lightweight setup-status check below instead.
  useEffect(() => { if (activeTab === 'setup' && academicYear) loadSetup() }, [activeTab, loadSetup, academicYear])

  // Lightweight status check that feeds the Overview tab's setup-wizard banner —
  // see the setupStatus state comment above for why this replaced calling the
  // full loadSetup() on every tab.
  const loadSetupStatus = useCallback(async () => {
    if (!academicYear) return
    setSetupStatusLoading(true)
    try {
      const r = await fetch(`/api/fees/setup-status?school_id=${schoolId}&academic_year=${academicYear}`)
      setSetupStatus(r.ok ? await r.json() : null)
    } catch { setSetupStatus(null) }
    finally { setSetupStatusLoading(false) }
  }, [schoolId, academicYear])
  // Refetched when the year changes, and (via the effect below) whenever the Fee Plan data changes
  // — head added, amounts saved, bills generated, plan locked. Not on every tab switch: those are
  // the only things that change it, and the Fee Plan tab reports each one.
  useEffect(() => { if (academicYear) loadSetupStatus() }, [academicYear, loadSetupStatus])
  // Fee Plan edits (head added, amounts saved, bills generated, plan locked) reload the plan data
  // without changing tab; refresh the banner's status then too so it doesn't contradict the checklist.
  useEffect(() => { if (academicYear && activeTab === 'setup') loadSetupStatus() }, [categories, structures, structureLock, academicYear, activeTab, loadSetupStatus])

  // ── Setup actions ────────────────────────────────────────────────────────────
  // Generate bills only for students who have no ledger rows yet (safe after lock)
  // ── Fee Plan helpers ──────────────────────────────────────────────────────────

  // Create a fee head (from wizard) — does not navigate, refreshes list
  // Apply a group amount to all grades in that group for the managed fee
  // Save amounts for a single fee head (only that category's grades)
  // ── First-login year wizard: create the school's first academic year ────────────
  async function createFirstYear() {
    if (!wizLabel.trim() || !wizStart || !wizEnd) { setWizMsg('All fields are required'); return }
    setWizSaving(true); setWizMsg('')
    const r = await fetch('/api/academic-years', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: schoolId, label: wizLabel.trim(), start_date: wizStart, end_date: wizEnd, set_current: true }),
    })
    const d = await r.json()
    if (r.ok) {
      setShowYearWizard(false)
      loadAcademicYears()
    } else {
      setWizMsg(d.error || 'Failed to create year')
    }
    setWizSaving(false)
  }


  // ── Student Passbook helpers ────────────────────────────────────────────────
  async function loadPassbook(studentId: number) {
    setPbLoading(true); setPbErr('')
    setPbShowRevoked(false); setPbRevokedWaivers([])
    try {
      // Pass academic_year as context (marks current year), not as a filter — passbook shows all years
      const r = await fetch(`/api/fees/passbook?school_id=${schoolId}&student_id=${studentId}&academic_year=${academicYear}`)
      if (r.ok) { setPbData(await r.json()); setPbSection('bills') }
      else { const d = await r.json().catch(() => ({})); setPbErr(d.error || `Could not open passbook (HTTP ${r.status})`) }
    } catch { setPbErr('Network error while opening passbook') }
    setPbLoading(false)
  }

  function openCancel(paymentId: number, pmtAmount: number, ledgerBalance: number) {
    setCancelPmtId(paymentId); setCancelMode('cancel')
    setCancelReason(''); setCorrectAmount(''); setCancelMsg('')
    // max correctable = what's already free on the ledger + the amount being reversed
    setCancelPmtMaxCorrect(ledgerBalance + pmtAmount)
  }

  // Shared by the Passbook Modal (stays here) and FeePassbookTab (via the
  // waiverCorrect bundle) — was previously inlined separately at each render site.
  function openWaiverCorrect(waiver: { id: number; ledger_id: number; waiver_amount: number }) {
    const le = pbData?.ledger.find(e => e.id === waiver.ledger_id)
    setCancelWaiverId(waiver.id); setCancelWaiverMode('revoke')
    setCancelWaiverReason(''); setCorrectWaiverAmount(String(waiver.waiver_amount)); setCancelWaiverMsg('')
    setWaiverMaxCorrect(le ? Number(le.balance) + Number(waiver.waiver_amount) : null)
  }

  // origin: 'passbook' refreshes the passbook; 'counter' bumps the shared ledger
  // version — Collect's own effect re-derives the counter payment list from that.
  async function submitCancelCorrect(origin: 'passbook' | 'counter' = 'passbook') {
    if (!cancelPmtId) return
    if (!cancelReason.trim()) { setCancelMsg('Reason is required.'); return }
    if (cancelMode === 'correct' && !(parseFloat(correctAmount) > 0)) { setCancelMsg('Enter a valid corrected amount.'); return }
    if (cancelMode === 'correct' && cancelPmtMaxCorrect !== null && parseFloat(correctAmount) > cancelPmtMaxCorrect + 0.01) {
      setCancelMsg(`Amount cannot exceed ₹${cancelPmtMaxCorrect.toFixed(2)} (balance remaining on this bill)`); return
    }
    setCancelBusy(true); setCancelMsg('')
    const r = await fetch('/api/fees/payments/cancel', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payment_id: cancelPmtId, action: cancelMode, reason: cancelReason,
        done_by: adminName || 'Admin',
        ...(cancelMode === 'correct' ? { new_amount: parseFloat(correctAmount) } : {}),
      }),
    })
    const d = await r.json()
    if (r.ok) {
      setCancelMsg(cancelMode === 'correct'
        ? `✓ Corrected — new receipt ${d.new_receipt}`
        : `✓ Payment cancelled (₹${d.reversed_amount} reversed)`)
      setCancelPmtId(null)
      // Always refresh the school-wide figures (Overview, class-wise, reports-on-open)
      loadStats()
      bumpReports()
      if (origin === 'passbook' && pbData) {
        loadPassbook(pbData.student.id)
      } else if (origin === 'counter') {
        // Collect owns the ledger (and, via it, the counter payment list for the
        // currently open student) since the extraction — bump instead of calling in.
        bumpLedger()
      }
    } else {
      setCancelMsg(d.error || 'Failed')
    }
    setCancelBusy(false)
  }

  async function submitRevokeCorrectWaiver() {
    if (!cancelWaiverId) return
    if (!cancelWaiverReason.trim()) { setCancelWaiverMsg('Reason is required.'); return }
    if (cancelWaiverMode === 'correct' && !(parseFloat(correctWaiverAmount) > 0)) {
      setCancelWaiverMsg('Enter a valid corrected amount.'); return
    }
    if (cancelWaiverMode === 'correct' && waiverMaxCorrect !== null && parseFloat(correctWaiverAmount) > waiverMaxCorrect + 0.01) {
      setCancelWaiverMsg(`Amount cannot exceed ₹${waiverMaxCorrect.toFixed(2)} (balance on this bill)`); return
    }
    setCancelWaiverBusy(true); setCancelWaiverMsg('')
    try {
      let r: Response
      if (cancelWaiverMode === 'revoke') {
        r = await fetch(`/api/fees/waivers?id=${cancelWaiverId}&reason=${encodeURIComponent(cancelWaiverReason)}`, { method: 'DELETE' })
      } else {
        r = await fetch('/api/fees/waivers', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: cancelWaiverId, new_waiver_amount: parseFloat(correctWaiverAmount), reason: cancelWaiverReason }),
        })
      }
      const d = await r.json()
      if (r.ok) {
        setCancelWaiverMsg(cancelWaiverMode === 'correct' ? '✓ Waiver corrected' : '✓ Waiver revoked')
        setCancelWaiverId(null)
        loadStats()
        bumpLedger()
        if (pbData) loadPassbook(pbData.student.id)
        bumpReports()
      } else {
        setCancelWaiverMsg(d.error || 'Failed')
      }
    } catch { setCancelWaiverMsg('Network error') }
    setCancelWaiverBusy(false)
  }

  // Reprint the COMPLETE original receipt for a past transaction. One
  // payment can cover several fee categories at once — each category lands
  // as its own row in fee_payments (and so in pbPayments), all sharing the
  // same receipt_number. Reprinting from a single row used to print only
  // that one line under the shared receipt number, producing a document
  // that didn't match what was handed out at collection time. Group every
  // row with the same receipt_number first, so the reprint always matches
  // the original.
  function printReceiptByNumber(receiptNumber: string) {
    if (!pbData) return
    const rows = pbPayments.filter(p => p.receipt_number === receiptNumber && p.payment_status !== 'cancelled')
    if (rows.length === 0) return
    const s = pbData.student
    const first = rows[0] as PaymentRecord & { fee_head_name?: string; period_label?: string; category_name?: string }
    // Class as of the year this payment was for, not today's (a reprint must match the original)
    const cls = classForYear(s, pbData.class_by_year, first.bill_year)
    printDualCopyReceipt({
      school_name: branding.school_name || 'Fee Receipt', logo_url: branding.logo_url, logo_align: branding.logo_align, header_blocks: branding.receipt_header_blocks,
      student_name: s.name, roll_number: cls.school_roll_number ? String(cls.school_roll_number) : '', system_id: s.roll_number, grade: cls.grade, section: cls.section || '',
      parent_name: s.parent_name, receipt_number: receiptNumber,
      lines: rows.map(r => {
        const row = r as PaymentRecord & { fee_head_name?: string; period_label?: string; category_name?: string }
        return { label: row.fee_head_name || row.category_name || 'Fee', period: row.period_label || '', amount: row.amount }
      }),
      total_paid: rows.reduce((sum, r) => sum + Number(r.amount), 0),
      payment_mode: first.payment_mode, paid_date: first.paid_date,
      transaction_ref: first.transaction_ref, collected_by_name: first.collected_by_name, notes: first.notes,
    })
  }

  function printPassbookStatement() {
    if (!pbData) return
    const s = pbData.student
    const cls = classForYear(s, pbData.class_by_year, academicYear)
    // A statement is for the selected year: only that year's entries, with a running balance of its
    // own. (The full timeline spans every year — it would list e.g. next year's "Previous Year
    // Dues" bill as a charge in this one and carry the balance across years.)
    let running = 0
    const rows = pbData.timeline.filter(t => !t.academic_year || t.academic_year === academicYear).map(t => {
      running += Number(t.debit) - Number(t.credit)
      return `<tr>
      <td>${new Date(t.date).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' })}</td>
      <td>${t.description}</td>
      <td style="text-align:right">${t.debit > 0 ? '₹' + Number(t.debit).toLocaleString('en-IN') : ''}</td>
      <td style="text-align:right">${t.credit > 0 ? '₹' + Number(t.credit).toLocaleString('en-IN') : ''}</td>
      <td style="text-align:right">₹${Math.max(0, running).toLocaleString('en-IN')}</td>
    </tr>`
    }).join('')
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Statement ${escapeHtml(s.name)}</title>
<style>
  body{font-family:Arial,sans-serif;padding:32px;color:#222;max-width:820px;margin:0 auto}
  .hdr{text-align:center;border-bottom:2px solid #333;padding-bottom:14px;margin-bottom:18px}
  .hdr-row{position:relative}
  .hdr-row .hdr-logo{position:absolute;top:50%;transform:translateY(-50%)}
  .hdr-row .hdr-logo.left{left:0}.hdr-row .hdr-logo.right{right:0}
  .school{font-size:18px;font-weight:bold}
  .title{font-size:20px;font-weight:bold;margin-top:4px}.sub{font-size:13px;color:#555;margin-top:4px}
  .info{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px;font-size:13px}
  .sumbox{display:flex;gap:16px;margin-bottom:18px}
  .sumbox div{flex:1;border:1px solid #ddd;border-radius:8px;padding:10px;text-align:center}
  .sumbox .l{font-size:11px;color:#888}.sumbox .v{font-size:16px;font-weight:bold;margin-top:2px}
  table{width:100%;border-collapse:collapse;margin-top:8px}
  th{background:#f3f4f6;padding:8px;text-align:left;font-size:11px;border:1px solid #ddd}
  td{padding:7px 8px;font-size:12px;border:1px solid #eee}
  .ftr{margin-top:24px;text-align:center;font-size:11px;color:#aaa}
  @media print{body{padding:0}}
</style></head><body>
<div class="hdr">
  ${branding.logo_url && branding.logo_align === 'center' ? `<div style="text-align:center;margin-bottom:6px"><img src="${escapeHtml(branding.logo_url)}" style="height:56px;object-fit:contain" /></div>` : ''}
  <div class="hdr-row">
    ${branding.logo_url && branding.logo_align === 'left' ? `<img class="hdr-logo left" src="${escapeHtml(branding.logo_url)}" style="height:64px;object-fit:contain" />` : ''}
    <div class="school">${escapeHtml(branding.school_name || 'School')}</div>
    ${renderHeaderBlocks(branding.receipt_header_blocks)}
    <div class="title">Fee Statement (Passbook)</div>
    <div class="sub" style="overflow-wrap:anywhere">${escapeHtml(s.name)} · Grade ${escapeHtml(cls.grade)}${escapeHtml(cls.section || '')}${cls.school_roll_number ? ` · Roll ${escapeHtml(String(cls.school_roll_number))}` : ''} · System ID ${escapeHtml(s.roll_number)} · ${escapeHtml(academicYear)}</div>
    ${branding.logo_url && branding.logo_align === 'right' ? `<img class="hdr-logo right" src="${escapeHtml(branding.logo_url)}" style="height:64px;object-fit:contain" />` : ''}
  </div>
</div>
<div class="info">
  <div>Parent: ${s.parent_name || '—'}</div>
  <div>Phone: ${s.parent_phone || '—'}</div>
</div>
<div class="sumbox">
  <div><div class="l">Total Billed</div><div class="v">₹${Number(pbSummary.total_billed).toLocaleString('en-IN')}</div></div>
  <div><div class="l">Paid</div><div class="v">₹${Number(pbSummary.total_paid).toLocaleString('en-IN')}</div></div>
  <div><div class="l">Waived</div><div class="v">₹${Number(pbSummary.discretionary_waived ?? pbSummary.total_waived).toLocaleString('en-IN')}</div></div>
  ${Number(pbSummary.written_off) > 0 ? `<div><div class="l">Written off</div><div class="v">₹${Number(pbSummary.written_off).toLocaleString('en-IN')}</div></div>` : ''}
  <div><div class="l">Outstanding</div><div class="v">₹${Number(pbSummary.outstanding).toLocaleString('en-IN')}</div></div>
</div>
${Number(pbSummary.carried_forward) > 0 ? `<p style="font-size:11px;color:#92400e;margin:6px 0 10px">₹${Number(pbSummary.carried_forward).toLocaleString('en-IN')} of this year's bills was carried forward to the next year (listed below as "Carried forward" lines). It is not counted in Total Billed or Outstanding above.</p>` : ''}
<table><thead><tr><th>Date</th><th>Description</th><th style="text-align:right">Charge</th><th style="text-align:right">Paid</th><th style="text-align:right">Balance</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="ftr">Generated ${new Date().toLocaleString('en-IN')} · Computer-generated statement.</div>
</body></html>`
    const win = window.open('', '_blank', 'width=900,height=680')
    if (win) writeAndPrint(win, html)
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  function LoadErrorBanner({ sectionKey, onRetry }: { sectionKey: string; onRetry: () => void }) {
    const msg = loadErrors[sectionKey]
    if (!msg) return null
    return (
      <div className="flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="flex-shrink-0"><path d="M8 2L1.5 13.5h13L8 2z" stroke="var(--destructive)" strokeWidth="1.5" strokeLinejoin="round"/><path d="M8 7v3M8 11.5v.5" stroke="var(--destructive)" strokeWidth="1.5" strokeLinecap="round"/></svg>
        <span className="flex-1">{msg}</span>
        <button onClick={onRetry} className="text-xs font-semibold text-red-700 underline underline-offset-2 hover:text-red-900">Retry</button>
      </div>
    )
  }

  // ─── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">

      {/* ── First-login academic year gate ── */}
      {showYearWizard && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center text-blue-600 text-xl font-bold">1</div>
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Create your Academic Year</h2>
                <p className="text-sm text-gray-500">Required before using any school features</p>
              </div>
            </div>
            <p className="text-sm text-gray-600 bg-amber-50 border border-amber-200 rounded-lg p-3">
              Every fee, attendance, and exam record is tied to an academic year. Set yours up now to get started.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Year Label (e.g. 2025-26)</label>
                <input data-testid="wizard-year-label" value={wizLabel} onChange={e => setWizLabel(e.target.value)}
                  placeholder="2025-26" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Start Date</label>
                  <input data-testid="wizard-start-date" type="date" value={wizStart} onChange={e => setWizStart(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">End Date</label>
                  <input data-testid="wizard-end-date" type="date" value={wizEnd} onChange={e => setWizEnd(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" />
                </div>
              </div>
              {wizMsg && <p className="text-sm text-red-600">{wizMsg}</p>}
              <button data-testid="wizard-create-year" onClick={createFirstYear} disabled={wizSaving}
                className="w-full bg-primary text-white py-2.5 rounded-lg font-medium text-sm hover:bg-primary-strong disabled:opacity-50">
                {wizSaving ? 'Creating…' : 'Create Academic Year & Continue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Fee Management</h1>
          <p className="text-sm text-gray-500 mt-0.5">Collect payments, manage structures, verify online payments</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            data-testid="btn-header-collect"
            onClick={() => setActiveTab('collect' as Tab)}
            className="text-sm bg-primary text-white px-4 py-1.5 rounded-lg font-medium hover:bg-primary-strong flex items-center gap-1.5"
          >
            <Glyph name="rupee" /> Collect
            {pendingPayments.length > 0 && (
              <span className="text-xs bg-white/20 rounded-full px-1.5 py-0.5">{pendingPayments.length}</span>
            )}
          </button>
          <select
            value={academicYear}
            onChange={e => {
              setAcademicYear(e.target.value)
              // Reset view state that is year-scoped
              setPbData(null); setPbErr('')
              // Collect resets its own year-scoped state (open student, collect form)
              // via its own effect on the academicYear prop — see FeeCollectTab.
            }}
            className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-primary/25"
          >
            {academicYears.map(y => (
              <option key={y} value={y}>{y}{closedYears.has(y) ? ' (Closed)' : ''}</option>
            ))}
          </select>
        </div>
      </div>

      <LoadErrorBanner sectionKey="academicYears" onRetry={loadAcademicYears} />

      {/* ── Approaching / overdue year-end banner ── */}
      {daysUntilYearEnd !== null && daysUntilYearEnd <= 15 && !closedYears.has(academicYear) && (
        daysUntilYearEnd < 0 ? (
          <div data-testid="year-end-banner" className="flex items-start gap-3 bg-red-50 border border-red-300 rounded-xl px-4 py-3">
            <span className="text-red-500 text-lg mt-0.5"><Glyph name="warning" /></span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-red-800">
                {`Academic year ${academicYear} ended ${Math.abs(daysUntilYearEnd)} day${Math.abs(daysUntilYearEnd) === 1 ? '' : 's'} ago (${yearEndDate}) — please close it out`}
              </p>
              <p className="text-xs text-red-700 mt-0.5">This year is past its end date and still open. Close it out to lock the ledger and roll over balances.</p>
            </div>
            <div className="flex gap-2 flex-shrink-0">
              <button data-testid="banner-extend" onClick={() => setActiveTab('yearend' as Tab)}
                className="text-xs bg-white border border-red-300 text-red-700 px-3 py-1.5 rounded-lg hover:bg-red-50 font-medium">
                Extend / Close
              </button>
            </div>
          </div>
        ) : (
          <div data-testid="year-end-banner" className="flex items-start gap-3 bg-amber-50 border border-amber-300 rounded-xl px-4 py-3">
            <span className="text-amber-500 text-lg mt-0.5"><Glyph name="warning" /></span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-amber-800">
                {daysUntilYearEnd === 0
                  ? `Academic year ${academicYear} ends today (${yearEndDate})`
                  : `Academic year ${academicYear} ends in ${daysUntilYearEnd} day${daysUntilYearEnd === 1 ? '' : 's'} — ${yearEndDate}`}
              </p>
              <p className="text-xs text-amber-700 mt-0.5">Collect outstanding fees before year-end. You can extend the due date or close the year.</p>
            </div>
            <div className="flex gap-2 flex-shrink-0">
              <button data-testid="banner-extend" onClick={() => setActiveTab('yearend' as Tab)}
                className="text-xs bg-white border border-amber-300 text-amber-700 px-3 py-1.5 rounded-lg hover:bg-amber-50 font-medium">
                Extend / Close
              </button>
            </div>
          </div>
        )
      )}

      {/* ── 5-step setup wizard (shown when there are no bills yet) ── */}
      {!setupWizardDismissed && academicYear && !closedYears.has(academicYear) && !statsLoading && !setupStatusLoading && setupStatus && (
        (() => {
          const step1Done = true // year exists
          const step2Done = setupStatus.has_categories
          const step3Done = setupStatus.amounts_complete
          const step4Done = (stats?.summary?.total_due ?? 0) > 0
          const step5Done = setupStatus.is_locked
          const allDone = step1Done && step2Done && step3Done && step4Done && step5Done
          if (allDone) return null
          const steps = [
            { n: 1, label: 'Academic Year', done: step1Done, tab: null as Tab | null },
            { n: 2, label: 'Fee Heads',     done: step2Done, tab: 'setup' as Tab },
            { n: 3, label: 'Set Amounts',   done: step3Done, tab: 'setup' as Tab },
            { n: 4, label: 'Generate Bills', done: step4Done, tab: 'setup' as Tab },
            { n: 5, label: 'Lock Plan',     done: step5Done, tab: 'setup' as Tab },
          ]
          const nextStep = steps.find(s => !s.done)
          return (
            <div data-testid="setup-wizard" className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-semibold text-blue-800">Fee Setup — {nextStep ? `Step ${nextStep.n} of 5: ${nextStep.label}` : 'Almost done!'}</p>
                <button onClick={() => setSetupWizardDismissed(true)} className="text-xs text-blue-400 hover:text-primary-strong">Dismiss</button>
              </div>
              <div className="flex items-center gap-1">
                {steps.map((s, i) => (
                  <div key={s.n} className="flex items-center gap-1 flex-1">
                    <div className={`flex items-center gap-1.5 flex-1 ${s.tab && !s.done ? 'cursor-pointer' : ''}`}
                      onClick={() => { if (s.tab && !s.done) setActiveTab(s.tab) }}>
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                        s.done ? 'bg-green-500 text-white' : s.n === (nextStep?.n ?? 0) ? 'bg-primary text-white' : 'bg-gray-200 text-gray-500'
                      }`}>{s.done ? '✓' : s.n}</div>
                      <span className={`text-xs hidden sm:inline ${s.done ? 'text-green-700 line-through' : s.n === (nextStep?.n ?? 0) ? 'text-blue-700 font-medium' : 'text-muted-foreground'}`}>{s.label}</span>
                    </div>
                    {i < steps.length - 1 && <div className={`h-0.5 flex-1 mx-1 ${s.done ? 'bg-green-400' : 'bg-gray-200'}`} />}
                  </div>
                ))}
              </div>
              {nextStep?.tab && (
                <button onClick={() => setActiveTab(nextStep.tab!)} className="mt-3 text-xs bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary-strong">
                  Go to {nextStep.label} →
                </button>
              )}
            </div>
          )
        })()
      )}

      {/* Tabs — daily use (Overview, Ledger) stay visible; the rest live under "More" */}
      {(() => {
        const mainTabs = [
          { key: 'overview', label: 'Overview' },
          { key: 'collect',  label: pendingPayments.length > 0 ? `Ledger ● ${pendingPayments.length}` : 'Ledger' },
        ] as const
        const moreTabs = [
          { key: 'setup',    label: 'Fee Plan' },
          { key: 'students', label: 'Student Passbook' },
          { key: 'reports',  label: 'Reports' },
          { key: 'yearend',  label: 'Year-End' },
          { key: 'archive',  label: 'Past Records' },
          { key: 'leavers',  label: 'Leavers & Dues' },
        ] as const
        return (
          <div className="relative z-30 flex flex-wrap gap-1 border-b border-gray-200 items-center">
            {mainTabs.map(t => (
              <button
                key={t.key}
                data-testid={`tab-${t.key}`}
                onClick={() => { setActiveTab(t.key as Tab); setMoreTabsOpen(false) }}
                className={`px-4 py-2.5 text-sm font-bold rounded-t-lg transition-colors ${
                  activeTab === t.key
                    ? 'text-blue-700 bg-blue-50 border-b-2 border-blue-600'
                    : t.key === 'collect' && pendingPayments.length > 0
                      ? 'text-red-600 hover:bg-red-50'
                      : 'text-gray-700 hover:text-gray-900 hover:bg-gray-50'
                }`}
              >
                {t.label}
              </button>
            ))}
            {openedTabs.map(k => {
              const t = moreTabs.find(m => m.key === k)
              if (!t) return null
              return (
                <div key={k} className={`flex items-center rounded-t-lg ${activeTab === k ? 'bg-blue-50 border-b-2 border-blue-600' : 'hover:bg-gray-50'}`}>
                  <button data-testid={`tab-open-${k}`} onClick={() => { setActiveTab(k); setMoreTabsOpen(false) }}
                    className={`pl-4 pr-2 py-2.5 text-sm font-bold ${activeTab === k ? 'text-blue-700' : 'text-gray-700'}`}>{t.label}</button>
                  <button data-testid={`tab-close-${k}`} aria-label={`Close ${t.label}`} title="Close tab"
                    onClick={() => { setOpenedTabs(o => o.filter(x => x !== k)); if (activeTab === k) setActiveTab('overview') }}
                    className="pr-3 pl-1 py-2.5 text-muted-foreground hover:text-gray-700 text-base leading-none">×</button>
                </div>
              )
            })}
            <div className="sm:relative" ref={moreTabsRef}>
              <button
                data-testid="tab-more"
                onClick={() => setMoreTabsOpen(o => !o)}
                onKeyDown={e => { if (e.key === 'Escape') setMoreTabsOpen(false) }}
                aria-haspopup="menu" aria-expanded={moreTabsOpen}
                className={`px-4 py-2.5 text-sm font-bold rounded-t-lg transition-colors ${
                  moreTabsOpen ? 'text-gray-900 bg-gray-100' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
                }`}
              >
                More <span className="text-xs">▾</span>
              </button>
              {moreTabsOpen && (
                <>
                  <div role="menu" className="absolute left-0 max-sm:left-auto max-sm:right-0 top-full mt-1 z-50 w-52 bg-white border border-gray-200 rounded-xl shadow-lg py-1">
                    {moreTabs.map(t => (
                      <button
                        key={t.key}
                        role="menuitem"
                        data-testid={`tab-${t.key}`}
                        onClick={() => { setOpenedTabs(o => o.includes(t.key) ? o : [...o, t.key]); setActiveTab(t.key as Tab); setMoreTabsOpen(false) }}
                        className={`w-full text-left px-4 py-2 text-sm hover:bg-gray-50 ${activeTab === t.key ? 'font-bold text-blue-700 bg-blue-50' : 'text-gray-700'}`}
                      >
                        {activeTab === t.key ? '✓ ' : ''}{t.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )
      })()}

      {/* ═══ OVERVIEW ═══════════════════════════════════════════════════════════ */}
      {activeTab === 'overview' && (
        <FeeOverviewTab
          schoolId={schoolId} academicYear={academicYear}
          academicYears={academicYears} closedYears={closedYears}
          stats={stats} statsLoading={statsLoading} statsError={loadErrors.stats}
          gradeStats={gradeStats} recentPayments={recentPayments}
          passoutData={passoutData} passoutLoading={passoutLoading} passoutError={loadErrors.passout}
          passoutCollectLoading={passoutCollectLoading} passoutCollectError={passoutCollectError}
          detailsLoaded={detailsLoaded} detailsLoading={detailsLoading} onLoadDetails={loadDetails}
          onRetryStats={loadStats} onRetryPassout={loadPassout}
          onCollectPassout={collectPassoutStudent}
          onGoToCollect={() => setActiveTab('collect' as Tab)}
          onGoToYearEnd={() => setActiveTab('yearend' as Tab)}
          onGoToReports={() => setActiveTab('reports' as Tab)}
          onGoToSetup={() => setActiveTab('setup' as Tab)}
        />
      )}


      {/* ═══ FEE PLAN ════════════════════════════════════════════════════════════ */}
      {setupVisited && (
        <div hidden={activeTab !== 'setup'}>
          <FeeSetupTab
            schoolId={schoolId} academicYear={academicYear} academicYears={academicYears}
            adminName={adminName} hasOnlinePayments={hasOnlinePayments}
            stats={stats} setupLoading={setupLoading} setupError={loadErrors.setup}
            categories={categories} setCategories={setCategories}
            structures={structures} structureLock={structureLock} amendments={amendments}
            enrolledGrades={enrolledGrades} editAmounts={editAmounts} setEditAmounts={setEditAmounts}
            onRetrySetup={loadSetup} onSetupChanged={loadSetup} onStatsChanged={loadStats}
          />
        </div>
      )}


      {/* ═══ STUDENT PASSBOOK ════════════════════════════════════════════════════ */}
      {passbookVisited && (
        <div hidden={activeTab !== 'students'}>
          <FeePassbookTab
            schoolId={schoolId} academicYear={academicYear} isActive={activeTab === 'students'}
            passbook={{
              data: pbData, loading: pbLoading, err: pbErr, section: pbSection, setSection: setPbSection,
              summary: pbSummary, yearOnly: pbYearOnly, payments: pbPayments, receipts: pbReceipts,
              waivers: pbWaivers, timeline: pbTimeline,
            }}
            onLoad={loadPassbook}
            onClose={() => setPbData(null)}
            onPrintReceipt={printReceiptByNumber}
            onPrintStatement={printPassbookStatement}
            cancelCorrect={{
              pmtId: cancelPmtId, mode: cancelMode, reason: cancelReason, amount: correctAmount,
              busy: cancelBusy, msg: cancelMsg, maxCorrect: cancelPmtMaxCorrect,
              setMode: setCancelMode, setReason: setCancelReason, setAmount: setCorrectAmount, setPmtId: setCancelPmtId,
              open: openCancel, submit: submitCancelCorrect,
            }}
            waiverCorrect={{
              waiverId: cancelWaiverId, mode: cancelWaiverMode, reason: cancelWaiverReason, amount: correctWaiverAmount,
              busy: cancelWaiverBusy, msg: cancelWaiverMsg, maxCorrect: waiverMaxCorrect,
              setMode: setCancelWaiverMode, setReason: setCancelWaiverReason, setAmount: setCorrectWaiverAmount,
              setMsg: setCancelWaiverMsg, setWaiverId: setCancelWaiverId,
              open: openWaiverCorrect, submit: submitRevokeCorrectWaiver,
            }}
          />
        </div>
      )}

      {/* ═══ REPORTS ═════════════════════════════════════════════════════════════ */}
      {reportsVisited && (
        <div hidden={activeTab !== 'reports'}>
          <FeeReportsTab schoolId={schoolId} academicYear={academicYear} adminName={adminName} />
        </div>
      )}

      {/* ═══ YEAR-END ════════════════════════════════════════════════════════════ */}
      {yearEndVisited && (
        <div hidden={activeTab !== 'yearend'}>
          <FeeYearEndTab
            schoolId={schoolId} academicYear={academicYear} adminName={adminName} branding={branding}
            onGoToSetup={() => setActiveTab('setup' as Tab)}
            onGoToYearRollover={() => onGoToYearRollover?.()}
            onStatsChanged={loadStats} onLedgerChanged={bumpLedger}
            onAcademicYearsChanged={loadAcademicYears} onPassoutChanged={loadPassout}
            onCollectYear={year => viewArchiveYear(year, 'collect')}
          />
        </div>
      )}

      {/* ═══ COLLECTION ══════════════════════════════════════════════════════════ */}
      {collectVisited && (
        <div hidden={activeTab !== 'collect'}>
          <FeeCollectTab
            schoolId={schoolId} academicYear={academicYear} adminName={adminName} branding={branding}
            hasOnlinePayments={hasOnlinePayments} isActive={activeTab === 'collect'}
            onStatsChanged={loadStats} onPassoutChanged={loadPassout}
            onOpenPassbook={(studentId) => { loadPassbook(studentId); setShowPassbookModal(true); setPbSection('payments') }}
            cancelCorrect={{
              pmtId: cancelPmtId, mode: cancelMode, reason: cancelReason, amount: correctAmount,
              busy: cancelBusy, msg: cancelMsg, maxCorrect: cancelPmtMaxCorrect,
              setMode: setCancelMode, setReason: setCancelReason, setAmount: setCorrectAmount, setPmtId: setCancelPmtId,
              open: openCancel, submit: submitCancelCorrect,
            }}
          />
        </div>
      )}

      {/* ══ PAST RECORDS (ARCHIVE) ═══════════════════════════════════════════════ */}
      {archiveVisited && (
        <div hidden={activeTab !== 'archive'}>
          <FeeArchiveTab schoolId={schoolId} onViewYear={viewArchiveYear} />
        </div>
      )}

      {/* ══ LEAVERS & DUES ════════════════════════════════════════════════════════ */}
      {leaversVisited && (
        <div hidden={activeTab !== 'leavers'}>
          <FeeLeaversTab schoolId={schoolId} onCollect={collectRemovedStudent}
            onOpenPassbook={(studentId) => { loadPassbook(studentId); setShowPassbookModal(true); setPbSection('payments') }} />
        </div>
      )}

      {/* ══ Passbook Modal ══════════════════════════════════════════════════════ */}
      {showPassbookModal && (
        <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => { setShowPassbookModal(false); setPbData(null); setCancelPmtId(null) }}>
          <div className="bg-white w-full sm:rounded-2xl sm:max-w-2xl max-h-[92vh] flex flex-col shadow-2xl"
            onClick={e => e.stopPropagation()}>

            {/* Modal header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
              <div>
                {pbData ? (
                  <>
                    <p className="text-base font-bold text-gray-900">{pbData.student.name}</p>
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      Gr.{classForYear(pbData.student, pbData.class_by_year, academicYear).grade}{classForYear(pbData.student, pbData.class_by_year, academicYear).section}
                      {classForYear(pbData.student, pbData.class_by_year, academicYear).school_roll_number ? ` · Roll ${classForYear(pbData.student, pbData.class_by_year, academicYear).school_roll_number}` : ''}{pbData.student.roll_number ? ` · System ID ${pbData.student.roll_number}` : ''}
                      {pbData.student.parent_name ? ` · Parent: ${pbData.student.parent_name}` : ''}
                    </p>
                  </>
                ) : (
                  <p className="text-base font-bold text-gray-900">Payment History</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {pbData && (
                  <button onClick={printPassbookStatement}
                    className="text-xs border border-gray-200 text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-50">
                    <Glyph name="print" /> Statement
                  </button>
                )}
                <button onClick={() => { setShowPassbookModal(false); setPbData(null); setCancelPmtId(null) }}
                  className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-muted-foreground hover:text-gray-600 text-xl leading-none">×</button>
              </div>
            </div>

            {/* Student personal details */}
            {pbData && (
              <div data-testid="passbook-student-details" className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 px-5 py-3 border-b border-gray-100 flex-shrink-0 text-xs">
                {[
                  { l: 'Status', v: pbData.student.status ? pbData.student.status.charAt(0).toUpperCase() + pbData.student.status.slice(1) : '' },
                  { l: 'Parent / Guardian', v: pbData.student.parent_name },
                  { l: 'Parent phone', v: pbData.student.parent_phone },
                  { l: 'Parent email', v: pbData.student.parent_email },
                  { l: 'Student phone', v: pbData.student.phone },
                  { l: 'Student email', v: pbData.student.email },
                ].map(d => (
                  <div key={d.l} className="min-w-0">
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">{d.l}</p>
                    <p className="text-gray-800 font-medium [overflow-wrap:anywhere]">{d.v || '—'}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Summary bar */}
            {pbData && (
              <div className={`grid grid-cols-2 ${pbSummary.written_off ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} gap-3 px-5 py-3 bg-gray-50 border-b border-gray-100 flex-shrink-0`}>
                {[
                  { l: 'Total Billed', v: pbSummary.total_billed, c: 'text-gray-800' },
                  { l: 'Paid',         v: pbSummary.total_paid,    c: 'text-green-700' },
                  { l: 'Waived',       v: pbSummary.discretionary_waived,  c: 'text-purple-700' },
                  ...(pbSummary.written_off ? [{ l: 'Written off', v: pbSummary.written_off, c: 'text-amber-700' }] : []),
                  { l: 'Outstanding',  v: pbSummary.outstanding,   c: 'text-red-600' },
                ].map(s => (
                  <div key={s.l} className="text-center">
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">{s.l}</p>
                    <p className={`text-base font-bold mt-0.5 ${s.c}`}>{fmt(s.v)}</p>
                  </div>
                ))}
                {pbSummary.carried_forward ? <p className="col-span-full text-center text-xs text-muted-foreground">{fmt(pbSummary.carried_forward)} moved to the next year's bills — not counted in Billed.</p> : null}
                {(() => { const c = carriedBilled((pbYearGroup?.entries ?? [])); return c > 0 ? <p data-testid="passbook-carried-in" className="col-span-full text-center text-[11px] text-amber-700">Billed includes {fmt(c)} carried in from earlier years.</p> : null })()}
              </div>
            )}

            {/* Section tabs */}
            {pbData && (
              <div className="flex gap-1 px-5 py-2 border-b border-gray-100 bg-white flex-shrink-0">
                {([
                  { key: 'bills',    label: `Bills (${pbYearOnly.reduce((s, y) => s + y.entries.length, 0)})` },
                  { key: 'payments', label: `Payments (${pbPayments.length})` },
                  { key: 'waivers',  label: `Waivers (${pbWaivers.length})` },
                  { key: 'timeline', label: 'Timeline' },
                  { key: 'receipts', label: `Print Receipts (${pbReceipts.length})` },
                ] as const).map(v => (
                  <button key={v.key} onClick={() => setPbSection(v.key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                      pbSection === v.key ? 'bg-primary text-white' : 'text-gray-500 hover:bg-gray-100'
                    }`}>
                    {v.label}
                  </button>
                ))}
              </div>
            )}

            {/* Scrollable body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
              {pbLoading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                  <Loading label="Loading payment history…" inline />
                </div>
              ) : pbErr ? (
                <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-600">{pbErr}</div>
              ) : pbData ? (
                <>
                  {/* Bills */}
                  {pbSection === 'bills' && (
                    <div className="space-y-3">
                      {pbData.prior_unresolved.length > 0 && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-start gap-3">
                          <svg className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
                          <div>
                            <p className="text-xs font-semibold text-amber-700">Prior Year Dues Unresolved</p>
                            <p className="text-xs text-amber-600 mt-0.5">
                              {pbData.prior_unresolved.map(y => `${y.academic_year}: ${fmt(y.outstanding)} outstanding`).join(' · ')}
                            </p>
                          </div>
                        </div>
                      )}
                      {!pbData || pbData.ledger_by_year.length === 0
                        ? <div className="bg-white rounded-2xl border border-border p-8 text-center text-sm text-muted-foreground shadow-xs">No bills recorded.</div>
                        : pbData.ledger_by_year.map(yearGroup => (
                          <div key={yearGroup.academic_year} className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
                            <div className="px-4 py-2 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
                              <span className="text-xs font-bold text-gray-600">{yearGroup.academic_year}</span>
                              <div className="flex gap-3 text-xs text-muted-foreground">
                                <span>Billed <span className="font-semibold text-gray-700">{fmt(yearGroup.total_billed)}</span></span>
                                <span>Paid <span className="font-semibold text-green-600">{fmt(yearGroup.total_paid)}</span></span>
                                {yearGroup.outstanding > 0 && <span>Due <span className="font-semibold text-red-600">{fmt(yearGroup.outstanding)}</span></span>}
                              </div>
                            </div>
                            <table className="w-full text-sm">
                              <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                  <th className="text-left px-4 py-2 font-semibold text-gray-500 text-xs">Fee</th>
                                  <th className="text-right px-4 py-2 font-semibold text-gray-500 text-xs">Billed</th>
                                  <th className="text-right px-4 py-2 font-semibold text-gray-500 text-xs">Paid</th>
                                  <th className="text-left px-4 py-2 font-semibold text-gray-500 text-xs">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-50">
                                {yearGroup.entries.map(e => (
                                  <tr key={e.id} className="hover:bg-gray-50">
                                    <td className="px-4 py-2.5 text-gray-700">
                                      <span className={`inline-block w-2 h-2 rounded-full mr-1.5 ${feeColors(e.category_name).dot}`} aria-hidden="true" /><span className={`font-semibold ${feeColors(e.category_name).text}`}>{e.category_name}</span> · <span className="text-muted-foreground">{e.period_label}</span>
                                      {e.source_academic_year && (
                                        <span className="ml-2 text-xs bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded font-medium" title={`Carried from ${e.source_academic_year}`}>↩ {e.source_academic_year}</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-2.5 text-right text-gray-700">{fmt(e.amount_due)}</td>
                                    <td className="px-4 py-2.5 text-right text-green-600">{fmt(e.amount_paid)}</td>
                                    <td className="px-4 py-2.5"><span className={`text-xs px-2 py-0.5 rounded-full capitalize font-medium ${STATUS_COLORS[e.status as keyof typeof STATUS_COLORS] || ''}`}>{e.status}</span></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ))
                      }
                    </div>
                  )}

                  {/* Payments */}
                  {pbSection === 'payments' && (
                    <div className="space-y-3">
                      {(pbData?.pending_payments.length ?? 0) > 0 && (
                        <div className="bg-yellow-50 border border-yellow-200 rounded-xl overflow-hidden">
                          <div className="px-4 py-2 border-b border-yellow-100"><p className="text-xs font-semibold text-yellow-700 uppercase">Pending / Rejected</p></div>
                          <div className="divide-y divide-yellow-100">
                            {pbData!.pending_payments.map(p => (
                              <div key={p.id} className="px-4 py-2.5 flex items-center justify-between">
                                <div>
                                  <p className="text-sm text-gray-700 font-mono">{p.receipt_number}</p>
                                  <p className="text-xs text-muted-foreground">{p.paid_date} · {p.payment_mode.toUpperCase()}{p.rejection_reason ? ` · Rejected: ${p.rejection_reason}` : ''}</p>
                                </div>
                                <div className="text-right">
                                  <p className="text-sm font-bold text-gray-700">{fmt(p.amount)}</p>
                                  <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${p.payment_status === 'rejected' ? 'bg-red-100 text-red-600' : 'bg-yellow-100 text-yellow-700'}`}>
                                    {p.payment_status === 'rejected' ? 'Rejected' : 'Pending'}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {pbPayments.length === 0
                        ? <p className="text-sm text-muted-foreground text-center py-8">No payments recorded for {academicYear}.</p>
                        : pbPayments.map(p => {
                          const isCancelled = p.payment_status === 'cancelled'
                          return (
                            <Fragment key={p.id}>
                              <div className={`rounded-xl border px-4 py-3 ${isCancelled ? 'bg-gray-50 border-gray-100 opacity-60' : 'bg-white border-gray-100'}`}>
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-mono text-xs font-semibold text-indigo-600">{p.receipt_number}</span>
                                      {isCancelled && <span className="text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full font-medium">Cancelled</span>}
                                    </div>
                                    <p className={`text-lg font-bold mt-0.5 ${isCancelled ? 'text-muted-foreground line-through' : 'text-gray-900'}`}>{fmt(p.amount)}</p>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                      {fmtDate(p.paid_date)} · <span className="capitalize">{p.payment_mode}</span>
                                      {p.collected_by_name ? ` · ${p.collected_by_name}` : ''}
                                      {p.transaction_ref ? ` · Ref: ${p.transaction_ref}` : ''}
                                    </p>
                                    {p.notes && <p className="text-xs text-muted-foreground mt-0.5 italic">{p.notes}</p>}
                                  </div>
                                  {!isCancelled && p.payment_status === 'completed' && (
                                    <div className="flex gap-2 flex-shrink-0">
                                      {cancelPmtId === p.id
                                        ? <button data-testid={`btn-modal-payment-close-${p.id}`} onClick={() => setCancelPmtId(null)} className="text-xs text-muted-foreground hover:text-gray-600 px-2">Close</button>
                                        : <button data-testid={`btn-modal-payment-cancel-correct-${p.id}`} onClick={() => {
                                            const le = pbData?.ledger.find(e => e.id === p.ledger_id)
                                            openCancel(p.id, Number(p.amount), le ? Number(le.balance) : 0)
                                          }} className="text-xs border border-red-200 text-red-500 px-2.5 py-1 rounded-lg hover:bg-red-50">Cancel / Correct</button>
                                      }
                                    </div>
                                  )}
                                </div>

                                {/* Inline cancel/correct form */}
                                {cancelPmtId === p.id && (
                                  <div className="mt-3 pt-3 border-t border-amber-100 bg-amber-50 -mx-4 -mb-3 px-4 pb-3 rounded-b-xl space-y-2">
                                    <div className="flex gap-2">
                                      <button data-testid={`btn-modal-payment-mode-cancel-${p.id}`} onClick={() => setCancelMode('cancel')}
                                        className={`flex-1 text-xs py-1.5 rounded-lg border transition-colors font-medium ${cancelMode === 'cancel' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-gray-600 border-gray-200'}`}>Cancel Payment</button>
                                      <button data-testid={`btn-modal-payment-mode-correct-${p.id}`} onClick={() => { setCancelMode('correct'); setCorrectAmount(String(p.amount)) }}
                                        className={`flex-1 text-xs py-1.5 rounded-lg border transition-colors font-medium ${cancelMode === 'correct' ? 'bg-primary text-white border-primary' : 'bg-white text-gray-600 border-gray-200'}`}>Correct Amount</button>
                                    </div>
                                    <div className="bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-800">
                                      {cancelMode === 'cancel'
                                        ? <><Glyph name="warning" /> Reverses <strong>{fmt(p.amount)}</strong> from the ledger. Receipt stays on record marked cancelled.</>
                                        : <><Glyph name="warning" /> Cancels {p.receipt_number} and records a new payment with the corrected amount.</>}
                                    </div>
                                    {cancelMode === 'correct' && (
                                      <input data-testid={`input-modal-payment-correct-amount-${p.id}`} type="number" min="0" value={correctAmount} onChange={e => setCorrectAmount(e.target.value)}
                                        placeholder="Corrected amount (₹)"
                                        className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm" />
                                    )}
                                    <input data-testid={`input-modal-payment-reason-${p.id}`} type="text" value={cancelReason} onChange={e => setCancelReason(e.target.value)}
                                      placeholder="Reason (required)" className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm" />
                                    {cancelMsg && <p className={`text-xs font-medium ${cancelMsg.startsWith('✓') ? 'text-green-600' : 'text-red-600'}`}>{cancelMsg}</p>}
                                    <div className="flex gap-2">
                                      <button data-testid={`btn-modal-payment-confirm-${p.id}`} onClick={() => submitCancelCorrect('passbook')} disabled={cancelBusy || !cancelReason.trim()}
                                        className={`text-sm text-white px-4 py-1.5 rounded-lg font-medium disabled:opacity-50 ${cancelMode === 'cancel' ? 'bg-red-600 hover:bg-red-700' : 'bg-primary hover:bg-primary-strong'}`}>
                                        {cancelBusy ? 'Working…' : cancelMode === 'cancel' ? `Confirm Cancel` : 'Confirm Correction'}
                                      </button>
                                      <button data-testid={`btn-modal-payment-close-form-${p.id}`} onClick={() => setCancelPmtId(null)} className="text-sm text-gray-500 px-3 py-1.5">Close</button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </Fragment>
                          )
                        })
                      }
                    </div>
                  )}

                  {/* Print Receipts — one row per actual receipt_number, reprinting the
                      complete original receipt rather than a single fee line. */}
                  {pbSection === 'receipts' && (
                    <div className="space-y-2">
                      {pbReceipts.length === 0
                        ? <p className="text-sm text-muted-foreground text-center py-8">No receipts for {academicYear}.</p>
                        : pbReceipts.map(r => (
                          <div key={r.receipt_number} className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 ${r.cancelled ? 'bg-gray-50 border-gray-100 opacity-60' : 'bg-white border-gray-100'}`}>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs font-semibold text-indigo-600">{r.receipt_number}</span>
                                {r.cancelled && <span className="text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full font-medium">Cancelled</span>}
                              </div>
                              <p className={`text-lg font-bold mt-0.5 ${r.cancelled ? 'text-muted-foreground line-through' : 'text-gray-900'}`}>{fmt(r.total)}</p>
                              <p className="text-xs text-muted-foreground mt-0.5">{fmtDate(r.paid_date)} · {r.lineCount} {r.lineCount === 1 ? 'item' : 'items'}</p>
                            </div>
                            {!r.cancelled && (
                              <button onClick={() => printReceiptByNumber(r.receipt_number)}
                                className="text-xs border border-gray-200 text-gray-500 px-2.5 py-1 rounded-lg hover:bg-gray-50 flex-shrink-0"><Glyph name="print" /> Print</button>
                            )}
                          </div>
                        ))
                      }
                    </div>
                  )}

                  {/* Waivers */}
                  {pbSection === 'waivers' && (
                    <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
                      <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between">
                        <p className="text-sm font-semibold text-gray-700">Waivers — {academicYear}</p>
                        <button
                          data-testid="btn-modal-show-revoked-waivers"
                          onClick={async () => {
                          if (!pbShowRevoked && pbData && pbRevokedWaivers.length === 0) {
                            const r = await fetch(`/api/fees/waivers?school_id=${schoolId}&student_id=${pbData.student.id}&show_revoked=1`)
                            if (r.ok) setPbRevokedWaivers((await r.json()).filter((w: PassbookData['waivers'][0]) => w.is_revoked))
                          }
                          setPbShowRevoked(v => !v)
                        }}
                          className={`text-xs px-2.5 py-1 rounded-lg border font-medium transition-colors ${pbShowRevoked ? 'bg-red-50 text-red-600 border-red-200' : 'text-muted-foreground border-gray-200 hover:bg-gray-50'}`}>
                          {pbShowRevoked ? 'Hide Revoked' : 'Show Revoked'}
                        </button>
                      </div>
                      {(pbShowRevoked
                        ? [...pbWaivers, ...pbRevokedWaivers.filter(r => r.bill_year === academicYear)].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                        : pbWaivers
                      ).length === 0
                        ? <p className="text-sm text-muted-foreground p-8 text-center">No waivers granted for {academicYear}.</p>
                        : <div className="divide-y divide-gray-50">
                            {(pbShowRevoked
                              ? [...pbWaivers, ...pbRevokedWaivers.filter(r => r.bill_year === academicYear)].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                              : pbWaivers
                            ).map(w => (
                              <div key={w.id} className={`px-4 py-3 ${w.is_revoked ? 'opacity-50' : ''}`}>
                                <div className="flex items-center justify-between">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <p className={`text-sm font-medium ${w.is_revoked ? 'line-through text-muted-foreground' : 'text-gray-800'}`}>{(w as { fee_head_name?: string }).fee_head_name || 'Fee'} · {(w as { period_label?: string }).period_label || ''}</p>
                                      {w.is_revoked && <span className="text-[11px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded font-medium">Revoked</span>}
                                    </div>
                                    <p className="text-xs text-muted-foreground">{(w as { reason?: string }).reason || '—'} · {(w as { granted_by_name?: string }).granted_by_name || ''}</p>
                                    {w.is_revoked && w.revoke_reason && (
                                      <p className="text-xs text-red-400 mt-0.5">Revoke reason: {w.revoke_reason}{w.revoked_by ? ` · by ${w.revoked_by}` : ''}</p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <p className={`text-sm font-bold ${w.is_revoked ? 'text-gray-300 line-through' : 'text-purple-700'}`}>{fmt((w as { waiver_amount?: number }).waiver_amount || 0)}</p>
                                    {!w.is_revoked && (cancelWaiverId === w.id
                                      ? <button data-testid={`btn-modal-waiver-close-${w.id}`} onClick={() => { setCancelWaiverId(null); setCancelWaiverMsg('') }} className="text-xs text-muted-foreground hover:text-gray-600">Close</button>
                                      : <button data-testid={`btn-modal-waiver-revoke-correct-${w.id}`} onClick={() => {
                                          const ww = w as { id: number; ledger_id?: number; waiver_amount?: number }
                                          openWaiverCorrect({ id: ww.id, ledger_id: ww.ledger_id ?? -1, waiver_amount: ww.waiver_amount ?? 0 })
                                        }} className="text-xs border border-red-200 text-red-500 px-2.5 py-1 rounded-lg hover:bg-red-50">Revoke / Correct</button>
                                    )}
                                  </div>
                                </div>
                                {!w.is_revoked && cancelWaiverId === w.id && (
                                  <div className="mt-3 pt-3 border-t border-amber-100 bg-amber-50 -mx-4 -mb-3 px-4 pb-3 rounded-b-xl space-y-2">
                                    <div className="flex gap-2">
                                      <button data-testid={`btn-modal-waiver-mode-revoke-${w.id}`} onClick={() => setCancelWaiverMode('revoke')}
                                        className={`flex-1 text-xs py-1.5 rounded-lg border font-medium ${cancelWaiverMode === 'revoke' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-gray-600 border-gray-200'}`}>Revoke Waiver</button>
                                      <button data-testid={`btn-modal-waiver-mode-correct-${w.id}`} onClick={() => setCancelWaiverMode('correct')}
                                        className={`flex-1 text-xs py-1.5 rounded-lg border font-medium ${cancelWaiverMode === 'correct' ? 'bg-primary text-white border-primary' : 'bg-white text-gray-600 border-gray-200'}`}>Correct Amount</button>
                                    </div>
                                    <div className="bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-800">
                                      {cancelWaiverMode === 'revoke'
                                        ? <>Revokes waiver of <strong>{fmt((w as { waiver_amount?: number }).waiver_amount || 0)}</strong>. Balance will increase accordingly.</>
                                        : <>Revokes current waiver and records a new one with the corrected amount.</>}
                                    </div>
                                    {cancelWaiverMode === 'correct' && (
                                      <div>
                                        <input data-testid={`input-modal-waiver-correct-amount-${w.id}`} type="number" min="0" value={correctWaiverAmount} onChange={e => setCorrectWaiverAmount(e.target.value)}
                                          placeholder={waiverMaxCorrect !== null ? `max ₹${waiverMaxCorrect.toFixed(2)}` : 'Corrected waiver amount (₹)'}
                                          className={`w-full border rounded-lg px-3 py-1.5 text-sm ${waiverMaxCorrect !== null && parseFloat(correctWaiverAmount) > waiverMaxCorrect + 0.01 ? 'border-red-400 bg-red-50' : 'border-gray-200'}`} />
                                        {waiverMaxCorrect !== null && parseFloat(correctWaiverAmount) > waiverMaxCorrect + 0.01 && (
                                          <p className="text-xs text-red-600 mt-1">Exceeds max of ₹{waiverMaxCorrect.toFixed(2)}</p>
                                        )}
                                      </div>
                                    )}
                                    <input data-testid={`input-modal-waiver-reason-${w.id}`} type="text" value={cancelWaiverReason} onChange={e => setCancelWaiverReason(e.target.value)}
                                      placeholder="Reason (required)" className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm" />
                                    {cancelWaiverMsg && <p className={`text-xs font-medium ${cancelWaiverMsg.startsWith('✓') ? 'text-green-600' : 'text-red-600'}`}>{cancelWaiverMsg}</p>}
                                    <div className="flex gap-2">
                                      <button data-testid={`btn-modal-waiver-confirm-${w.id}`} onClick={submitRevokeCorrectWaiver} disabled={cancelWaiverBusy || !cancelWaiverReason.trim()}
                                        className={`text-sm text-white px-4 py-1.5 rounded-lg font-medium disabled:opacity-50 ${cancelWaiverMode === 'revoke' ? 'bg-red-600 hover:bg-red-700' : 'bg-primary hover:bg-primary-strong'}`}>
                                        {cancelWaiverBusy ? 'Working…' : cancelWaiverMode === 'revoke' ? 'Confirm Revoke' : 'Confirm Correction'}
                                      </button>
                                      <button data-testid={`btn-modal-waiver-close-form-${w.id}`} onClick={() => { setCancelWaiverId(null); setCancelWaiverMsg('') }} className="text-sm text-gray-500 px-3 py-1.5">Close</button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                      }
                    </div>
                  )}

                  {/* Timeline */}
                  {pbSection === 'timeline' && (
                    <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
                      {pbTimeline.length === 0
                        ? <p className="text-sm text-muted-foreground p-8 text-center">No activity for {academicYear}.</p>
                        : <div className="divide-y divide-gray-50">
                            {pbTimeline.map((t, i) => (
                              <div key={i} className="px-4 py-3 flex items-start gap-3">
                                <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${(t as { type?: string }).type === 'payment' ? 'bg-green-500' : (t as { type?: string }).type === 'waiver' ? 'bg-purple-500' : 'bg-gray-300'}`} />
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm text-gray-700">{(t as { description?: string }).description || '—'}</p>
                                  <p className="text-xs text-muted-foreground mt-0.5">{new Date((t as { date?: string }).date || '').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                                </div>
                                <div className="text-right flex-shrink-0">
                                  {((t as { credit?: number }).credit ?? 0) > 0 && <p className="text-sm font-semibold text-green-600">{fmt((t as { credit?: number }).credit ?? 0)}</p>}
                                  {((t as { debit?: number }).debit ?? 0) > 0 && <p className="text-sm font-semibold text-red-600">{fmt((t as { debit?: number }).debit ?? 0)}</p>}
                                </div>
                              </div>
                            ))}
                          </div>
                      }
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}


    </div>
  )
}
