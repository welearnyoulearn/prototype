'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { ExportButtons, useRenewalRequest } from '@/components/PlanNotice'
import { useRouter } from 'next/navigation'
import { ALL_FEATURES, CATEGORY_ORDER } from '@/lib/features'
import { BillStatusChip, UsageBar, extraPrice, fetchJSON, firstOfMonth, priceText } from '@/components/billing/parts'
import { inr, qty } from '@/lib/billingFormat'
import type { Bill, MyUsageResponse, PlanTerm } from '@/lib/billingTypes'
import { Skeleton } from '@/components/ui/skeleton'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useConfirm } from '@/components/ui/use-confirm'
import YearEndResponsibilities from './YearEndResponsibilities'

// ── Types ─────────────────────────────────────────────────────────────────────

type SchoolData = {
  id: number; name: string; type: string; city: string; country: string
  phone: string; email: string; address: string
  school_code: string
  logo_url?: string | null; receipt_header_blocks?: ReceiptHeaderBlock[]
  logo_align?: 'left' | 'center' | 'right' | null
}

type ReceiptHeaderBlock = {
  text: string
  size: 'sm' | 'md' | 'lg' | 'xl'
  bold: boolean
  italic: boolean
  align: 'left' | 'center' | 'right'
}

const EMPTY_HEADER_BLOCK: ReceiptHeaderBlock = { text: '', size: 'md', bold: false, italic: false, align: 'center' }
const HEADER_BLOCK_SIZE_PX: Record<ReceiptHeaderBlock['size'], number> = { sm: 11, md: 14, lg: 18, xl: 24 }

type AcademicYear = {
  id: number; label: string; start_date: string; end_date: string
  is_current: boolean; student_snapshot_count: number
}

type StaffAccount = {
  id: number; full_name: string; email: string; role: string
  status: string; first_login: boolean; created_at: string; is_primary_admin: boolean
}

type Subscription = {
  tier: 'basic' | 'standard' | 'premium' | 'none'
  staff_limit?: number | null
  updated_at?: string
  plan_start_date?: string | null
  plan_end_date?: string | null
  plan_status?: 'none' | 'active' | 'expiring' | 'grace' | 'expired'
  days_left?: number | null
  grace_ends?: string | null
}

const fmtPlanDate = (d: string) =>
  d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''

type SettingsTab = 'profile' | 'academic-years' | 'plan' | 'staff' | 'security'

// ── Constants ─────────────────────────────────────────────────────────────────

const ROLE_LABELS: Record<string, string> = {
  school_admin: 'School Admin', principal: 'Principal', vice_principal: 'Vice Principal',
}
const ROLE_COLORS: Record<string, string> = {
  school_admin: 'bg-blue-100 text-blue-700',
  principal: 'bg-purple-100 text-purple-700',
  vice_principal: 'bg-indigo-100 text-indigo-700',
}

const TIER_COLORS: Record<string, string> = {
  basic: 'bg-green-100 text-green-700 border-green-200',
  standard: 'bg-blue-100 text-blue-700 border-blue-200',
  premium: 'bg-purple-100 text-purple-700 border-purple-200',
  none: 'bg-gray-100 text-gray-500 border-gray-200',
}


// ── Helpers ───────────────────────────────────────────────────────────────────

function suggestNextYear(years: AcademicYear[]): { label: string; start_date: string; end_date: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  if (years.length === 0) {
    // Default: June 12 → April 24 of next year
    const sy = new Date().getFullYear()
    const ey = sy + 1
    return { label: `${sy}-${String(ey).slice(2)}`, start_date: `${sy}-06-12`, end_date: `${ey}-04-24` }
  }
  // Suggest next year after the latest existing one
  const latest = years.reduce((a, b) => (a.end_date > b.end_date ? a : b))
  const [ey, em, ed] = latest.end_date.split('-').map(Number)
  const nextStart = new Date(ey, em - 1, ed + 1)
  const sy = nextStart.getFullYear()
  const ey2 = sy + 1
  return {
    label: `${sy}-${String(ey2).slice(2)}`,
    start_date: `${sy}-${pad(nextStart.getMonth() + 1)}-${pad(nextStart.getDate())}`,
    end_date: `${ey2}-04-24`,
  }
}

// ── Main Component ────────────────────────────────────────────────────────────

export default function SchoolSettings({ schoolId }: { schoolId: number }) {
  const router = useRouter()
  const { confirm, ConfirmDialog } = useConfirm()
  const [tab, setTab] = useState<SettingsTab>('profile')

  // ── School profile ─────────────────────────────────────────────────────────
  const [data, setData]     = useState<SchoolData | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving]   = useState(false)
  const [saved, setSaved]     = useState(false)
  const [error, setError]     = useState('')
  const [profile, setProfile] = useState({
    name: '', type: '', city: '', country: '', phone: '', email: '',
    address: '',
  })
  const [logoUrl, setLogoUrl] = useState('')
  const [logoAlign, setLogoAlign] = useState<'left' | 'center' | 'right'>('center')
  const [headerBlocks, setHeaderBlocks] = useState<ReceiptHeaderBlock[]>([])
  const [logoUploading, setLogoUploading] = useState(false)
  const [logoUploadError, setLogoUploadError] = useState('')
  const logoFileInputRef = useRef<HTMLInputElement>(null)

  // ── Academic years ─────────────────────────────────────────────────────────
  const [years, setYears]         = useState<AcademicYear[]>([])
  const [yearsLoading, setYearsLoading] = useState(false)
  const [yearsMsg, setYearsMsg]   = useState<{ text: string; ok: boolean } | null>(null)
  const [showAddYear, setShowAddYear] = useState(false)
  const [editingYear, setEditingYear] = useState<AcademicYear | null>(null)
  const [yearForm, setYearForm]   = useState({ label: '', start_date: '', end_date: '', set_current: false })
  const [yearSaving, setYearSaving] = useState(false)
  const [switchingYear, setSwitchingYear] = useState<number | null>(null)

  // Edit confirmation: warning + password, shown before PUT when bills exist for the year
  const [yearConfirm, setYearConfirm] = useState<{
    impact: { will_become_overdue: number; will_revert_to_pending: number; has_bills: boolean }
  } | null>(null)
  const [yearConfirmPassword, setYearConfirmPassword] = useState('')
  const [yearConfirmError, setYearConfirmError] = useState('')
  const [yearConfirmSaving, setYearConfirmSaving] = useState(false)

  // Read-only history of past date edits, per year
  type YearSnapshot = {
    id: number; old_start_date: string; old_end_date: string
    new_start_date: string; new_end_date: string
    status_summary: Record<string, number>; bill_count: number
    changed_by: string; changed_at: string
  }
  const [historyYearId, setHistoryYearId] = useState<number | null>(null)
  const [historySnapshots, setHistorySnapshots] = useState<YearSnapshot[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const historyRequestIdRef = useRef(0) // guards against a stale History fetch overwriting a newer one
  const impactAbortRef = useRef<AbortController | null>(null)
  const saveAbortRef   = useRef<AbortController | null>(null)

  // ── Plan & features ────────────────────────────────────────────────────────
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const renewal = useRenewalRequest(null)
  const [canRequestPlan, setCanRequestPlan] = useState(false)   // school administrator / principal
  const [enabledFeatures, setEnabledFeatures] = useState<Set<string>>(new Set())
  const [planLoading, setPlanLoading] = useState(false)

  // ── Staff ──────────────────────────────────────────────────────────────────
  const [staffList, setStaffList]   = useState<StaffAccount[]>([])
  const [staffLoading, setStaffLoading] = useState(false)
  const [staffForm, setStaffForm]   = useState({ full_name: '', email: '', mobile: '', role: 'principal' })
  const [staffSaving, setStaffSaving] = useState(false)
  const [staffError, setStaffError] = useState('')
  const [staffSuccess, setStaffSuccess] = useState('')
  const [resendingId, setResendingId] = useState<number | null>(null)
  const [resendMsg, setResendMsg]   = useState<{ id: number; text: string; ok: boolean } | null>(null)
  // Only a School Administrator can add / deactivate / reactivate (the server enforces it);
  // this just stops showing buttons that would be refused. Defaults to false until known.
  const [canManageStaff, setCanManageStaff] = useState(false)
  const [myStaffId, setMyStaffId] = useState<number | null>(null)
  // Result of the last deactivate / reactivate — shown above the list. These handlers
  // used to ignore the server's answer and flip the row anyway.
  const [staffActionMsg, setStaffActionMsg] = useState<string>('')

  // ── Security ───────────────────────────────────────────────────────────────
  const [curPwd, setCurPwd]         = useState('')
  const [newPwd, setNewPwd]         = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [pwdSaving, setPwdSaving]   = useState(false)
  const [pwdMsg, setPwdMsg]         = useState<{ text: string; ok: boolean } | null>(null)

  // ── Load functions ─────────────────────────────────────────────────────────

  async function loadSchool() {
    setLoading(true)
    try {
      const r = await fetch(`/api/schools/${schoolId}`)
      if (!r.ok) throw new Error()
      const d: SchoolData = await r.json()
      setData(d)
      setProfile({
        name: d.name ?? '', type: d.type ?? '', city: d.city ?? '',
        country: d.country ?? '', phone: d.phone ?? '', email: d.email ?? '',
        address: d.address ?? '',
      })
      setLogoUrl(d.logo_url ?? '')
      setLogoAlign(d.logo_align ?? 'center')
      setHeaderBlocks(d.receipt_header_blocks?.length ? d.receipt_header_blocks : [])
    } finally { setLoading(false) }
  }

  const loadYears = useCallback(async () => {
    setYearsLoading(true)
    try {
      const r = await fetch(`/api/academic-years?school_id=${schoolId}`)
      if (r.ok) setYears(await r.json())
    } finally { setYearsLoading(false) }
  }, [schoolId])

  const loadPlan = useCallback(async () => {
    setPlanLoading(true)
    try {
      const [subR, statusR] = await Promise.all([
        fetch(`/api/schools/${schoolId}/subscription`),
        fetch('/api/plan/status').catch(() => null),
      ])
      if (statusR?.ok) setCanRequestPlan((await statusR.json()).can_manage === true)
      if (subR.ok) {
        const sub: Subscription = await subR.json()
        setSubscription(sub)
        if (sub.tier !== 'none') {
          const featR = await fetch(`/api/platform/features?tier=${sub.tier}`)
          if (featR.ok) {
            const fd = await featR.json()
            setEnabledFeatures(new Set(fd.enabled || []))
          }
        }
      }
    } finally { setPlanLoading(false) }
  }, [schoolId])

  const loadStaff = useCallback(async () => {
    setStaffLoading(true); setStaffActionMsg('')
    try {
      // The seat limit comes from the plan and the role decides which buttons show. The
      // plan used to be fetched only when the Plan tab was opened, so opening Staff
      // Accounts first showed no limit and offered the Add form even when the school
      // was already full.
      const [listR, meR, subR] = await Promise.all([
        fetch(`/api/school-admin/staff-accounts?school_id=${schoolId}`).catch(() => null),
        fetch('/api/auth/me').catch(() => null),
        fetch(`/api/schools/${schoolId}/subscription`).catch(() => null),
      ])
      if (listR?.ok) setStaffList(await listR.json())
      if (meR?.ok) { const me = await meR.json(); setCanManageStaff(me.role === 'school_admin'); setMyStaffId(me.id ?? null) }
      if (subR?.ok) setSubscription(await subR.json())
    } finally { setStaffLoading(false) }
  }, [schoolId])

  useEffect(() => { loadSchool() }, [schoolId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (tab === 'academic-years') loadYears() }, [tab, loadYears])
  useEffect(() => { if (tab === 'plan') loadPlan() }, [tab, loadPlan])
  useEffect(() => { if (tab === 'staff') loadStaff() }, [tab, loadStaff])

  // All seats taken → Reactivate would be refused (it uses a seat just like Add does).
  const staffSeatsFull = subscription?.staff_limit != null &&
    staffList.filter(x => x.status === 'active').length >= subscription.staff_limit

  // ── Profile save ───────────────────────────────────────────────────────────

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true); setError(''); setSaved(false)
    try {
      const r = await fetch(`/api/schools/${schoolId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...profile,
          logo_url: logoUrl || null,
          logo_align: logoAlign,
          receipt_header_blocks: headerBlocks.filter(b => b.text.trim()),
        }),
      })
      if (!r.ok) throw new Error((await r.json()).error)
      setSaved(true); setTimeout(() => setSaved(false), 3000)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to save')
    } finally { setSaving(false) }
  }

  async function handleLogoFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLogoUploadError('')

    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setLogoUploadError('Logo must be a JPG or PNG image')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setLogoUploadError('Logo must be under 2MB')
      return
    }

    setLogoUploading(true)
    try {
      const signRes = await fetch('/api/upload/sign', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: 'school-logos', public_id: `school-${schoolId}` }),
      })
      const signData = await signRes.json()
      if (!signRes.ok) throw new Error(signData?.error || 'Failed to get upload signature')
      const { signature, timestamp, cloud_name, api_key, folder, public_id } = signData

      const formData = new FormData()
      formData.append('file', file)
      formData.append('api_key', api_key)
      formData.append('timestamp', String(timestamp))
      formData.append('signature', signature)
      formData.append('folder', folder)
      formData.append('public_id', public_id)

      const uploadRes = await fetch(`https://api.cloudinary.com/v1_1/${cloud_name}/image/upload`, {
        method: 'POST', body: formData,
      })
      const uploadData = await uploadRes.json()
      if (!uploadRes.ok) throw new Error(uploadData?.error?.message || 'Upload failed')
      setLogoUrl(uploadData.secure_url)
    } catch (err) {
      setLogoUploadError(err instanceof Error ? err.message : 'Logo upload failed. Try again.')
    } finally {
      setLogoUploading(false)
    }
  }

  // ── Academic year actions ──────────────────────────────────────────────────

  function openAddYear() {
    const suggestion = suggestNextYear(years)
    setYearForm({ ...suggestion, set_current: years.length === 0 })
    setEditingYear(null)
    setShowAddYear(true)
    setYearsMsg(null)
    // Discard any pending edit-confirmation state from a previous, different year.
    impactAbortRef.current?.abort()
    setYearConfirm(null); setYearConfirmPassword(''); setYearConfirmError('')
  }

  function openEditYear(y: AcademicYear) {
    setEditingYear(y)
    setYearForm({ label: y.label, start_date: y.start_date, end_date: y.end_date, set_current: y.is_current })
    setShowAddYear(false)
    setYearsMsg(null)
    // Discard any pending edit-confirmation state from a previous, different year —
    // otherwise a stale impact-check response for the old year could pop the
    // confirmation modal up against this new year (see gap analysis #7).
    impactAbortRef.current?.abort()
    setYearConfirm(null); setYearConfirmPassword(''); setYearConfirmError('')
  }

  function cancelEditYear() {
    impactAbortRef.current?.abort()
    saveAbortRef.current?.abort()
    setEditingYear(null); setYearsMsg(null)
    setYearConfirm(null); setYearConfirmPassword(''); setYearConfirmError('')
    setYearSaving(false); setYearConfirmSaving(false)
  }

  async function saveYear() {
    if (!yearForm.label.trim() || !yearForm.start_date || !yearForm.end_date) {
      setYearsMsg({ text: 'Label, start date and end date are required', ok: false }); return
    }
    if (yearForm.start_date >= yearForm.end_date) {
      setYearsMsg({ text: 'Start date must be before end date', ok: false }); return
    }

    if (editingYear) {
      // No-op edit (nothing actually changed) — skip the impact-check/password flow entirely.
      if (yearForm.label === editingYear.label
        && yearForm.start_date === editingYear.start_date
        && yearForm.end_date === editingYear.end_date) {
        setYearsMsg({ text: 'No changes to save', ok: true })
        setEditingYear(null)
        return
      }

      // Editing dates on an existing year — check impact, then require password confirmation.
      const controller = new AbortController()
      impactAbortRef.current = controller
      setYearSaving(true); setYearsMsg(null)
      try {
        const r = await fetch(
          `/api/academic-years?id=${editingYear.id}&school_id=${schoolId}&impact=1&new_end_date=${yearForm.end_date}`,
          { signal: controller.signal }
        )
        if (!r.ok) {
          setYearsMsg({ text: 'Could not check the impact of this change — please try again', ok: false })
          return
        }
        const impact = await r.json()
        setYearConfirmPassword(''); setYearConfirmError('')
        setYearConfirm({ impact })
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return // cancelled — no error message needed
        setYearsMsg({ text: 'Could not check the impact of this change — please try again', ok: false })
      } finally { setYearSaving(false) }
      return
    }

    setYearSaving(true); setYearsMsg(null)
    try {
      const r = await fetch('/api/academic-years', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: schoolId, ...yearForm }),
      })
      const d = await r.json()
      if (!r.ok) { setYearsMsg({ text: d.error || 'Failed', ok: false }); return }
      setYearsMsg({ text: `✓ Academic year "${d.label}" created`, ok: true })
      setShowAddYear(false)
      setEditingYear(null)
      loadYears()
    } catch {
      setYearsMsg({ text: 'Failed to create academic year — please try again', ok: false })
    } finally { setYearSaving(false) }
  }

  async function confirmSaveYear() {
    if (!editingYear) return
    if (!yearConfirmPassword) { setYearConfirmError('Password is required'); return }
    const controller = new AbortController()
    saveAbortRef.current = controller
    setYearConfirmSaving(true); setYearConfirmError('')
    try {
      const r = await fetch(`/api/academic-years?id=${editingYear.id}&school_id=${schoolId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: yearForm.label, start_date: yearForm.start_date, end_date: yearForm.end_date,
          password: yearConfirmPassword,
        }),
        signal: controller.signal,
      })
      const d = await r.json().catch(() => null)
      if (!d) { setYearConfirmError('Something went wrong — please try again'); return }
      if (!r.ok) { setYearConfirmError(d.error || 'Failed to save changes'); return }
      setYearConfirm(null); setYearConfirmPassword('')
      setEditingYear(null)
      setYearsMsg({
        text: d.snapshot_created
          ? `✓ "${d.year.label}" updated — previous dates saved to History`
          : `✓ "${d.year.label}" updated`,
        ok: true,
      })
      loadYears()
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return // cancelled — no error message needed
      setYearConfirmError('Something went wrong — please try again')
    } finally { setYearConfirmSaving(false) }
  }

  async function loadYearHistory(yearId: number) {
    if (historyYearId === yearId) { setHistoryYearId(null); return } // toggle closed
    historyRequestIdRef.current += 1
    const requestId = historyRequestIdRef.current
    setHistoryYearId(yearId); setHistoryLoading(true); setHistorySnapshots([])
    try {
      const r = await fetch(`/api/academic-years/${yearId}/history?school_id=${schoolId}`)
      if (r.ok && historyRequestIdRef.current === requestId) setHistorySnapshots(await r.json())
    } finally {
      if (historyRequestIdRef.current === requestId) setHistoryLoading(false)
    }
  }

  async function switchYear(id: number, label: string) {
    const ok = await confirm(`Set "${label}" as the active academic year? All fee, attendance and exam data will show this year by default.`, { title: 'Switch academic year?', confirmText: 'Switch' })
    if (!ok) return
    setSwitchingYear(id); setYearsMsg(null)
    try {
      const r = await fetch(`/api/academic-years?id=${id}&school_id=${schoolId}`, { method: 'PATCH' })
      if (r.ok) { setYearsMsg({ text: `✓ Active year switched to "${label}"`, ok: true }); loadYears() }
      else setYearsMsg({ text: 'Failed to switch year', ok: false })
    } finally { setSwitchingYear(null) }
  }

  // ── Staff actions ──────────────────────────────────────────────────────────

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault()
    if (!staffForm.full_name.trim() || !staffForm.email.trim()) {
      setStaffError('Name and email are required'); return
    }
    setStaffSaving(true); setStaffError(''); setStaffSuccess('')
    const res = await fetch('/api/school-admin/staff-accounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...staffForm, school_id: schoolId }),
    })
    const d = await res.json()
    if (!res.ok) { setStaffError(d.error || 'Failed'); setStaffSaving(false); return }
    setStaffList(prev => [...prev, d])
    setStaffForm({ full_name: '', email: '', mobile: '', role: 'principal' })
    setStaffSuccess(`✓ Invite sent to ${d.email}${staffForm.mobile.trim() ? ' and on WhatsApp' : ''} — they set their own password from the link`)
    setStaffSaving(false)
  }

  async function deactivateStaff(id: number) {
    const ok = await confirm('Deactivate this account? They will lose access immediately.', { title: 'Deactivate account?', confirmText: 'Deactivate', destructive: true })
    if (!ok) return
    setStaffActionMsg('')
    // Only flip the row when the server actually did it. This used to ignore the answer,
    // so a refused request (not an admin, last administrator, network error) still
    // showed "Deactivated" until the page was reloaded.
    try {
      const r = await fetch('/api/school-admin/staff-accounts', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!r.ok) { setStaffActionMsg((await r.json().catch(() => ({}))).error || 'Could not deactivate this account'); return }
      setStaffList(prev => prev.map(s => s.id === id ? { ...s, status: 'inactive' } : s))
    } catch { setStaffActionMsg('Network error — the account was not deactivated') }
  }

  async function reactivateStaff(id: number) {
    setStaffActionMsg('')
    try {
      const r = await fetch('/api/school-admin/staff-accounts', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!r.ok) { setStaffActionMsg((await r.json().catch(() => ({}))).error || 'Could not reactivate this account'); return }
      setStaffList(prev => prev.map(s => s.id === id ? { ...s, status: 'active' } : s))
    } catch { setStaffActionMsg('Network error — the account was not reactivated') }
  }

  async function resendCredentials(id: number) {
    setResendingId(id); setResendMsg(null)
    try {
      const r = await fetch('/api/school-admin/staff-accounts/resend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const d = await r.json()
      if (r.ok) setResendMsg({ id, text: '✓ New set-password link sent by email', ok: true })
      else setResendMsg({ id, text: d.error || 'Failed to resend', ok: false })
    } finally { setResendingId(null) }
  }

  // ── Security actions ───────────────────────────────────────────────────────

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault()
    if (newPwd !== confirmPwd) { setPwdMsg({ text: 'Passwords do not match', ok: false }); return }
    if (newPwd.length < 8) { setPwdMsg({ text: 'Password must be at least 8 characters', ok: false }); return }
    setPwdSaving(true); setPwdMsg(null)
    try {
      const r = await fetch('/api/auth/change-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: curPwd, newPassword: newPwd }),
      })
      const d = await r.json()
      if (r.ok) {
        setPwdMsg({ text: '✓ Password changed — logging you out…', ok: true })
        setTimeout(async () => {
          await fetch('/api/auth/logout', { method: 'POST' })
          router.push('/login')
        }, 1500)
      } else {
        setPwdMsg({ text: d.error || 'Failed to change password', ok: false })
      }
    } finally { setPwdSaving(false) }
  }

  // ── Shared helpers ─────────────────────────────────────────────────────────

  function resetTabState() {
    setError(''); setSaved(false)
    setStaffError(''); setStaffSuccess('')
    setPwdMsg(null); setYearsMsg(null); setResendMsg(null)
  }

  const pwdChecks = [
    { label: 'At least 8 characters', ok: newPwd.length >= 8 },
    { label: 'One uppercase letter',  ok: /[A-Z]/.test(newPwd) },
    { label: 'One number',            ok: /\d/.test(newPwd) },
  ]

  // ── Tab config ─────────────────────────────────────────────────────────────

  const TABS: { key: SettingsTab; label: string; icon: string }[] = [
    { key: 'profile',        label: 'School Profile',   icon: '🏫' },
    { key: 'academic-years', label: 'Academic Years',   icon: '📅' },
    { key: 'plan',           label: 'Plan & Billing',   icon: '⭐' },
    { key: 'staff',          label: 'Staff Accounts',   icon: '👥' },
    { key: 'security',       label: 'Security',         icon: '🔒' },
  ]

  if (loading) return <div className="text-center py-12 text-muted-foreground text-sm">Loading settings…</div>

  return (
    <div className="space-y-5 max-w-3xl">
      {ConfirmDialog}

      {/* Header */}
      <div>
        <h2 className="text-lg font-bold text-gray-800">School Profile</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Manage your school profile, academic years, plan and security</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 p-1 rounded-md w-fit flex-wrap">
        {TABS.map(({ key, label, icon }) => (
          <button key={key}
            onClick={() => { setTab(key); resetTabState() }}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              tab === key ? 'bg-white text-indigo-700 ' : 'text-gray-500 hover:text-gray-700'
            }`}>
            <span className="text-xs">{icon}</span>{label}
          </button>
        ))}
      </div>

      {/* Global status banner */}
      {(saved || error) && (
        <div className={`px-4 py-3 rounded-md text-sm border ${saved ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-100 text-red-600'}`}>
          {saved ? '✓ Settings saved successfully' : error}
        </div>
      )}

      {/* ══ PROFILE TAB ═══════════════════════════════════════════════════════ */}
      {tab === 'profile' && (
        <div className="space-y-4">
          <form onSubmit={saveProfile} className="bg-white border border-gray-100 rounded-md  p-6 space-y-5">

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">School Name *</label>
                <input required className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  value={profile.name} onChange={e => setProfile(f => ({ ...f, name: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">School Type</label>
                <select className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  value={profile.type} onChange={e => setProfile(f => ({ ...f, type: e.target.value }))}>
                  <option value="">Select type…</option>
                  {['Private','Government','Government-Aided','International','CBSE','ICSE','State Board'].map(t => (
                    <option key={t} value={t.toLowerCase()}>{t}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">City</label>
                <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  value={profile.city} onChange={e => setProfile(f => ({ ...f, city: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">Country</label>
                <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  value={profile.country} onChange={e => setProfile(f => ({ ...f, country: e.target.value }))} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">Contact Phone</label>
                <input type="tel" placeholder="+91 99999 99999"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  value={profile.phone} onChange={e => setProfile(f => ({ ...f, phone: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">Official Email</label>
                <input type="email" placeholder="office@school.edu"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  value={profile.email} onChange={e => setProfile(f => ({ ...f, email: e.target.value }))} />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">Address</label>
              <textarea rows={2} placeholder="Full address…" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                value={profile.address} onChange={e => setProfile(f => ({ ...f, address: e.target.value }))} />
            </div>

            {/* Receipt Branding — logo + styled header lines shown on printed fee receipts */}
            <div className="border-t border-gray-100 pt-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-700">Receipt Branding</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Shown on the header of printed fee receipts</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">Logo</label>
                <div className="flex items-center gap-3">
                  {logoUrl && (
                    <img src={logoUrl} alt="School logo" className="h-12 w-12 object-contain border border-gray-200 rounded-lg p-1" />
                  )}
                  <button type="button" data-testid="btn-upload-logo" disabled={logoUploading}
                    onClick={() => logoFileInputRef.current?.click()}
                    className="text-sm text-indigo-600 hover:text-indigo-800 border border-indigo-200 px-4 py-2 rounded-lg disabled:opacity-50">
                    {logoUploading ? 'Uploading…' : logoUrl ? 'Replace Logo' : 'Upload Logo'}
                  </button>
                  {logoUrl && !logoUploading && (
                    <button type="button" data-testid="btn-remove-logo" onClick={() => setLogoUrl('')}
                      className="text-xs text-red-400 hover:text-red-600">Remove</button>
                  )}
                  <input ref={logoFileInputRef} type="file" accept="image/jpeg,image/png" data-testid="input-logo-file"
                    className="hidden" onChange={handleLogoFileSelect} />
                </div>
                <p className="text-xs text-muted-foreground mt-1">JPG or PNG, up to 2MB</p>
                {logoUploadError && <p className="text-xs text-red-500 mt-1">{logoUploadError}</p>}

                {logoUrl && (
                  <div className="mt-3">
                    <label className="block text-xs font-semibold text-gray-500 mb-1.5">Logo Position</label>
                    <div className="flex gap-2">
                      {(['left', 'center', 'right'] as const).map(a => (
                        <button key={a} type="button" data-testid={`btn-logo-align-${a}`}
                          onClick={() => setLogoAlign(a)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border capitalize ${logoAlign === a ? 'bg-indigo-600 text-white border-indigo-600' : 'border-gray-200 text-gray-500 hover:border-gray-300'}`}>
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {headerBlocks.map((b, idx) => (
                  <div key={idx} className="flex items-center gap-2 border border-gray-200 rounded-lg p-2">
                    <input placeholder="e.g. Affiliated to CBSE · Estd. 1998" data-testid={`input-header-block-text-${idx}`}
                      className="flex-1 border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      value={b.text} maxLength={200}
                      onChange={e => setHeaderBlocks(prev => prev.map((r, i) => i === idx ? { ...r, text: e.target.value } : r))} />
                    <select data-testid={`select-header-block-size-${idx}`}
                      className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      value={b.size}
                      onChange={e => setHeaderBlocks(prev => prev.map((r, i) => i === idx ? { ...r, size: e.target.value as ReceiptHeaderBlock['size'] } : r))}>
                      <option value="sm">Small</option>
                      <option value="md">Medium</option>
                      <option value="lg">Large</option>
                      <option value="xl">X-Large</option>
                    </select>
                    <select data-testid={`select-header-block-align-${idx}`}
                      className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      value={b.align}
                      onChange={e => setHeaderBlocks(prev => prev.map((r, i) => i === idx ? { ...r, align: e.target.value as ReceiptHeaderBlock['align'] } : r))}>
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                    <button type="button" data-testid={`btn-header-block-bold-${idx}`}
                      onClick={() => setHeaderBlocks(prev => prev.map((r, i) => i === idx ? { ...r, bold: !r.bold } : r))}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border ${b.bold ? 'bg-indigo-600 text-white border-indigo-600' : 'border-gray-200 text-gray-500'}`}>B</button>
                    <button type="button" data-testid={`btn-header-block-italic-${idx}`}
                      onClick={() => setHeaderBlocks(prev => prev.map((r, i) => i === idx ? { ...r, italic: !r.italic } : r))}
                      className={`px-2.5 py-1.5 rounded-lg text-xs italic border ${b.italic ? 'bg-indigo-600 text-white border-indigo-600' : 'border-gray-200 text-gray-500'}`}>I</button>
                    <button type="button" data-testid={`btn-header-block-remove-${idx}`}
                      onClick={() => setHeaderBlocks(prev => prev.filter((_, i) => i !== idx))}
                      className="text-red-400 hover:text-red-600 text-xs px-1">✕</button>
                  </div>
                ))}
              </div>
              <button type="button" data-testid="btn-add-header-block"
                disabled={headerBlocks.length >= 6}
                onClick={() => setHeaderBlocks(prev => [...prev, { ...EMPTY_HEADER_BLOCK }])}
                className="text-sm text-indigo-600 hover:text-indigo-800 border border-indigo-200 px-4 py-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed">
                + Add Line{headerBlocks.length >= 6 ? ' (max 6)' : ''}
              </button>

              {/* Live preview — mirrors exactly what prints at the top of a fee receipt */}
              <div className="border border-gray-100 rounded-md p-4 bg-gray-50">
                <p className="text-xs font-semibold text-muted-foreground mb-2">Receipt Preview</p>
                <div className="bg-white border border-gray-200 rounded-lg p-5 max-w-md mx-auto" data-testid="receipt-header-preview">
                  <div className="border-b-2 border-gray-800 pb-2 mb-3">
                    {logoUrl && logoAlign === 'center' && (
                      <div className="text-center mb-1">
                        <img src={logoUrl} alt="School logo" className="h-14 mx-auto object-contain" />
                      </div>
                    )}
                    <div className="relative">
                      {logoUrl && logoAlign === 'left' && (
                        <img src={logoUrl} alt="School logo" className="h-16 object-contain absolute left-0 top-1/2 -translate-y-1/2" />
                      )}
                      {logoUrl && logoAlign === 'right' && (
                        <img src={logoUrl} alt="School logo" className="h-16 object-contain absolute right-0 top-1/2 -translate-y-1/2" />
                      )}
                      <div className="text-center">
                        <div className="text-lg font-bold">{profile.name || 'School Name'}</div>
                        {headerBlocks.filter(b => b.text.trim()).map((b, idx) => (
                          <div key={idx}
                            style={{
                              fontSize: HEADER_BLOCK_SIZE_PX[b.size], fontWeight: b.bold ? 700 : 400,
                              fontStyle: b.italic ? 'italic' : 'normal', textAlign: b.align,
                            }}>
                            {b.text}
                          </div>
                        ))}
                        <div className="text-xs font-bold tracking-wide mt-1">FEE RECEIPT</div>
                        <div className="text-xs text-gray-500 mt-0.5">Receipt No: <strong>RCP-000-0000-000000</strong></div>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-left mb-2">
                    <div><div className="text-xs text-muted-foreground">Student Name</div><div className="text-xs font-medium">Sample Student</div></div>
                    <div><div className="text-xs text-muted-foreground">Roll Number</div><div className="text-xs font-medium">wlyl-stu-sample-0000</div></div>
                    <div><div className="text-xs text-muted-foreground">Class</div><div className="text-xs font-medium">Grade 1A</div></div>
                    <div><div className="text-xs text-muted-foreground">Parent / Guardian</div><div className="text-xs font-medium">Sample Parent</div></div>
                  </div>
                  <table className="w-full text-xs border-collapse mb-2">
                    <thead><tr className="bg-gray-100"><th className="text-left p-1 border border-gray-200 text-xs">Fee Head</th><th className="text-left p-1 border border-gray-200 text-xs">Period</th><th className="text-right p-1 border border-gray-200 text-xs">Amount</th></tr></thead>
                    <tbody><tr><td className="p-1 border border-gray-200">Tuition Fee</td><td className="p-1 border border-gray-200">2026-27</td><td className="p-1 border border-gray-200 text-right">₹1,200</td></tr></tbody>
                    <tfoot><tr className="font-bold bg-gray-50"><td colSpan={2} className="p-1 border border-gray-200 text-right">Total Paid:</td><td className="p-1 border border-gray-200 text-right">₹1,200</td></tr></tfoot>
                  </table>
                  <div className="flex justify-between mt-4">
                    <div className="text-center border-t border-gray-800 w-28 pt-1 text-xs text-gray-500">Collected By</div>
                    <div className="text-center border-t border-gray-800 w-28 pt-1 text-xs text-gray-500">Authorized Signatory</div>
                  </div>
                  {!logoUrl && !profile.name && headerBlocks.filter(b => b.text.trim()).length === 0 && (
                    <p className="text-xs text-gray-300 text-center mt-2">No branding set — receipts will show just a generic header</p>
                  )}
                </div>
              </div>
            </div>

            {data?.school_code && (
              <div className="p-4 bg-blue-50 rounded-md border border-blue-100">
                <p className="text-xs font-semibold text-blue-600 mb-0.5">School Login Code</p>
                <p className="font-mono text-lg font-bold text-blue-800">{data.school_code}</p>
                <p className="text-xs text-blue-500 mt-1">Teachers and staff use this code to log in</p>
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button type="submit" disabled={saving} data-testid="btn-save-profile"
                className={`px-6 py-2.5 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-60 ${saved ? 'bg-green-600 hover:bg-green-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}>
                {saving ? 'Saving…' : saved ? '✓ Saved' : 'Save Profile & Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ══ ACADEMIC YEARS TAB ════════════════════════════════════════════════ */}
      {tab === 'academic-years' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-gray-700">Academic Years</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                All fees, attendance, exams and reports are scoped to the active year. The active year changes only through the Year Rollover tab.
              </p>
            </div>
            {!showAddYear && !editingYear && (
              <button onClick={openAddYear}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors">
                + Add Year
              </button>
            )}
          </div>

          {yearsMsg && (
            <div className={`px-4 py-3 rounded-md text-sm border ${yearsMsg.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-100 text-red-600'}`}>
              {yearsMsg.text}
            </div>
          )}

          {/* Add year form */}
          {showAddYear && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-md p-5 space-y-4">
              <p className="text-sm font-semibold text-indigo-800">New Academic Year</p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Label *</label>
                  <input value={yearForm.label} onChange={e => setYearForm(f => ({ ...f, label: e.target.value }))}
                    placeholder="e.g. 2025-26"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Start Date *</label>
                  <input type="date" value={yearForm.start_date} onChange={e => setYearForm(f => ({ ...f, start_date: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">End Date *</label>
                  <input type="date" value={yearForm.end_date} onChange={e => setYearForm(f => ({ ...f, end_date: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400" />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={yearForm.set_current}
                  onChange={e => setYearForm(f => ({ ...f, set_current: e.target.checked }))}
                  className="rounded border-gray-300 text-indigo-600" />
                <span className="text-sm text-gray-700">Set as active year immediately</span>
              </label>
              <div className="flex gap-2">
                <button onClick={saveYear} disabled={yearSaving}
                  className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50">
                  {yearSaving ? 'Creating…' : 'Create Academic Year'}
                </button>
                <button onClick={() => { setShowAddYear(false); setYearsMsg(null) }}
                  className="px-5 py-2 border border-gray-200 text-gray-600 text-sm rounded-lg hover:bg-gray-50">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Edit year form */}
          {editingYear && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-5 space-y-4">
              <p className="text-sm font-semibold text-amber-800">Edit — {editingYear.label}</p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Label</label>
                  <input value={yearForm.label} disabled
                    title="Label can't be changed once a year is in use — create a new year instead"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 text-muted-foreground cursor-not-allowed" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Start Date</label>
                  <input type="date" value={yearForm.start_date} onChange={e => setYearForm(f => ({ ...f, start_date: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">End Date</label>
                  <input type="date" value={yearForm.end_date} onChange={e => setYearForm(f => ({ ...f, end_date: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400" />
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={saveYear} disabled={yearSaving}
                  className="px-5 py-2 bg-amber-600 text-white text-sm font-medium rounded-lg hover:bg-amber-700 disabled:opacity-50">
                  {yearSaving ? 'Checking…' : 'Review & Save'}
                </button>
                <button onClick={cancelEditYear}
                  className="px-5 py-2 border border-gray-200 text-gray-600 text-sm rounded-lg hover:bg-gray-50">
                  Cancel
                </button>
              </div>
              <p className="text-xs text-amber-700">
                You&apos;ll be asked to confirm with your password on the next step — the date isn&apos;t saved until you do.
              </p>
            </div>
          )}

          {/* Years list */}
          {yearsLoading ? (
            <div className="py-10 text-center text-muted-foreground text-sm">Loading…</div>
          ) : years.length === 0 ? (
            <div className="bg-white border border-dashed border-gray-200 rounded-md py-12 text-center">
              <p className="text-muted-foreground font-medium">No academic years set up</p>
              <p className="text-gray-300 text-sm mt-1">Add your first academic year to get started</p>
            </div>
          ) : (
            <div className="space-y-2">
              {years.map(y => (
                <div key={y.id} className={`bg-white border rounded-md overflow-hidden ${y.is_current ? 'border-indigo-300  shadow-indigo-100' : 'border-gray-100'}`}>
                  <div className="px-5 py-4 flex items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-gray-800">{y.label}</p>
                        {y.is_current && (
                          <span className="text-xs font-bold bg-indigo-600 text-white px-2 py-0.5 rounded-full">ACTIVE</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {new Date(y.start_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        {' → '}
                        {new Date(y.end_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        {y.student_snapshot_count > 0 && ` · ${y.student_snapshot_count} students enrolled`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {!y.is_current && !years.some(x => x.is_current) && (
                        <button
                          onClick={() => switchYear(y.id, y.label)}
                          disabled={switchingYear === y.id}
                          className="text-xs px-3 py-1.5 border border-indigo-200 text-indigo-600 hover:bg-indigo-50 rounded-lg font-medium disabled:opacity-50">
                          {switchingYear === y.id ? 'Switching…' : 'Set Active'}
                        </button>
                      )}
                      <button onClick={() => loadYearHistory(y.id)}
                        className="text-xs px-3 py-1.5 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-lg font-medium">
                        {historyYearId === y.id ? 'Hide History' : 'History'}
                      </button>
                      <button onClick={() => openEditYear(y)}
                        className="text-xs px-3 py-1.5 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-lg font-medium">
                        Edit
                      </button>
                    </div>
                  </div>

                  {/* ── Read-only history of past date edits ── */}
                  {historyYearId === y.id && (
                    <div className="border-t border-gray-100 bg-gray-50 px-5 py-4">
                      {historyLoading ? (
                        <p className="text-xs text-muted-foreground">Loading history…</p>
                      ) : historySnapshots.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No date changes recorded for this year yet.</p>
                      ) : (
                        <div className="space-y-3">
                          {historySnapshots.map(snap => (
                            <div key={snap.id} className="bg-white border border-gray-200 rounded-lg p-3 text-xs">
                              <p className="text-gray-500">
                                Historical record — not editable. Changed by <span className="font-medium text-gray-700">{snap.changed_by}</span> on{' '}
                                {new Date(snap.changed_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </p>
                              <p className="text-gray-700 mt-1">
                                Dates changed: <span className="font-mono">{snap.old_start_date} → {snap.old_end_date}</span>
                                {' '}became{' '}
                                <span className="font-mono">{snap.new_start_date} → {snap.new_end_date}</span>
                              </p>
                              <p className="text-gray-500 mt-1">
                                {snap.bill_count} bill{snap.bill_count !== 1 ? 's' : ''} captured at time of change
                                {Object.entries(snap.status_summary).length > 0 && (
                                  <> — {Object.entries(snap.status_summary).map(([status, count]) => `${count} ${status}`).join(', ')}</>
                                )}
                              </p>
                              <div className="flex gap-2 mt-2">
                                <a href={`/api/academic-years/${y.id}/snapshot-export?school_id=${schoolId}&snapshot_id=${snap.id}&type=ledger`} download
                                  className="text-indigo-600 hover:underline">⬇ Export Ledger (old data)</a>
                                <a href={`/api/academic-years/${y.id}/snapshot-export?school_id=${schoolId}&snapshot_id=${snap.id}&type=defaulters`} download
                                  className="text-indigo-600 hover:underline">⬇ Export Defaulters (old data)</a>
                              </div>
                            </div>
                          ))}
                          <p className="text-xs text-muted-foreground">
                            Payments and audit records aren&apos;t affected by date changes — see the Payments/Audit tabs in Fee Management for the full live history.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ══ Edit-year confirmation: warning + password ══════════════════════════ */}
      {yearConfirm && editingYear && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-amber-50 border-b border-amber-100 px-6 py-5">
              <h3 className="font-bold text-gray-900 text-base">Confirm Date Change — {editingYear.label}</h3>
            </div>
            <div className="px-6 py-5 space-y-3">
              <p className="text-sm text-gray-600">
                Changing these dates affects which bills are currently marked overdue across the system.
              </p>
              {(yearConfirm.impact.will_become_overdue > 0 || yearConfirm.impact.will_revert_to_pending > 0) ? (
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-sm text-amber-800">
                  {yearConfirm.impact.will_become_overdue > 0 && (
                    <p>⚠ {yearConfirm.impact.will_become_overdue} pending bill{yearConfirm.impact.will_become_overdue !== 1 ? 's' : ''} will become <strong>overdue</strong>.</p>
                  )}
                  {yearConfirm.impact.will_revert_to_pending > 0 && (
                    <p>⚠ {yearConfirm.impact.will_revert_to_pending} overdue bill{yearConfirm.impact.will_revert_to_pending !== 1 ? 's' : ''} will revert to <strong>pending</strong>.</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No bills will change overdue status with these new dates.</p>
              )}
              {yearConfirm.impact.has_bills && (
                <p className="text-sm text-gray-600">
                  The current state of all bills for this year will be saved to History before the change is applied.
                </p>
              )}
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Enter your password to confirm</label>
                <input type="password" value={yearConfirmPassword}
                  onChange={e => { setYearConfirmPassword(e.target.value); setYearConfirmError('') }}
                  onKeyDown={e => { if (e.key === 'Enter') confirmSaveYear() }}
                  autoFocus
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400" />
                {yearConfirmError && <p className="text-xs text-red-600 mt-1">{yearConfirmError}</p>}
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => {
                    saveAbortRef.current?.abort()
                    setYearConfirm(null); setYearConfirmPassword(''); setYearConfirmError(''); setYearConfirmSaving(false)
                  }}
                  className="flex-1 border border-gray-200 text-gray-600 hover:bg-gray-50 py-2.5 rounded-md text-sm font-medium transition-colors">
                  Cancel
                </button>
                <button onClick={confirmSaveYear} disabled={yearConfirmSaving}
                  className="flex-1 bg-amber-600 hover:bg-amber-700 text-white py-2.5 rounded-md text-sm font-medium transition-colors disabled:opacity-50">
                  {yearConfirmSaving ? 'Saving…' : 'Confirm & Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ PLAN & FEATURES TAB ═══════════════════════════════════════════════ */}
      {tab === 'plan' && (
        <div className="space-y-4">
          {planLoading ? (
            <div className="py-10 text-center text-muted-foreground text-sm">Loading plan details…</div>
          ) : (
            <>
              {/* Current plan card */}
              <div className="bg-white border border-gray-100 rounded-md p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Current Plan</p>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-bold px-3 py-1 rounded-full border capitalize ${TIER_COLORS[subscription?.tier ?? 'none']}`}>
                        {subscription?.tier === 'none' ? 'No Plan Assigned' : (subscription?.tier ?? 'none')}
                      </span>
                    </div>
                    {subscription?.plan_end_date && subscription.tier !== 'none' && (
                      <p className="text-xs text-muted-foreground mt-1.5" data-testid="plan-dates">
                        Valid {subscription.plan_start_date ? `from ${fmtPlanDate(subscription.plan_start_date)} ` : ''}until {fmtPlanDate(subscription.plan_end_date)}
                      </p>
                    )}
                  </div>
                  {canRequestPlan && (
                    <div className="text-right">
                      <button data-testid="plan-request-renewal" onClick={renewal.request} disabled={renewal.sending || renewal.sent}
                        className="text-sm font-medium text-indigo-600 hover:text-indigo-800 border border-indigo-200 px-4 py-2 rounded-lg hover:bg-indigo-50 transition-colors disabled:opacity-60">
                        {renewal.sent ? 'Request sent' : renewal.sending ? 'Sending…' : 'Request renewal / upgrade'}
                      </button>
                      {renewal.msg && <p className={`text-xs mt-1.5 ${renewal.error ? 'text-red-700' : 'text-green-700'}`} data-testid="plan-request-result">{renewal.msg}</p>}
                    </div>
                  )}
                </div>
              </div>

              {(subscription?.plan_status === 'expiring' || subscription?.plan_status === 'grace' || subscription?.plan_status === 'expired') && (
                <div data-testid="plan-expiry-banner"
                  className={`rounded-md p-4 text-sm border ${subscription.plan_status === 'expiring' ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
                  {subscription.plan_status === 'expiring' && `Your plan ends ${subscription.days_left === 0 ? 'today' : `in ${subscription.days_left} day${subscription.days_left === 1 ? '' : 's'}`} (${fmtPlanDate(subscription.plan_end_date ?? '')}). Renew to keep every feature.`}
                  {subscription.plan_status === 'grace' && `Your plan ended on ${fmtPlanDate(subscription.plan_end_date ?? '')}. Everything still works until ${fmtPlanDate(subscription.grace_ends ?? '')} — renew before then.`}
                  {subscription.plan_status === 'expired' && `Your plan expired on ${fmtPlanDate(subscription.plan_end_date ?? '')}. Your data and logins are safe; features return as soon as the plan is renewed.`}
                  {' '}<a className="underline font-medium" href="mailto:support@welearnyoulearn.com?subject=Plan Renewal">Contact us to renew</a>
                </div>
              )}

              {/* Price, this month's usage and bills — school administrator / principal only */}
              {canRequestPlan && subscription?.tier !== 'none' && (
                <div className="bg-white border border-gray-100 rounded-md p-5 space-y-4" data-testid="plan-billing-card">
                  <MyPlanPrice />

                  <MyUsage />

                  <MyBills />
                </div>
              )}

              {canRequestPlan && (
                <div className="bg-white border border-gray-100 rounded-md p-5" data-testid="plan-export-card">
                  <p className="text-sm font-semibold text-gray-800">Export your school’s data</p>
                  <p className="text-xs text-muted-foreground mt-0.5 mb-3">Download your records as Excel files any time. Passwords are never included.</p>
                  <ExportButtons />
                </div>
              )}

              {/* Features grid */}
              {subscription?.tier === 'none' ? (
                <div className="bg-amber-50 border border-amber-200 rounded-md p-5 text-sm text-amber-800">
                  No plan assigned yet. Contact your WLYL representative to activate a plan and unlock features.
                </div>
              ) : (
                <div className="bg-white border border-gray-100 rounded-md p-5 space-y-5">
                  <p className="text-sm font-semibold text-gray-700">Features included in your plan</p>
                  {CATEGORY_ORDER.map(cat => {
                    const features = ALL_FEATURES.filter(f => f.category === cat)
                    return (
                      <div key={cat}>
                        <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">{cat}</p>
                        <div className="grid grid-cols-2 gap-2">
                          {features.map(f => {
                            const on = enabledFeatures.has(f.key)
                            return (
                              <div key={f.key} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm ${on ? 'bg-green-50 text-green-800' : 'bg-gray-50 text-muted-foreground'}`}>
                                <span className={`text-xs ${on ? 'text-green-500' : 'text-gray-300'}`}>
                                  {on ? '✓' : '🔒'}
                                </span>
                                {f.label}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ══ STAFF ACCOUNTS TAB ════════════════════════════════════════════════ */}
      {tab === 'staff' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-gray-800">Staff Accounts</h3>
              <p className="text-sm text-muted-foreground mt-0.5">Each person gets their own login — an invite link is sent by email</p>
            </div>
            {(() => {
              const limit = subscription?.staff_limit ?? null
              const count = staffList.filter(s => s.status === 'active').length
              return (
                <div className="text-right">
                  <p className="text-xs text-gray-500">
                    {count} active{limit !== null ? ` / ${limit} allowed` : ''}
                  </p>
                  {limit !== null && count >= limit && (
                    <p className="text-xs text-amber-600 font-medium">Limit reached — upgrade to add more</p>
                  )}
                </div>
              )
            })()}
          </div>

          {/* Over the plan's limit — after a downgrade, or when the plan's limit was lowered. */}
          {!staffLoading && (() => {
            const limit = subscription?.staff_limit ?? null
            const active = staffList.filter(s => s.status === 'active').length
            const over = limit !== null ? Math.max(0, active - limit) : 0
            if (over === 0) return null
            return (
              <div className="bg-amber-50 border border-amber-200 rounded-md px-4 py-3 text-sm text-amber-800 space-y-1" data-testid="staff-over-limit-banner">
                <p className="font-semibold">Your plan allows {limit} staff account{limit === 1 ? '' : 's'}, but {active} are active.</p>
                <p>
                  Everyone keeps working — nobody has been switched off. Until you deactivate {over} more account{over === 1 ? '' : 's'}
                  {' '}(or your school moves to a larger plan) you can&apos;t add or reactivate staff accounts.
                  Deactivated accounts are kept and can be reactivated later when there is room.
                </p>
              </div>
            )
          })()}
          {!staffLoading && !canManageStaff && (
            <div className="bg-gray-50 border border-gray-200 text-gray-600 px-4 py-3 rounded-lg text-sm">
              Only a school administrator can add, deactivate or reactivate staff accounts.
            </div>
          )}
          {staffActionMsg && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{staffActionMsg}</div>
          )}

          {/* Staff list */}
          {staffLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <div className="space-y-2">
              {staffList.length === 0 && (
                <p className="text-sm text-muted-foreground">No staff accounts yet.</p>
              )}
              {staffList.map(s => (
                <div key={s.id} className="bg-white border border-gray-100 rounded-md p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-indigo-100 rounded-full flex items-center justify-center flex-shrink-0">
                      <span className="text-indigo-600 text-sm font-bold">
                        {(s.full_name || s.email).charAt(0).toUpperCase()}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-gray-900">{s.full_name}</p>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${ROLE_COLORS[s.role] ?? 'bg-gray-100 text-gray-600'}`}>
                          {ROLE_LABELS[s.role] ?? s.role}
                        </span>
                        {s.first_login && (
                          <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">
                            Awaiting first login
                          </span>
                        )}
                        {s.status === 'inactive' && (
                          <span className="text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full font-medium">Deactivated</span>
                        )}
                        {s.is_primary_admin && (
                          <span className="text-xs bg-blue-100 text-blue-600 px-2 py-0.5 rounded-full font-medium">Setup account</span>
                        )}

                      </div>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">{s.email}</p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {s.status === 'active' ? (
                        <>
                          <button onClick={() => resendCredentials(s.id)} disabled={resendingId === s.id}
                            className="text-xs border border-indigo-200 text-indigo-600 hover:bg-indigo-50 px-2.5 py-1.5 rounded-lg disabled:opacity-50 transition-colors">
                            {resendingId === s.id ? 'Sending…' : 'Resend Invite Link'}
                          </button>
                          {/* You can never deactivate yourself, and nobody can deactivate the setup account
                              (the school's recovery login) — the server refuses both, but showing a button
                              that always fails is just confusing. */}
                          {canManageStaff && s.id !== myStaffId && !s.is_primary_admin && (
                            <button onClick={() => deactivateStaff(s.id)}
                              className="text-xs border border-red-200 text-red-500 hover:bg-red-50 px-2.5 py-1.5 rounded-lg transition-colors">
                              Deactivate
                            </button>
                          )}
                        </>
                      ) : canManageStaff && (
                        <button onClick={() => reactivateStaff(s.id)} disabled={staffSeatsFull}
                          title={staffSeatsFull ? 'All staff seats on your plan are in use — deactivate another account or upgrade first' : undefined}
                          className="text-xs border border-green-200 text-green-600 hover:bg-green-50 px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                          Reactivate
                        </button>
                      )}
                    </div>
                  </div>
                  {resendMsg?.id === s.id && (
                    <p className={`text-xs mt-2 pl-12 ${resendMsg.ok ? 'text-green-600' : 'text-red-600'}`}>{resendMsg.text}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Add staff form — School Administrators only (the server refuses everyone else) */}
          <YearEndResponsibilities schoolId={schoolId} canManage={canManageStaff} />

          {canManageStaff && (() => {
            const limit = subscription?.staff_limit ?? null
            const count = staffList.filter(s => s.status === 'active').length
            const atLimit = limit !== null && count >= limit
            return (
              <div className="border-t border-gray-100 pt-5">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-4">Add Staff Account</p>
                {staffError && <div className="mb-3 bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-sm">{staffError}</div>}
                {staffSuccess && <div className="mb-3 bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-lg text-sm">{staffSuccess}</div>}
                {atLimit ? (
                  <div className="bg-amber-50 border border-amber-200 rounded-md px-4 py-3 text-sm text-amber-800">
                    You&apos;ve reached the staff limit for your plan ({limit} accounts). Upgrade to add more.
                  </div>
                ) : (
                  <form onSubmit={handleAddStaff} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <input type="text" placeholder="Full name *" value={staffForm.full_name} required
                        onChange={e => setStaffForm(f => ({ ...f, full_name: e.target.value }))}
                        className="border border-gray-200 rounded-md px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                      <input type="email" placeholder="Email address *" value={staffForm.email} required
                        onChange={e => setStaffForm(f => ({ ...f, email: e.target.value }))}
                        className="border border-gray-200 rounded-md px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                    </div>
                    <input type="tel" inputMode="numeric" placeholder="WhatsApp mobile (optional) — invite + password reset by code" value={staffForm.mobile}
                      data-testid="staff-add-mobile" onChange={e => setStaffForm(f => ({ ...f, mobile: e.target.value.replace(/[^\d+\s-]/g, '') }))}
                      className="w-full border border-gray-200 rounded-md px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" />
                    <div className="flex gap-3">
                      <select value={staffForm.role} onChange={e => setStaffForm(f => ({ ...f, role: e.target.value }))}
                        className="flex-1 border border-gray-200 rounded-md px-4 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300">
                        <option value="principal">Principal</option>
                        <option value="vice_principal">Vice Principal</option>
                        <option value="school_admin">School Administrator</option>
                      </select>
                      <button type="submit" disabled={staffSaving}
                        className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold px-6 py-2.5 rounded-md text-sm transition-colors whitespace-nowrap">
                        {staffSaving ? 'Sending…' : '+ Add & Send Invite'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )
          })()}
        </div>
      )}

      {/* ══ SECURITY TAB ══════════════════════════════════════════════════════ */}

      {tab === 'security' && (
        <div className="space-y-4">
          <div className="bg-white border border-gray-100 rounded-md p-6 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-gray-700">Change Password</h3>
              <p className="text-xs text-muted-foreground mt-0.5">Use a strong password with uppercase letters and numbers</p>
            </div>

            {pwdMsg && (
              <div className={`px-4 py-3 rounded-md text-sm border ${pwdMsg.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-100 text-red-600'}`}>
                {pwdMsg.text}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-4">
              {([
                { label: 'Current Password',     val: curPwd,     set: setCurPwd,     ph: 'Your current password',    auto: 'current-password' },
                { label: 'New Password',          val: newPwd,     set: setNewPwd,     ph: 'At least 8 characters',    auto: 'new-password' },
                { label: 'Confirm New Password',  val: confirmPwd, set: setConfirmPwd, ph: 'Repeat your new password', auto: 'new-password' },
              ] as const).map(({ label, val, set, ph, auto }) => (
                <div key={label}>
                  <label className="block text-xs font-semibold text-gray-500 mb-1.5">{label}</label>
                  <input type="password" value={val} onChange={e => set(e.target.value)}
                    placeholder={ph} autoComplete={auto} required
                    className="w-full border border-gray-200 rounded-md px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400" />
                </div>
              ))}

              {/* Strength checks */}
              {newPwd && (
                <div className="bg-gray-50 rounded-md px-4 py-3 space-y-1.5">
                  {pwdChecks.map(c => (
                    <div key={c.label} className={`flex items-center gap-2 text-xs ${c.ok ? 'text-green-600' : 'text-muted-foreground'}`}>
                      <span>{c.ok ? '✓' : '○'}</span>{c.label}
                    </div>
                  ))}
                </div>
              )}

              <button type="submit" disabled={pwdSaving || !curPwd || !newPwd || !confirmPwd}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50">
                {pwdSaving ? 'Changing…' : 'Change Password'}
              </button>
            </form>
          </div>

          {/* Session info */}
          <div className="bg-white border border-gray-100 rounded-md p-6">
            <h3 className="text-sm font-semibold text-gray-700 mb-1">Active Session</h3>
            <p className="text-xs text-muted-foreground mb-4">You are currently logged in on this device</p>
            <a href="/api/auth/logout"
              className="inline-block text-sm font-medium text-red-600 hover:text-red-800 border border-red-200 hover:bg-red-50 px-4 py-2 rounded-lg transition-colors">
              Log Out
            </a>
          </div>
        </div>
      )}

    </div>
  )
}

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

// "You pay ₹8,500 / year + GST · renews 31 Oct 2027 · reason" from the school's current plan term; hidden without one.
function MyPlanPrice() {
  const [term, setTerm] = useState<PlanTerm | null>(null)
  useEffect(() => {
    fetchJSON<{ tier: string; name: string; term: PlanTerm | null }>('/api/billing/plan')
      .then(r => setTerm(r.term))
      .catch(e => console.error('[plan-billing] plan', e))
  }, [])
  if (!term) return null
  const price = term.agreedPrice === 0 ? 'Complimentary'
    : `${inr(term.agreedPrice, Number.isInteger(term.agreedPrice) ? 0 : 2)} / ${term.billingPeriod === 'yearly' ? 'year' : 'month'} + GST`
  return (
    <div data-testid="plan-billing-price">
      <p className="text-sm font-semibold text-gray-800">{term.agreedPrice === 0 ? price : `You pay ${price}`}</p>
      <p className="text-xs text-muted-foreground mt-0.5">renews {fmtDay(term.endDate)}{term.discountReason ? ` · ${term.discountReason}` : ''}</p>
    </div>
  )
}

// The school's own bills, newest first, with a drawer for lines, GST and payments.
function MyBills() {
  const [bills, setBills] = useState<Bill[] | null>(null)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)
  const load = useCallback(async () => {
    setError('')
    try { setBills(await fetchJSON<Bill[]>('/api/billing/invoices')) }
    catch (e) { console.error('[plan-billing] bills', e); setError(e instanceof Error ? e.message : 'Something went wrong') }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
  useEffect(() => { load() }, [load])
  const open = bills?.find(b => b.id === openId) ?? null
  const suffix = (b: Bill) => b.status === 'due' ? `by ${fmtDay(b.dueDate)}` : b.status === 'overdue' ? `since ${fmtDay(b.dueDate)}`
    : b.status === 'part_paid' ? `${inr(Math.round((b.total - b.paid) * 100) / 100)} left` : undefined

  return (
    <div data-testid="plan-billing-bills">
      <p className="text-sm font-semibold text-gray-800">Bills</p>
      <p className="text-xs text-muted-foreground">Created automatically on the 1st of each month and emailed to you.</p>
      {error && (
        <p className="mt-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" role="alert" data-testid="plan-billing-bills-error">
          Couldn&apos;t load bills. <span className="text-xs">({error})</span>{' '}
          <button data-testid="plan-billing-bills-retry" onClick={load} className="underline font-medium">Try again</button>
        </p>
      )}
      {!bills && !error && <div className="mt-2 space-y-2" data-testid="plan-billing-bills-loading"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>}
      {bills && bills.length === 0 && <p className="text-sm text-muted-foreground mt-2" data-testid="plan-billing-bills-empty">No bills yet.</p>}
      {bills && bills.length > 0 && (
        <div className="mt-2 divide-y divide-gray-100">
          {bills.map(b => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm" data-testid={`plan-billing-bill-${b.id}`}>
              <span className="text-gray-700">{b.title}<span className="block text-xs text-muted-foreground">{b.isRequest ? 'Payment request ' : ''}{b.number ?? 'Nothing to charge'}</span></span>
              <span className="flex items-center gap-3">
                <span className="tabular-nums">{inr(b.total)}</span><BillStatusChip status={b.status} suffix={suffix(b)} />
                {b.invoiceUrl && !b.payUrl && <a href={new URL(b.invoiceUrl, window.location.origin).pathname} target="_blank" rel="noreferrer" data-testid={`plan-billing-bill-pdf-${b.id}`} className="px-2.5 py-1 rounded-md text-xs border border-gray-300 text-gray-700 hover:bg-gray-50">Invoice PDF</a>}
                {b.payUrl && <a href={new URL(b.payUrl, window.location.origin).pathname} data-testid={`plan-billing-bill-pay-${b.id}`} className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[#245b46] text-white hover:bg-[#1d4a39]">Pay now</a>}
                <button data-testid={`plan-billing-bill-view-${b.id}`} onClick={() => setOpenId(b.id)} className="px-2.5 py-1 rounded-md text-xs border border-gray-300 text-gray-700 hover:bg-gray-50">View</button>
              </span>
            </div>
          ))}
        </div>
      )}
      <Sheet open={!!open} onOpenChange={o => !o && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md" data-testid="plan-billing-bill-drawer">
          {open && <>
            <SheetHeader><SheetTitle>{open.title}</SheetTitle><SheetDescription>{open.number ?? 'No bill number (nothing to charge)'} · dated {fmtDay(open.billDate)} · due {fmtDay(open.dueDate)}</SheetDescription></SheetHeader>
            <div className="px-4 pb-6 space-y-4 text-sm">
              <BillStatusChip status={open.status} suffix={suffix(open)} />
              {open.cancelledReason && <p className="text-muted-foreground" data-testid="plan-billing-bill-cancelled">This bill was cancelled. There is nothing to pay.</p>}
              {open.payUrl && (
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2" data-testid="plan-billing-bill-pay-box">
                  {open.pendingChange && !open.pendingChangeApplied && <p className="text-gray-700">{open.pendingChange} switches on as soon as this bill is paid. Your current plan keeps working until then.</p>}
                  {open.requiresPayment && open.lockFrom && <p className="text-gray-700">{open.lockFrom <= open.billDate ? 'Your plan becomes active as soon as this bill is paid.' : `Please pay before ${fmtDay(open.lockFrom)} to avoid any interruption.`}</p>}
                  <a href={new URL(open.payUrl, window.location.origin).pathname} data-testid="plan-billing-bill-drawer-pay" className="inline-block px-3 py-1.5 rounded-md text-sm font-semibold bg-[#245b46] text-white hover:bg-[#1d4a39]">Pay {inr(Math.round((open.total - open.paid) * 100) / 100)} online</a>
                  <p className="text-xs text-muted-foreground">UPI, cards or net banking. The same link is in the bill email — you can forward it to your accountant.</p>
                </div>
              )}
              {open.lines.length === 0 ? <p className="text-muted-foreground">Nothing was used beyond your plan, so there is nothing to pay.</p> : (
                <div className="space-y-2">
                  {open.lines.map(l => (
                    <div key={l.id} className="flex justify-between gap-3"><span className="text-gray-800">{l.description}</span><span className="tabular-nums">{inr(l.amount)}</span></div>
                  ))}
                  <div className="border-t border-gray-200 pt-2 space-y-1 tabular-nums">
                    <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{inr(open.subtotal)}</span></div>
                    {open.gstLines.map(g => <div key={g.label} className="flex justify-between"><span className="text-muted-foreground">{g.label}</span><span>{inr(g.amount)}</span></div>)}
                    <div className="flex justify-between font-semibold"><span>Total</span><span>{inr(open.total)}</span></div>
                  </div>
                </div>
              )}
              {open.payments.length > 0 && (
                <div className="border-t border-gray-200 pt-3">
                  <p className="font-semibold text-gray-800">Payments received</p>
                  {open.payments.map(p => (
                    <div key={p.id} className="flex justify-between gap-3 mt-1"><span className="text-gray-700">{fmtDay(p.paidOn)}{p.reference ? ` · ${p.reference}` : ''}</span><span className="tabular-nums">{inr(p.amount)}</span></div>
                  ))}
                </div>
              )}
              {open.onlinePayments.some(o => o.refund) && (
                <div className="border-t border-gray-200 pt-3" data-testid="plan-billing-bill-refunds">
                  <p className="font-semibold text-gray-800">Refunded</p>
                  <p className="text-xs text-muted-foreground">Paid online after the bill was already settled, so returned in full to the same account.</p>
                  {open.onlinePayments.filter(o => o.refund).map(o => (
                    <div key={o.orderId} className="flex justify-between gap-3 mt-1"><span className="text-gray-700">{fmtDay(o.createdAt.slice(0, 10))} · {o.refund === 'success' ? 'refunded' : o.refund === 'pending' ? 'refund in progress' : 'refund being handled by WLYL'}</span><span className="tabular-nums">{inr(o.amount)}</span></div>
                  ))}
                </div>
              )}
            </div>
          </>}
        </SheetContent>
      </Sheet>
    </div>
  )
}

// This month's usage for the logged-in school (live).
function MyUsage() {
  const [data, setData] = useState<MyUsageResponse | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try { setData(await fetchJSON<MyUsageResponse>('/api/billing/usage')) }
    catch (e) { console.error('[plan-billing] usage', e); setError(e instanceof Error ? e.message : 'Something went wrong') }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / month change
  useEffect(() => { load() }, [load])

  if (error) return (
    <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" role="alert" data-testid="plan-billing-usage-error">
      Couldn&apos;t load this month&apos;s usage. <span className="text-xs">({error})</span>{' '}
      <button data-testid="plan-billing-usage-retry" onClick={load} className="underline font-medium">Try again</button>
    </p>
  )
  if (!data) return <div className="space-y-2" data-testid="plan-billing-usage-loading"><Skeleton className="h-4 w-48" /><Skeleton className="h-10 w-full" /></div>

  const [y, m] = data.month.split('-').map(Number)
  const nextFirst = firstOfMonth(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7))   // '1 Nov'
  const capped = data.charged.find(c => c.price.cap != null)
  const upcoming = data.charged.filter(c => c.nextPrice)
  return (
    <div data-testid="plan-billing-usage">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-gray-800">This month · {data.monthLabel}</p>
        <p className="text-xs text-muted-foreground">about <strong>{inr(data.extra)}</strong> extra so far · final on {nextFirst}</p>
      </div>
      {data.charged.length === 0 && data.counted.length === 0 && <p className="text-sm text-muted-foreground mt-2">Nothing used yet this month.</p>}
      <div className="mt-2 divide-y divide-gray-100">
        {data.charged.map(c => (
          <div key={c.meter.key} className="flex flex-wrap items-center justify-between gap-3 py-2.5" data-testid={`plan-billing-usage-${c.meter.key}`}>
            <span className="text-sm text-gray-700 w-40">{c.meter.name}</span>
            <div className="flex-1 min-w-[160px]"><UsageBar used={c.usage.used} included={c.usage.included} paused={c.usage.paused} unit="included" /></div>
            <span className="text-sm tabular-nums w-20 text-right">{c.usage.extra > 0 ? inr(c.usage.extra) : '—'}</span>
          </div>
        ))}
        {data.counted.map(c => (
          <div key={c.meter.key} className="flex justify-between py-2.5 text-sm" data-testid={`plan-billing-counted-${c.meter.key}`}><span className="text-gray-700">{c.meter.name}</span><span className="text-muted-foreground">{qty(c.quantity)} · included</span></div>
        ))}
      </div>
      {data.charged.filter(c => c.usage.paused).map(c => (
        <p key={c.meter.key} className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mt-2" role="status" data-testid={`plan-billing-paused-${c.meter.key}`}>
          {c.meter.name} reached this month&apos;s limit and {c.meter.key === 'whatsapp.message' ? 'sending is' : 'it is'} paused until {nextFirst}.{c.meter.key === 'whatsapp.message' ? ' Login and password messages still go out.' : ''}
        </p>
      ))}
      {capped && (
        <p className="text-xs text-muted-foreground mt-2">
          Extra {capped.meter.name.replace(/^[A-Z][a-z]+(?=\s|$)/, w => w.toLowerCase())} cost {capped.meter.unitSize > 1 ? extraPrice(capped.meter, capped.price.unitPrice) : `${inr(capped.price.unitPrice)} each`}.
          {capped.price.atCap === 'block' && ` Sending pauses at ${(capped.price.cap ?? 0).toLocaleString('en-IN')} this month.`}
        </p>
      )}
      {upcoming.map(c => (
        <p key={c.meter.key} className="text-xs text-amber-700 mt-1" data-testid={`plan-billing-next-${c.meter.key}`}>From {nextFirst}: {c.meter.name} {priceText(c.meter, c.nextPrice!)}</p>
      ))}
    </div>
  )
}
