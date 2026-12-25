'use client'

import SchoolDetailsPanel from '../../components/SchoolDetailsPanel'
import { useStaff } from '../../components/StaffContext'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { FullPageLoader } from '@/components/loaders'
import { useConfirm } from '@/components/ui/use-confirm'
import { overLimitMessage } from '@/lib/planChangeMessage'
import { planStatus, nextTerm, daysBetween, addDays } from '@/lib/planExpiry'
import { todayIST } from '@/lib/istDate'
import type { PlanRow, PlanTerm } from '@/lib/billingTypes'
import { PLAN_STATUS_STYLE, planStatusLabel } from '@/lib/planStatusUi'
import { Glyph } from '@/components/ui/glyph'
import { Loading } from '@/components/ui/loading'
import { readJson } from '@/lib/network/readJson'
import { saveFailed } from '@/lib/network/saveFailed'

type SchoolDetail = {
  id: number
  name: string
  type: string
  city: string
  country: string
  status: string
  phone?: string
  email?: string
  address?: string
  school_code?: string
  created_at: string
  tier?: string
  plan_start_date?: string | null
  plan_end_date?: string | null
  teacher_count?: number
  student_count?: number
  admin_email?: string
  admin_first_login?: boolean
}

type EditForm = {
  name: string; type: string; city: string; country: string
  phone: string; email: string; address: string; status: string
}

type Feature = { key: string; label: string; category: string }
type FeatureMatrix = Record<string, Record<string, boolean>>  // feature_key → { basic, standard, premium }

// Cumulative: Standard includes Basic features, Premium includes all — same rule lib/auth.ts's
// schoolHasFeature() enforces server-side. Kept in one place so the Portal Access toggles below
// can't drift from what a login actually checks.
const TIER_INCLUDES: Record<string, string[]> = {
  basic: ['basic'], standard: ['basic', 'standard'], premium: ['basic', 'standard', 'premium'],
}

/**
 * Whether `featureKey` is actually granted for `tier` by the plan matrix alone (no override) —
 * mirrors schoolHasFeature()'s bool_or(enabled) over every tier the plan includes. Missing rows
 * mean "not configured", which schoolHasFeature treats as disabled, not enabled — matching that
 * default is what this function is for.
 */
function planGrantsFeature(matrix: FeatureMatrix, tier: string | undefined, featureKey: string): boolean {
  if (!tier || tier === 'none') return false
  const fMatrix = matrix[featureKey]
  if (!fMatrix) return false
  return (TIER_INCLUDES[tier] ?? [tier]).some(t => fMatrix[t] === true)
}

const TIER_RANK: Record<string, number> = { none: 0, basic: 1, standard: 2, premium: 3 }
const inr = (n: number, decimals = 2) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
const shortDate = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const TIER_META = [
  { key: 'none',     label: 'No Plan',  color: 'gray',   border: 'border-gray-200',   bg: 'bg-gray-50',   ring: 'ring-2 ring-gray-400',    dot: 'border-gray-500 bg-gray-500',     badge: 'bg-gray-100 text-gray-600',     bullet: 'bg-gray-400' },
  { key: 'basic',    label: 'Basic',    color: 'green',  border: 'border-green-300',  bg: 'bg-green-50',  ring: 'ring-2 ring-green-500',   dot: 'border-green-500 bg-green-500',   badge: 'bg-green-100 text-green-700',   bullet: 'bg-green-500' },
  { key: 'standard', label: 'Standard', color: 'blue',   border: 'border-blue-300',   bg: 'bg-blue-50',   ring: 'ring-2 ring-blue-500',    dot: 'border-blue-500 bg-blue-500',     badge: 'bg-blue-100 text-blue-700',     bullet: 'bg-blue-500' },
  { key: 'premium',  label: 'Premium',  color: 'purple', border: 'border-purple-300', bg: 'bg-purple-50', ring: 'ring-2 ring-purple-500',  dot: 'border-purple-500 bg-purple-500', badge: 'bg-purple-100 text-purple-700', bullet: 'bg-purple-500' },
]

export default function SchoolDetailPage() {
  const params   = useParams()
  const router   = useRouter()
  const schoolId = params.id as string

  const [school, setSchool]       = useState<SchoolDetail | null>(null)
  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState('')
  const { confirm, ConfirmDialog } = useConfirm()

  // Feature plan config (from platform admin)
  const [features, setFeatures]   = useState<Feature[]>([])
  const [matrix, setMatrix]       = useState<FeatureMatrix>({})
  const [featLoading, setFeatLoading] = useState(true)

  // Subscription
  const [selectedTier, setSelectedTier] = useState<string>('none')
  const [savingSub, setSavingSub]       = useState(false)
  const [savedSub, setSavedSub]         = useState(false)
  const [endInput, setEndInput]         = useState('')      // plan end date being assigned ('' = default: 1 year from today)
  const [noExpiry, setNoExpiry]         = useState(false)
  const [savingTerm, setSavingTerm]     = useState(false)
  const [termMsg, setTermMsg]           = useState('')
  const [tierPopup, setTierPopup]       = useState<{ tier: string; from: string } | null>(null)
  // Plan price (#358): list prices, the agreed price in force today, and this save's choices (null = default).
  const { can }                         = useStaff()
  const canPlan                         = can('schools.plan')
  const [plans, setPlans]               = useState<PlanRow[]>([])
  const [term, setTerm]                 = useState<PlanTerm | null>(null)
  const [scheduled, setScheduled]       = useState<PlanTerm | null>(null)
  const [periodInput, setPeriodInput]   = useState<'yearly' | 'monthly' | null>(null)
  const [agreedInput, setAgreedInput]   = useState<string | null>(null)
  const [reasonInput, setReasonInput]   = useState<string | null>(null)
  const [planMsg, setPlanMsg]           = useState('')

  // Edit mode
  const [editing, setEditing]     = useState(false)
  const [editForm, setEditForm]   = useState<EditForm>({ name: '', type: '', city: '', country: '', phone: '', email: '', address: '', status: '' })
  const [savingEdit, setSavingEdit] = useState(false)

  // Reset password
  const [resetting, setResetting]   = useState(false)
  const [resetCreds, setResetCreds] = useState<{ email: string } | null>(null)

  // Portal access overrides (student-portal / parent-portal)
  const [portalOverrides, setPortalOverrides] = useState<Record<string, boolean>>({})
  const [savingPortal, setSavingPortal] = useState<string | null>(null)
  const [savedPortal, setSavedPortal] = useState<string | null>(null)
  const [portalConfirm, setPortalConfirm] = useState<{ key: string; label: string; enabled: boolean } | null>(null)

  // Portal backfill (activate access for students who never got a login)
  const [portalPending, setPortalPending] = useState<{ studentPortalEnabled: boolean; parentPortalEnabled: boolean; pendingCount: number } | null>(null)
  const [backfilling, setBackfilling] = useState(false)
  const [showBackfillConfirm, setShowBackfillConfirm] = useState(false)
  const [backfillResult, setBackfillResult] = useState<{ backfilled: number; credentials: { students: unknown[]; parents: unknown[] } } | null>(null)

  async function fetchPortalPending() {
    if (!can('schools.data')) return
    try {
      const res = await fetch(`/api/school-admin/students/backfill-portal?school_id=${schoolId}`)
      if (res.ok) setPortalPending(await res.json())
    } catch { /* non-critical */ }
  }

  async function handleBackfillPortal() {
    if (!portalPending) return
    setShowBackfillConfirm(false)
    const target = portalPending.studentPortalEnabled && portalPending.parentPortalEnabled ? 'both'
      : portalPending.studentPortalEnabled ? 'student' : 'parent'
    setBackfilling(true); setError('')
    try {
      const res = await fetch('/api/school-admin/students/backfill-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: Number(schoolId), target }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setBackfillResult(data)
      await fetchPortalPending()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to activate portal access')
    } finally { setBackfilling(false) }
  }

  useEffect(() => {
    async function load() {
      try {
        const [schoolRes, featRes, overridesRes, plansRes, subRes] = await Promise.all([
          fetch(`/api/schools/${schoolId}`),
          fetch('/api/platform/features'),
          fetch(`/api/platform/schools/${schoolId}/feature-overrides`),
          fetch('/api/platform/plans'),
          fetch(`/api/schools/${schoolId}/subscription`),
        ])
        if (plansRes.ok) setPlans(await plansRes.json())
        if (subRes.ok) {
          const sub = (await subRes.json()) as { term?: PlanTerm | null; scheduled?: PlanTerm | null }
          setTerm(sub.term ?? null)
          setScheduled(sub.scheduled ?? null)
        }
        const schoolData = await schoolRes.json()
        const featData   = await featRes.json()
        const overridesData = await overridesRes.json().catch(() => ({ overrides: {} }))

        if (!schoolRes.ok) throw new Error(schoolData.error)

        setSchool(schoolData)
        setSelectedTier(schoolData.tier || 'none')
        setEndInput(schoolData.tier && schoolData.tier !== 'none' ? (schoolData.plan_end_date ?? '') : '')
        setEditForm({
          name: schoolData.name || '', type: schoolData.type || 'Private',
          city: schoolData.city || '', country: schoolData.country || '',
          phone: schoolData.phone || '', email: schoolData.email || '',
          address: schoolData.address || '', status: schoolData.status || 'active',
        })

        if (featData.features) {
          setFeatures(featData.features)
          setMatrix(featData.matrix)
        }
        if (overridesRes.ok) setPortalOverrides(overridesData.overrides || {})
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load school')
      } finally {
        setLoading(false)
        setFeatLoading(false)
      }
    }
    load()
    fetchPortalPending()
  }, [schoolId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSaveSub() {
    setSavingSub(true); setSavedSub(false); setError(''); setPlanMsg('')
    const prevTier = school?.tier || 'none'
    try {
      const send = (confirmOverLimit: boolean) => fetch(`/api/schools/${schoolId}/subscription`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tier: selectedTier, confirm_over_limit: confirmOverLimit || undefined,
          ...(selectedTier !== 'none' && noExpiry ? { no_expiry: true } : {}),
          ...(selectedTier !== 'none' && !noExpiry && endInput && endInput !== (school?.plan_end_date ?? '') ? { plan_end_date: endInput } : {}),
          ...(billed ? { billingPeriod, agreedPrice: agreedNum, ...(reason.trim() ? { discountReason: reason.trim() } : {}) } : {}),
        }),
      })
      let res = await send(false)
      let data = await res.json()
      // A downgrade that leaves the school with more active staff than the new plan allows
      // is refused until the admin has seen the numbers and confirmed.
      if (res.status === 409 && data.code === 'OVER_SEAT_LIMIT') {
        const ok = await confirm(overLimitMessage(data), { title: 'This leaves the school over its staff limit', confirmText: 'Apply anyway', destructive: true })
        if (!ok) return
        res = await send(true)
        data = await res.json()
      }
      if (!res.ok) throw new Error(data.error)
      setSchool(s => s ? { ...s, tier: data.tier, plan_start_date: data.plan_start_date ?? s.plan_start_date, plan_end_date: data.plan_end_date ?? s.plan_end_date } : s)
      setEndInput(data.plan_end_date ?? '')
      setNoExpiry(data.no_expiry === true)
      setSavedSub(data.tier === selectedTier)
      // A mid-term downgrade is stored for renewal: the tier and today's term stay as they are.
      if (data.term && data.term.startDate <= today) setTerm(data.term)
      setScheduled(data.term && data.term.startDate > today ? data.term : null)
      setPeriodInput(null); setAgreedInput(null); setReasonInput(null)
      setPlanMsg(typeof data.message === 'string' ? data.message : '')
      setSelectedTier(data.tier)
      if (data.tier === selectedTier) setTierPopup({ tier: selectedTier, from: prevTier })
      setTimeout(() => setSavedSub(false), 3000)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally { setSavingSub(false) }
  }

  // Renew: one more year from the later of today / the current end. (An exact end date is chosen when the plan is assigned.)
  // Only the plan's dates change — the tier is re-sent as-is, so no seat check is triggered.
  async function handleTerm(body: { renew: true }) {
    if (!school?.tier || school.tier === 'none') return
    setSavingTerm(true); setTermMsg(''); setError('')
    try {
      const res = await fetch(`/api/schools/${schoolId}/subscription`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: school.tier, ...body }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setSchool(s => s ? { ...s, plan_start_date: data.plan_start_date, plan_end_date: data.plan_end_date } : s)
      setEndInput(data.plan_end_date ?? '')
      const cancelled = scheduled ? ' · The waiting plan change was cancelled' : ''
      setScheduled(null)
      setTermMsg(`Plan now runs until ${data.plan_end_date}${cancelled}`)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update plan dates')
    } finally { setSavingTerm(false) }
  }

  // Saving the current plan again replaces any change waiting to start.
  async function cancelScheduled() {
    if (!school?.tier) return
    setSavingTerm(true); setError(''); setPlanMsg('')
    try {
      const res = await fetch(`/api/schools/${schoolId}/subscription`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: school.tier }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setScheduled(null)
      setSelectedTier(school.tier)
      setPlanMsg(typeof data.message === 'string' ? data.message : '')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to cancel the plan change')
    } finally { setSavingTerm(false) }
  }

  async function handlePortalToggle(featureKey: string, enabled: boolean) {
    setSavingPortal(featureKey); setSavedPortal(null); setError('')
    try {
      const res = await fetch(`/api/platform/schools/${schoolId}/feature-overrides`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feature_key: featureKey, enabled }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setPortalOverrides(o => ({ ...o, [featureKey]: enabled }))
      setSavedPortal(featureKey)
      setTimeout(() => setSavedPortal(null), 3000)
      fetchPortalPending()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save portal access')
    } finally { setSavingPortal(null) }
  }

  function confirmPortalToggle() {
    if (!portalConfirm) return
    const { key, enabled } = portalConfirm
    setPortalConfirm(null)
    handlePortalToggle(key, enabled)
  }

  async function handleSaveEdit() {
    setSavingEdit(true); setError('')
    try {
      const res = await fetch(`/api/schools/${schoolId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // Status is a separate permission: leave it out unless this person may change it.
        body: JSON.stringify(can('schools.delete') ? editForm : { ...editForm, status: undefined }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setSchool(s => s ? { ...s, ...data } : s)
      setEditing(false)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save changes')
    } finally { setSavingEdit(false) }
  }

  async function handleResetPassword() {
    const ok = await confirm('Revoke active sessions and email a secure password reset link to this school admin?', { title: 'Reset password?', confirmText: 'Send reset link', destructive: true })
    if (!ok) return
    setResetting(true); setError('')
    try {
      const res = await fetch('/api/platform/schools/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: parseInt(schoolId) }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setResetCreds({ email: data.email })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset password')
    } finally { setResetting(false) }
  }

  async function handleDelete() {
    const ok = await confirm(`Permanently delete "${school?.name}"?`, { title: 'Delete school?', confirmText: 'Delete', destructive: true })
    if (!ok) return
    try {
      const res = await fetch(`/api/schools/${schoolId}`, { method: 'DELETE' })
      if (!res.ok) throw new Error()
      router.push('/platform-admin')
    } catch { setError('Failed to delete school') }
  }

  function getFeaturesForTier(tierKey: string): string[] {
    if (tierKey === 'none') return []
    const tiers = TIER_INCLUDES[tierKey] ?? [tierKey]
    return features
      .filter(f => {
        const fMatrix = matrix[f.key]
        // No config row = new feature, enabled by default for all tiers
        if (!fMatrix) return true
        return tiers.some(t => fMatrix[t] !== false)
      })
      .map(f => f.label)
  }

  const inputCls   = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-primary/25'
  const dateChanged = selectedTier !== 'none' && (noExpiry
    ? !!school?.plan_end_date || school?.tier === 'none'
    : !!endInput && endInput !== (school?.plan_end_date ?? ''))
  // What this save does to the school's plan price — mirrors PUT /api/schools/[id]/subscription.
  const today = todayIST()
  const billingPeriod = periodInput ?? term?.billingPeriod ?? 'yearly'
  const planRow = plans.find(p => p.tier === selectedTier)
  const listPrice = planRow ? (billingPeriod === 'yearly' ? planRow.yearly : planRow.monthly) : null
  const sameTerm = !!term && term.tier === selectedTier && term.billingPeriod === billingPeriod
  const agreedValue = agreedInput ?? (sameTerm ? String(term.agreedPrice) : listPrice == null ? '' : String(listPrice))
  const reason = reasonInput ?? (sameTerm ? term.discountReason ?? '' : '')
  const agreedNum = agreedValue.trim() === '' ? NaN : Number(agreedValue)
  const billed = selectedTier !== 'none' && !noExpiry && plans.length > 0
  const needsReason = listPrice != null && Number.isFinite(agreedNum) && (agreedNum < listPrice || agreedNum === 0)
  const priceError = !billed ? ''
    : listPrice == null ? `Set a ${billingPeriod} price for ${planRow?.name ?? selectedTier} on Plans & Pricing first.`
    : !Number.isFinite(agreedNum) || agreedNum < 0 ? 'Enter the agreed price.'
    : needsReason && reason.trim().length < 3 ? 'Give a reason for a price below the list price.'
    : reason.trim().length > 200 ? 'Reason is too long (200 characters at most).' : ''
  const priceChanged = billed && (!sameTerm || term.agreedPrice !== agreedNum || (term.discountReason ?? '') !== reason.trim())
  function billPreview(): string {
    if (!billed || priceError) return ''
    if (billingPeriod === 'monthly') return 'Billed monthly: the plan fee is added to each monthly bill.'
    const cur = term?.billingPeriod === 'yearly' ? term : null
    const started = nextTerm(school?.tier || 'none', { start: school?.plan_start_date ?? null, end: school?.plan_end_date ?? null }, selectedTier, null, today)?.started ?? true
    if (cur && !started) {
      if (TIER_RANK[selectedTier] < (TIER_RANK[cur.tier] ?? 0)) return `Downgrade: ${planRow?.name} starts on ${shortDate(addDays(cur.endDate, 1))}, when the current term ends. No bill now.`
      const remaining = daysBetween(today, cur.endDate) + 1
      const amount = Math.round((agreedNum - cur.agreedPrice) * remaining / (daysBetween(cur.startDate, cur.endDate) + 1) * 100) / 100
      return amount > 0 ? `Upgrade: ${inr(amount)} + GST is billed now for the remaining ${remaining} days.` : 'No bill: this term is already billed.'
    }
    if (agreedNum === 0) return 'No bill: complimentary.'
    const gst = Math.round(agreedNum * 18) / 100
    return `Saving creates a plan bill for ${inr(agreedNum + gst)} (${inr(agreedNum, 0)} + ${inr(gst, 0)} GST), dated ${shortDate(today)}, and emails the school admin.`
  }
  const hasChanged = school?.tier !== selectedTier || dateChanged || priceChanged
  const currentBadge = TIER_META.find(t => t.key === (school?.tier || 'none'))

  if (loading) return <FullPageLoader portal="platform-admin" message="Loading school details" />

  if (!school) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 font-medium">School not found</p>
          <Link href="/platform-admin" className="text-primary text-sm mt-2 block hover:underline">← Back</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {ConfirmDialog}
      {/* Top bar */}
      <div className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/platform-admin" className="text-muted-foreground hover:text-gray-600 text-sm">← Platform Admin</Link>
          <span className="text-gray-300">/</span>
          <span className="text-gray-800 font-medium text-sm">{school.name}</span>
        </div>
        <span className="bg-primary-soft text-primary-strong text-xs font-medium px-3 py-1 rounded-full">Platform Admin</span>
      </div>

      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex justify-between">
            <span>{error}</span>
            <button onClick={() => setError('')} className="text-red-400 hover:text-red-600 ml-4">✕</button>
          </div>
        )}

        {/* ── School Info Card ─────────────────────────────────────────────── */}
        <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
            <h2 className="font-semibold text-gray-900">School Info</h2>
            <div className="flex gap-2">
              {!can('schools.onboard') ? null : !editing ? (
                <button onClick={() => setEditing(true)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-primary/30 text-primary hover:bg-primary-soft transition-colors">
                  Edit
                </button>
              ) : (
                <>
                  <button onClick={() => setEditing(false)}
                    className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors">
                    Cancel
                  </button>
                  <button onClick={handleSaveEdit} disabled={savingEdit}
                    className="text-xs px-3 py-1.5 rounded-lg bg-primary text-white hover:bg-primary-strong transition-colors disabled:opacity-50">
                    {savingEdit ? 'Saving…' : 'Save Changes'}
                  </button>
                </>
              )}
            </div>
          </div>

          {editing ? (
            <div className="px-6 py-5 grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-gray-500 mb-1">School Name</label>
                <input type="text" value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Type</label>
                <select value={editForm.type} onChange={e => setEditForm(f => ({ ...f, type: e.target.value }))} className={inputCls}>
                  <option>Private</option><option>Public</option><option>Charter</option><option>International</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Status</label>
                <select value={editForm.status} disabled={!can('schools.delete')} onChange={e => setEditForm(f => ({ ...f, status: e.target.value }))} className={inputCls}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">City</label>
                <input type="text" value={editForm.city} onChange={e => setEditForm(f => ({ ...f, city: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Country</label>
                <input type="text" value={editForm.country} onChange={e => setEditForm(f => ({ ...f, country: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Email</label>
                <input type="email" value={editForm.email} onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Phone</label>
                <input type="tel" value={editForm.phone} onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))} className={inputCls} />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-gray-500 mb-1">Address</label>
                <textarea value={editForm.address} onChange={e => setEditForm(f => ({ ...f, address: e.target.value }))} rows={2} className={`${inputCls} resize-none`} />
              </div>
            </div>
          ) : (
            <div className="px-6 py-5">
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-xl bg-primary-soft flex items-center justify-center text-primary-strong font-bold text-xl flex-shrink-0">
                  {school.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xl font-bold text-gray-900">{school.name}</h1>
                    <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${school.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                      {school.status}
                    </span>
                    {currentBadge && (
                      <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full capitalize ${currentBadge.badge}`}>
                        {currentBadge.label}
                      </span>
                    )}
                  </div>
                  <p className="text-gray-500 text-sm mt-0.5">{[school.type, school.city, school.country].filter(Boolean).join(' · ')}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-4 border-t border-gray-100">
                <div>
                  <p className="text-xs text-muted-foreground">School ID</p>
                  <code className="text-xs font-mono text-primary-strong bg-primary-soft px-1.5 py-0.5 rounded mt-0.5 block truncate">{school.school_code || '—'}</code>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Teachers</p>
                  <p className="font-bold text-gray-900 text-lg">{school.teacher_count ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Students</p>
                  <p className="font-bold text-gray-900 text-lg">{school.student_count ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Created</p>
                  <p className="text-sm text-gray-700 mt-0.5">{new Date(school.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                </div>
              </div>

              {(school.email || school.phone || school.address) && (
                <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-gray-100">
                  {school.email && <div><p className="text-xs text-muted-foreground">Email</p><p className="text-sm text-gray-700 mt-0.5 truncate">{school.email}</p></div>}
                  {school.phone && <div><p className="text-xs text-muted-foreground">Phone</p><p className="text-sm text-gray-700 mt-0.5">{school.phone}</p></div>}
                  {school.address && <div><p className="text-xs text-muted-foreground">Address</p><p className="text-sm text-gray-700 mt-0.5 leading-snug">{school.address}</p></div>}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── School Admin Account ─────────────────────────────────────────── */}
        <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
            <div>
              <h2 className="font-semibold text-gray-900">School Admin Account</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Login credentials and access control</p>
            </div>
            {can('schools.reset') && <button onClick={handleResetPassword} disabled={resetting}
              className="text-xs px-3 py-1.5 rounded-lg border border-amber-200 text-amber-700 hover:bg-amber-50 transition-colors disabled:opacity-50 font-medium">
              {resetting ? 'Resetting…' : 'Reset Password'}
            </button>}
          </div>
          <div className="px-6 py-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <p className="text-xs text-muted-foreground mb-1">School ID (reference only — not a login)</p>
                <code className="text-sm font-mono text-primary-strong bg-primary-soft border border-primary/25 px-2 py-1 rounded block truncate">
                  {school.school_code || '—'}
                </code>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">Admin Email</p>
                <p className="text-sm text-gray-800">{school.admin_email || <span className="text-muted-foreground">Not set</span>}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">Account Status</p>
                {school.admin_first_login ? (
                  <span className="text-xs bg-amber-100 text-amber-700 px-2 py-1 rounded-full font-medium">Awaiting First Login</span>
                ) : (
                  <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full font-medium">Active</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── Subscription Plan ────────────────────────────────────────────── */}
        {!canPlan && <p className="text-sm text-gray-600" data-testid="plan-read-only">Your role can see the plan and access settings but not change them.</p>}
        <fieldset disabled={!canPlan} className="min-w-0 bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
            <div>
              <h2 className="font-semibold text-gray-900">Subscription Plan</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Features shown below are based on your{' '}
                <Link href="/platform-admin/features" className="text-primary hover:underline">Feature Plan config</Link>.
                Changes take effect immediately.
              </p>
            </div>
          </div>

          <div className="px-6 py-5">
            {featLoading ? (
              <Loading label="Loading plan features…" inline />
            ) : (
              <div className="grid grid-cols-2 gap-4">
                {TIER_META.map(tier => {
                  const tierFeatures = getFeaturesForTier(tier.key)
                  const isSelected   = selectedTier === tier.key

                  return (
                    <div
                      key={tier.key}
                      onClick={() => { setSelectedTier(tier.key); setAgreedInput(null); setReasonInput(null) }}
                      className={`relative rounded-xl border-2 p-5 cursor-pointer transition-all hover:shadow-md
                        ${tier.bg} ${tier.border}
                        ${isSelected ? tier.ring : ''}`}
                    >
                      {/* Radio + label */}
                      <div className="flex items-center gap-3 mb-3">
                        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                          isSelected ? tier.dot : 'border-gray-300 bg-white'
                        }`}>
                          {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                        <span className="font-bold text-gray-900 text-base">{tier.label}</span>
                        {tier.key !== 'none' && (
                          <span className="ml-auto text-xs font-semibold text-gray-500">
                            {tierFeatures.length} feature{tierFeatures.length !== 1 ? 's' : ''}
                          </span>
                        )}
                      </div>

                      {/* Feature list */}
                      {tier.key === 'none' ? (
                        <p className="text-xs text-muted-foreground ml-7">No features — school admin cannot log in.</p>
                      ) : tierFeatures.length === 0 ? (
                        <p className="text-xs text-muted-foreground ml-7 italic">
                          No features configured.{' '}
                          <Link href="/platform-admin/features" className="text-primary hover:underline" onClick={e => e.stopPropagation()}>
                            Set up Feature Plans →
                          </Link>
                        </p>
                      ) : (
                        <ul className="ml-7 space-y-1 max-h-40 overflow-y-auto">
                          {tierFeatures.map(f => (
                            <li key={f} className="flex items-center gap-2 text-xs text-gray-700">
                              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${tier.bullet}`} />
                              {f}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {selectedTier !== 'none' && (
              <div className="mt-5 rounded-lg border border-gray-200 p-4" data-testid="plan-end-field">
                <label className="block text-sm font-semibold text-gray-800" htmlFor="plan-end-date">Plan end date</label>
                <p className="text-xs text-gray-500 mt-0.5">
                  After this date (plus a 14-day grace period) the school is locked: teachers, students and parents can no longer log in,
                  and the school administrator can only export data and request a renewal. Nothing is deleted, and renewing restores everything.
                  Leave blank for one year from today.
                </p>
                <div className="flex flex-wrap items-center gap-3 mt-3">
                  <input id="plan-end-date" data-testid="plan-end-date" type="date" value={endInput} disabled={noExpiry}
                    onChange={e => setEndInput(e.target.value)}
                    className="border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:bg-gray-100 disabled:text-gray-400" />
                  {[{ label: '6 months', m: 6 }, { label: '1 year', m: 12 }, { label: '2 years', m: 24 }].map(o => (
                    <button key={o.m} type="button" disabled={noExpiry} data-testid={`plan-end-preset-${o.m}`}
                      onClick={() => { const d = new Date(); d.setMonth(d.getMonth() + o.m); setEndInput(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) }}
                      className="border border-gray-300 text-gray-700 hover:bg-gray-50 px-3 py-2 rounded-lg text-xs font-medium disabled:opacity-50">
                      {o.label}
                    </button>
                  ))}
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    <input data-testid="plan-no-expiry" type="checkbox" checked={noExpiry} onChange={e => setNoExpiry(e.target.checked)} />
                    No expiry
                  </label>
                </div>
              </div>
            )}

            {billed && (
              <div className="mt-5 rounded-lg border border-gray-200 p-4" data-testid="plan-price-field">
                <p className="text-sm font-semibold text-gray-800">Plan price</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                  <label className="text-xs text-gray-600">Billing
                    <select data-testid="plan-billing-period" value={billingPeriod}
                      onChange={e => { setPeriodInput(e.target.value as 'yearly' | 'monthly'); setAgreedInput(null); setReasonInput(null) }}
                      className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
                      <option value="yearly">Yearly</option>
                      <option value="monthly">Monthly</option>
                    </select>
                  </label>
                  <div className="text-xs text-gray-600">List price
                    <p className="mt-1 py-2 text-sm text-gray-900" data-testid="plan-list-price">{listPrice == null ? 'Not set' : `${inr(listPrice, 0)} / ${billingPeriod === 'yearly' ? 'year' : 'month'}`}</p>
                  </div>
                  <label className="text-xs text-gray-600">Agreed price (₹)
                    <input data-testid="plan-agreed-price" type="number" min={0} value={agreedValue} onChange={e => setAgreedInput(e.target.value)}
                      className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
                  </label>
                  <label className="text-xs text-gray-600">Reason{needsReason ? '' : ' (if below list)'}
                    <input data-testid="plan-discount-reason" type="text" maxLength={200} value={reason} onChange={e => setReasonInput(e.target.value)}
                      placeholder={needsReason ? 'Required, e.g. Founding school' : ''} aria-invalid={needsReason && reason.trim().length < 3}
                      className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
                  </label>
                </div>
                {priceError
                  ? <p className="mt-3 text-sm text-red-700" role="alert" data-testid="plan-price-error">{priceError}</p>
                  : <p className="mt-3 text-sm text-gray-700" data-testid="plan-bill-preview">{billPreview()}</p>}
              </div>
            )}

            {scheduled && (
              <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="plan-scheduled-change">
                <span>
                  This school moves to the <span className="font-semibold capitalize">{scheduled.tier}</span> plan on{' '}
                  {new Date(scheduled.startDate + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}.
                </span>
                <button type="button" onClick={cancelScheduled} disabled={savingTerm} data-testid="plan-scheduled-cancel"
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-medium disabled:opacity-50">
                  Cancel this change
                </button>
              </div>
            )}

            <div className="flex items-center gap-4 mt-5">
              <button onClick={handleSaveSub} disabled={savingSub || !hasChanged || !!priceError} data-testid="plan-assign-save"
                className="bg-primary hover:bg-primary-strong text-white px-6 py-2.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                {savingSub ? 'Saving…' : 'Assign Plan'}
              </button>
              {savedSub && <span className="text-green-600 text-sm font-medium">✓ Plan assigned — school admin sidebar updated</span>}
              {planMsg && <span className="text-sm text-gray-700" data-testid="plan-save-message">{planMsg}</span>}
              {!hasChanged && !savedSub && <span className="text-muted-foreground text-sm">No changes</span>}
            </div>

            {school?.tier && school.tier !== 'none' && (() => {
              const st = planStatus(school.tier, school.plan_end_date ?? null)
              return (
                <div className="mt-5 pt-5 border-t border-gray-100" data-testid="plan-term">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm font-semibold text-gray-800">Plan term</span>
                    <span data-testid="plan-term-status"
                      className={`text-xs px-2 py-0.5 rounded-full border ${PLAN_STATUS_STYLE[st.status]}`}>
                      {planStatusLabel(st.status, st.days_left, st.grace_ends, school.plan_end_date ?? null) || 'Active'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1" data-testid="plan-term-dates">
                    {school.plan_end_date
                      ? `${school.plan_start_date ?? '—'} → ${school.plan_end_date}`
                      : 'No end date set'}
                    {' · '}Renews and end-date changes never touch staff or data.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 mt-3">
                    {school.plan_end_date ? <button data-testid="plan-renew" onClick={() => handleTerm({ renew: true })} disabled={savingTerm}
                      className="border border-primary/30 text-primary hover:bg-primary-soft px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50">
                      {savingTerm ? 'Saving…' : 'Renew 1 year'}
                    </button> : <span className="text-xs text-gray-500">This plan has no expiry.</span>}
                    {termMsg && <span data-testid="plan-term-msg" className="text-green-600 text-sm font-medium">✓ {termMsg}</span>}
                  </div>
                </div>
              )
            })()}
          </div>
        </fieldset>

        {/* ── School details (onboarding info, setup checklist) ── */}
        <SchoolDetailsPanel schoolId={Number(schoolId)} />

        {/* ── Portal Access ────────────────────────────────────────────────── */}
        <fieldset disabled={!canPlan} className="min-w-0 bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-gray-100">
            <h2 className="font-semibold text-gray-900">Portal Access</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Controls whether onboarding students creates student/parent logins for this school.
              Roster data (names, grades, fees) is unaffected — only login credentials are gated.
            </p>
          </div>
          <div className="px-6 py-5 space-y-4">
            {[
              { key: 'student-portal', label: 'Student Portal Access' },
              { key: 'parent-portal',  label: 'Parent Portal Access' },
            ].map(({ key, label }) => {
              // An explicit override wins; otherwise this must show what the plan itself grants —
              // schoolHasFeature() denies student/parent login when the plan doesn't include the
              // portal, so a toggle defaulting to "on" here was showing access that didn't exist.
              const enabled = key in portalOverrides ? portalOverrides[key] : planGrantsFeature(matrix, school?.tier, key)
              return (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-sm text-gray-800">{label}</span>
                  <div className="flex items-center gap-3">
                    {savedPortal === key && <span className="text-green-600 text-xs font-medium">✓ Saved</span>}
                    <button
                      onClick={() => setPortalConfirm({ key, label, enabled: !enabled })}
                      disabled={savingPortal === key}
                      data-testid={`portal-toggle-${key}`} role="switch" aria-checked={enabled} aria-label={label}
                      className={`relative w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${enabled ? 'bg-primary' : 'bg-gray-300'}`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-transform ${enabled ? 'translate-x-5' : ''}`} />
                    </button>
                  </div>
                </div>
              )
            })}

            {portalPending && portalPending.pendingCount > 0 && (portalPending.studentPortalEnabled || portalPending.parentPortalEnabled) && (
              <div className="pt-3 border-t border-gray-100 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-800">{portalPending.pendingCount} student{portalPending.pendingCount !== 1 ? 's' : ''} missing a login</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Onboarded while the portal was disabled, or before this feature existed.</p>
                </div>
                <button onClick={() => setShowBackfillConfirm(true)} disabled={backfilling}
                  data-testid="platform-activate-portal-access-btn"
                  className="flex-shrink-0 ml-4 text-sm px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-medium transition-colors disabled:opacity-50">
                  {backfilling ? 'Activating…' : 'Activate Portal Access'}
                </button>
              </div>
            )}
          </div>
        </fieldset>

        {/* ── AI Access ────────────────────────────────────────────────────── */}
        <fieldset disabled={!canPlan} className="min-w-0"><AiAccessCard schoolId={schoolId}
          studentPortalEnabled={'student-portal' in portalOverrides ? portalOverrides['student-portal'] : planGrantsFeature(matrix, school?.tier, 'student-portal')} /></fieldset>

        {/* ── Watchline ────────────────────────────────────────────────────── */}
        {can('logs') && <fieldset disabled={!canPlan} className="min-w-0"><WatchlineCard schoolId={schoolId} schoolName={school?.name ?? ''} portalOverrides={portalOverrides} /></fieldset>}

        {/* ── Danger Zone ──────────────────────────────────────────────────── */}
        {can('schools.delete') && <div className="bg-white rounded-2xl border border-red-200 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-red-100 bg-red-50">
            <h2 className="font-semibold text-red-800">Danger Zone</h2>
            <p className="text-xs text-red-600 mt-0.5">Permanent — cannot be undone.</p>
          </div>
          <div className="px-6 py-5 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-900">Delete this school</p>
              <p className="text-xs text-gray-500 mt-0.5">Removes the school and all associated data — teachers, students, classes, attendance records.</p>
            </div>
            <button onClick={handleDelete}
              className="ml-6 flex-shrink-0 text-sm px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium transition-colors">
              Delete School
            </button>
          </div>
        </div>}
      </div>

      {/* Reset Password Credentials Modal */}
      {resetCreds && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl">
            <div className="bg-amber-500 px-6 py-5 rounded-t-2xl">
              <h3 className="text-white font-bold text-lg">Reset Link Sent</h3>
              <p className="text-amber-100 text-sm mt-0.5">Active sessions were revoked</p>
            </div>
            <div className="px-6 py-5">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
                <div>
                  <p className="text-xs text-amber-700 font-semibold uppercase tracking-wide mb-1">Admin Email (Login)</p>
                  <code className="text-sm font-mono text-amber-900 bg-white border border-amber-200 rounded px-3 py-2 block">{resetCreds.email}</code>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-3 bg-gray-50 rounded-lg px-3 py-2">
                The one-time link expires in one hour and invalidates any older reset link.
              </p>
              <button onClick={() => setResetCreds(null)}
                className="w-full mt-4 bg-primary hover:bg-primary-strong text-white py-2.5 rounded-xl text-sm font-medium transition-colors">
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Tier Assignment Confirmation Popup ── */}
      {tierPopup && school && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            {(() => {
              const meta = TIER_META.find(t => t.key === tierPopup.tier) ?? TIER_META[0]
              const fromMeta = TIER_META.find(t => t.key === tierPopup.from) ?? TIER_META[0]
              const isUpgrade = ['none','basic','standard','premium'].indexOf(tierPopup.tier) > ['none','basic','standard','premium'].indexOf(tierPopup.from)
              return (
                <>
                  <div className={`${meta.bg} px-6 py-5 border-b ${meta.border}`}>
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full ${meta.bg} border-2 ${meta.border} flex items-center justify-center`}>
                        <svg className="w-5 h-5 text-gray-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <div>
                        <h3 className="font-bold text-gray-900 text-base">Plan {isUpgrade ? 'Upgraded' : 'Changed'}!</h3>
                        <p className="text-gray-500 text-xs">{school.name}</p>
                      </div>
                    </div>
                  </div>
                  <div className="px-6 py-5">
                    <div className="flex items-center justify-center gap-4 mb-4">
                      <div className="text-center">
                        <span className={`text-sm font-semibold px-2.5 py-1 rounded-full ${fromMeta.badge}`}>{fromMeta.label}</span>
                        <p className="text-xs text-muted-foreground mt-1">Before</p>
                      </div>
                      <svg className="w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                      </svg>
                      <div className="text-center">
                        <span className={`text-sm font-bold px-2.5 py-1 rounded-full ${meta.badge}`}>{meta.label}</span>
                        <p className="text-xs text-muted-foreground mt-1">Now</p>
                      </div>
                    </div>
                    <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2 mb-4 text-center">
                      School admin will see updated features on next login.
                    </p>
                    <button onClick={() => setTierPopup(null)}
                      className="w-full bg-primary hover:bg-primary-strong text-white py-2.5 rounded-xl text-sm font-medium transition-colors">
                      Done
                    </button>
                  </div>
                </>
              )
            })()}
          </div>
        </div>
      )}

      {/* ── Portal Toggle Confirmation Popup ── */}
      {portalConfirm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            <div className={`px-6 py-5 border-b ${portalConfirm.enabled ? 'bg-primary-soft border-primary/25' : 'bg-amber-50 border-amber-100'}`}>
              <h3 className="font-bold text-gray-900 text-base">
                {portalConfirm.enabled ? 'Enable' : 'Disable'} {portalConfirm.label}?
              </h3>
            </div>
            <div className="px-6 py-5">
              <p className="text-sm text-gray-600">
                {portalConfirm.enabled
                  ? `Students/parents onboarded going forward will get logins. Existing students missing one can be activated here, or by the school via "Activate Portal Access" on their onboarding screen.`
                  : `Existing logins will stop working immediately, and no new logins will be created on onboarding. Passwords are not deleted — re-enabling restores access instantly.`}
              </p>
              <div className="flex gap-3 mt-5">
                <button onClick={() => setPortalConfirm(null)} data-testid="portal-confirm-cancel"
                  className="flex-1 border border-gray-200 text-gray-600 hover:bg-gray-50 py-2.5 rounded-xl text-sm font-medium transition-colors">
                  Cancel
                </button>
                <button onClick={confirmPortalToggle} data-testid="portal-confirm-confirm"
                  className={`flex-1 text-white py-2.5 rounded-xl text-sm font-medium transition-colors ${portalConfirm.enabled ? 'bg-primary hover:bg-primary-strong' : 'bg-amber-600 hover:bg-amber-700'}`}>
                  {portalConfirm.enabled ? 'Enable' : 'Disable'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Backfill Confirmation Popup ── */}
      {showBackfillConfirm && portalPending && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            <div className="bg-teal-50 border-b border-teal-100 px-6 py-5">
              <h3 className="font-bold text-gray-900 text-base">Activate Portal Access?</h3>
            </div>
            <div className="px-6 py-5">
              <p className="text-sm text-gray-600">
                This will generate new login credentials for <strong>{portalPending.pendingCount}</strong> existing
                student{portalPending.pendingCount !== 1 ? 's' : ''} (and any linked parents) who don&apos;t have one yet,
                and send welcome emails where an email address is on file. This cannot be undone.
              </p>
              <div className="flex gap-3 mt-5">
                <button onClick={() => setShowBackfillConfirm(false)} data-testid="platform-backfill-confirm-cancel"
                  className="flex-1 border border-gray-200 text-gray-600 hover:bg-gray-50 py-2.5 rounded-xl text-sm font-medium transition-colors">
                  Cancel
                </button>
                <button onClick={handleBackfillPortal} data-testid="platform-backfill-confirm-confirm"
                  className="flex-1 bg-teal-600 hover:bg-teal-700 text-white py-2.5 rounded-xl text-sm font-medium transition-colors">
                  Activate
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Backfill Result Summary ── */}
      {backfillResult && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            <div className="bg-teal-600 px-6 py-5 rounded-t-2xl">
              <h3 className="text-white font-bold text-lg">Portal Access Activated</h3>
            </div>
            <div className="px-6 py-5">
              <p className="text-sm text-gray-600">
                Generated logins for <strong>{backfillResult.credentials.students.length}</strong> student{backfillResult.credentials.students.length !== 1 ? 's' : ''}
                {backfillResult.credentials.parents.length > 0 && <> and <strong>{backfillResult.credentials.parents.length}</strong> parent{backfillResult.credentials.parents.length !== 1 ? 's' : ''}</>}.
                Welcome emails were sent where an email address was on file.
              </p>
              <p className="text-xs text-muted-foreground mt-3 bg-gray-50 rounded-lg px-3 py-2">
                Individual credentials aren&apos;t shown here — the school admin can view/reset them from the student onboarding screen.
              </p>
              <button onClick={() => setBackfillResult(null)}
                className="w-full mt-4 bg-primary hover:bg-primary-strong text-white py-2.5 rounded-xl text-sm font-medium transition-colors">
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── AI Access card ────────────────────────────────────────────────────────────
// Separate from Subscription Plan (school_subscriptions) and from the AI Hub
// RAG chatbot (built on a different branch, not wired up here). This card only
// reads/writes school_ai_access.tier — 'ai_pro' persists the selection but has
// no working chatbot behind it yet, so it's shown with a "Coming soon" badge.
const AI_TIER_META: { key: string; label: string; desc: string }[] = [
  { key: 'none',     label: 'None',     desc: 'No AI Access assigned to this school.' },
  { key: 'ai_basic', label: 'AI Basic', desc: 'Curated panel of external AI tools (Gemini, Claude, ChatGPT) shown in the student AI Hub sidebar. No chatbot, no API costs.' },
  { key: 'ai_pro',   label: 'AI Pro',   desc: 'Full doubt-clearing AI chatbot. Coming soon — not available yet.' },
]

function AiAccessCard({ schoolId, studentPortalEnabled }: { schoolId: string; studentPortalEnabled: boolean }) {
  const [tier, setTier]             = useState('none')
  const [selectedTier, setSelectedTier] = useState('none')
  const [loading, setLoading]       = useState(true)
  const [saving, setSaving]         = useState(false)
  const [saved, setSaved]           = useState(false)
  const [error, setError]           = useState('')

  useEffect(() => {
    fetch(`/api/schools/${schoolId}/ai-access`)
      .then(readJson)
      .then(d => { setTier(d.tier || 'none'); setSelectedTier(d.tier || 'none') })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [schoolId])

  async function handleSave() {
    setSaving(true); setSaved(false); setError('')
    try {
      const res = await fetch(`/api/schools/${schoolId}/ai-access`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: selectedTier }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setTier(data.tier)
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save AI Access')
    } finally { setSaving(false) }
  }

  const hasChanged = tier !== selectedTier

  return (
    <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
      <div className="px-6 py-4 border-b border-gray-100">
        <h2 className="font-semibold text-gray-900">AI Access</h2>
        <p className="text-xs text-gray-500 mt-0.5">
          Assign AI tooling access for this school&apos;s students. Requires Student Portal Access to be enabled.
        </p>
      </div>

      {!studentPortalEnabled ? (
        <div className="px-6 py-8 text-center" data-testid="ai-access-locked">
          <p className="text-sm text-gray-500 font-medium"><Glyph name="lock" /> Enable Student Portal Access first</p>
          <p className="text-xs text-muted-foreground mt-1">AI Access can only be assigned once students have portal logins.</p>
        </div>
      ) : loading ? (
        <div className="px-6 py-5"><Loading inline /></div>
      ) : (
        <div className="px-6 py-5">
          {error && <div className="mb-4 text-sm text-red-600">{error}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {AI_TIER_META.map(t => {
              const isSelected = selectedTier === t.key
              return (
                <div
                  key={t.key}
                  onClick={() => setSelectedTier(t.key)}
                  data-testid={`ai-access-option-${t.key}`}
                  className={`relative rounded-xl border-2 p-4 cursor-pointer transition-all hover:shadow-md ${
                    isSelected ? 'border-primary ring-2 ring-primary/25 bg-primary-soft' : 'border-gray-200 bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                      isSelected ? 'border-primary bg-primary' : 'border-gray-300 bg-white'
                    }`}>
                      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                    <span className="font-bold text-gray-900 text-sm">{t.label}</span>
                    {t.key === 'ai_pro' && (
                      <span className="ml-auto text-xs font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full flex-shrink-0">
                        Coming soon
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 ml-6">{t.desc}</p>
                </div>
              )
            })}
          </div>

          <div className="flex items-center gap-4 mt-5">
            <button onClick={handleSave} disabled={saving || !hasChanged}
              data-testid="ai-access-save-btn"
              className="bg-primary hover:bg-primary-strong text-white px-6 py-2.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
              {saving ? 'Saving…' : 'Save AI Access'}
            </button>
            {saved && (
              <span className="text-green-600 text-sm font-medium">
                ✓ Saved{selectedTier === 'ai_pro' ? ' — AI Pro is coming soon, no chatbot enabled yet' : ''}
              </span>
            )}
            {!hasChanged && !saved && <span className="text-muted-foreground text-sm">No changes</span>}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Watchline card ────────────────────────────────────────────────────────────
function WatchlineCard({ schoolId, schoolName, portalOverrides }: { schoolId: string; schoolName: string; portalOverrides: Record<string, boolean> }) {
  const [enabled, setEnabled]   = useState(false)
  const [saving, setSaving]     = useState(false)
  const [saved, setSaved]       = useState(false)
  const [recentErrors, setRecentErrors] = useState<Array<{
    id: number; severity: string; error_message: string; route: string | null; created_at: string
  }>>([])
  const [errLoading, setErrLoading] = useState(true)

  // Override state comes from the parent page's own feature-overrides fetch
  // (Promise.all'd alongside school + features) — no need for a second,
  // identical request here.
  useEffect(() => {
    setEnabled(portalOverrides['api-monitoring'] === true)
  }, [portalOverrides])

  useEffect(() => {
    // Recent errors are specific to this card and aren't fetched anywhere
    // else on the page, so this one stays.
    fetch(`/api/platform/watchline?type=error&school_id=${schoolId}&page=0`)
      .then(r => r.ok ? r.json() : { rows: [] })
      .then(d => setRecentErrors((d.rows || []).slice(0, 5)))
      .catch(() => {})
      .finally(() => setErrLoading(false))
  }, [schoolId])

  async function toggleMonitoring() {
    setSaving(true); setSaved(false)
    const nextEnabled = !enabled
    try {
      const res = await fetch(`/api/platform/schools/${schoolId}/feature-overrides`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feature_key: 'api-monitoring', enabled: nextEnabled }),
      })
      if (res.ok) { setEnabled(nextEnabled); setSaved(true); setTimeout(() => setSaved(false), 3000) }
      else await saveFailed(res, 'Monitoring was not changed. Please try again.')
    } finally { setSaving(false) }
  }

  const SEV: Record<string, string> = {
    info: 'bg-blue-100 text-blue-700', warn: 'bg-amber-100 text-amber-700',
    error: 'bg-red-100 text-red-700', critical: 'bg-red-700 text-white',
  }

  return (
    <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-gray-900">Watchline</h2>
            {enabled && (
              <span className="inline-flex items-center gap-1 text-xs text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-500 animate-pulse" />
                Monitoring active
              </span>
            )}
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            API request monitoring for {schoolName}. Errors are always captured; request logs require monitoring to be on.
          </p>
        </div>
        <a href={`/platform-admin/logs?school_id=${schoolId}`}
          className="text-xs text-muted-foreground hover:text-gray-700 underline underline-offset-2 flex-shrink-0 ml-4">
          View logs →
        </a>
      </div>
      <div className="px-6 py-5 space-y-4">
        {/* Toggle */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-gray-800">Request monitoring</p>
            <p className="text-xs text-muted-foreground mt-0.5">Captures route, latency, and actor for every API call from this school</p>
          </div>
          <div className="flex items-center gap-3">
            {saved && <span className="text-green-600 text-xs font-medium">✓ Saved</span>}
            <button onClick={toggleMonitoring} disabled={saving}
              data-testid="watchline-toggle"
              className={`relative w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${enabled ? 'bg-teal-500' : 'bg-gray-300'}`}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${enabled ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>

        {/* Recent errors */}
        <div className="border-t border-gray-100 pt-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Recent errors</p>
            <a href={`/platform-admin/logs?school_id=${schoolId}&type=error`}
              className="text-xs text-muted-foreground hover:text-gray-700 underline underline-offset-2">
              View all →
            </a>
          </div>
          {errLoading ? (
            <Loading inline />
          ) : recentErrors.length === 0 ? (
            <p className="text-xs text-muted-foreground">No errors recorded for this school.</p>
          ) : (
            <div className="space-y-2">
              {recentErrors.map(e => (
                <div key={e.id} className="flex items-start gap-2 text-xs">
                  <span className={`flex-shrink-0 px-1.5 py-0.5 rounded text-[11px] font-semibold ${SEV[e.severity] || 'bg-gray-100 text-gray-600'}`}>
                    {e.severity}
                  </span>
                  <span className="text-gray-700 truncate flex-1" title={e.error_message}>{e.error_message}</span>
                  <span className="flex-shrink-0 text-gray-300 font-mono">
                    {new Date(e.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Download link */}
        <div className="border-t border-gray-100 pt-4 flex gap-3">
          <a href={`/api/platform/watchline?school_id=${schoolId}&type=request&export=csv`}
            className="text-xs text-gray-500 hover:text-gray-800 underline underline-offset-2">
            Download requests CSV
          </a>
          <span className="text-gray-200">·</span>
          <a href={`/api/platform/watchline?school_id=${schoolId}&type=error&export=csv`}
            className="text-xs text-gray-500 hover:text-gray-800 underline underline-offset-2">
            Download errors CSV
          </a>
          <span className="text-gray-200">·</span>
          <a href={`/api/platform/watchline?school_id=${schoolId}&type=error&export=json`}
            className="text-xs text-gray-500 hover:text-gray-800 underline underline-offset-2">
            JSON
          </a>
        </div>
      </div>
    </div>
  )
}
