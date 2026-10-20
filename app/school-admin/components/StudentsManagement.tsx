'use client'

import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import dynamic from 'next/dynamic'
import { Users, Eye, Pencil, ChevronRight } from 'lucide-react'
import { isValidName, NAME_INVALID_MESSAGE } from '@/lib/nameValidation'
import { sanitizeMobileTyping } from '@/lib/phone'
import { EMAIL_RE, INDIAN_MOBILE_RE, parsePositiveInteger } from '@/lib/studentValidation'
import { EmptyState } from '@/components/ui/empty-state'
import { useConfirm } from '@/components/ui/use-confirm'

type Props = { schoolId: number; refreshKey?: number }

const PAGE_SIZE = 50
type ClassCount = { grade: string | null; section: string | null; status: string; count: number }
type Summary = { counts: { total: number; active: number; inactive: number }; classes: ClassCount[] }

type Student = {
  id: number
  name: string
  email: string
  grade: string
  section: string
  roll_number: string
  school_roll_number: number | null
  parent_name: string
  parent_phone: string
  parent_email: string
  phone: string
  status: string
}

type DupStudentRecord = {
  id: number; name: string; grade: string; section: string
  school_roll_number: number | null; roll_number: string
  phone: string; parent_phone: string; parent_name: string
  created_at: string; status: string
}

type DupGroup = {
  keep: DupStudentRecord
  duplicates: (DupStudentRecord & { reason: string })[]
  reason: string
}

type EditForm = Partial<Student>

type DuplicatesPanelProps = {
  dupGroups: DupGroup[]
  dupLoading: boolean
  dupError: string
  dupResult: { deleted: number; skipped: number; errors: Array<{ dup_id: number; reason: string }> } | null
  dupTotalCount: number
  selectedDupGroups: Set<number>
  dupDeleting: boolean
  dupConfirm: 'selected' | 'all' | null
  onScan: () => void
  onSelectGroup: (keepId: number, checked: boolean) => void
  onSelectAll: (checked: boolean) => void
  onDeleteSelected: () => void
  onDeleteAll: () => void
  onConfirmDelete: (mode: 'selected' | 'all') => void
  onCancelConfirm: () => void
}

function DuplicatesPanel({
  dupGroups, dupLoading, dupError, dupResult, dupTotalCount, selectedDupGroups,
  dupDeleting, dupConfirm, onScan, onSelectGroup, onSelectAll,
  onDeleteSelected, onDeleteAll, onConfirmDelete, onCancelConfirm,
}: DuplicatesPanelProps) {
  const selectedCount = selectedDupGroups.size
  const selectedDupCount = Array.from(selectedDupGroups).reduce((sum, keepId) => {
    const g = dupGroups.find(g => g.keep.id === keepId)
    return sum + (g ? g.duplicates.length : 0)
  }, 0)

  function reasonLabel(reason: string) {
    if (reason === 'roll_number') return 'Same roll number'
    if (reason === 'name+parent_phone') return 'Same name + parent phone'
    if (reason === 'name+phone') return 'Same name + phone'
    return reason
  }

  function fmtTime(iso: string) {
    try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
    catch { return iso }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          {dupTotalCount > 0 && !dupLoading && (
            <p className="text-sm text-orange-700 font-semibold">
              Found {dupTotalCount} duplicate record{dupTotalCount !== 1 ? 's' : ''} in {dupGroups.length} group{dupGroups.length !== 1 ? 's' : ''}
            </p>
          )}
          {!dupLoading && dupTotalCount === 0 && dupGroups.length === 0 && (
            <p className="text-sm text-muted-foreground">No duplicates found</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            data-testid="scan-duplicates-btn"
            onClick={onScan}
            disabled={dupLoading}
            className="flex items-center gap-2 px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-40">
            <svg className={`w-3.5 h-3.5 ${dupLoading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            {dupLoading ? 'Scanning...' : 'Scan for Duplicates'}
          </button>
          {dupTotalCount > 0 && (
            <button
              data-testid="delete-all-duplicates-btn"
              onClick={onDeleteAll}
              disabled={dupDeleting}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium disabled:opacity-40">
              Delete All Duplicates
            </button>
          )}
        </div>
      </div>

      {dupError && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{dupError}</div>
      )}

      {dupResult && (dupResult.deleted > 0 || dupResult.skipped > 0) && (
        <div className={`mb-4 border px-4 py-3 rounded-lg text-sm ${dupResult.skipped > 0 ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-green-50 border-green-200 text-green-700'}`}>
          <p className="font-medium">
            {dupResult.deleted > 0 && `Merged and removed ${dupResult.deleted} duplicate${dupResult.deleted !== 1 ? 's' : ''}.`}
            {dupResult.deleted > 0 && dupResult.skipped > 0 && ' '}
            {dupResult.skipped > 0 && `${dupResult.skipped} left untouched — they still have payment or waiver history that conflicts with the record being kept.`}
          </p>
          {dupResult.errors.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {dupResult.errors.map(e => {
                const name = dupGroups.flatMap(g => g.duplicates).find(d => d.id === e.dup_id)?.name
                return (
                  <li key={e.dup_id}>
                    <span className="font-medium">{name || `Student #${e.dup_id}`}:</span> {e.reason}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {dupGroups.length > 0 && (
        <div className="mb-3 flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input type="checkbox"
              checked={selectedDupGroups.size === dupGroups.length}
              onChange={e => onSelectAll(e.target.checked)}
              className="rounded border-gray-300" />
            Select All
          </label>
          {selectedCount > 0 && (
            <button
              data-testid="delete-selected-duplicates-btn"
              onClick={onDeleteSelected}
              disabled={dupDeleting}
              className="px-3 py-1 bg-red-100 hover:bg-red-200 text-red-700 rounded-lg text-xs font-medium disabled:opacity-40">
              Delete Selected ({selectedDupCount} duplicate{selectedDupCount !== 1 ? 's' : ''})
            </button>
          )}
        </div>
      )}

      {dupLoading && (
        <div className="py-12 text-center text-muted-foreground">
          <div className="w-6 h-6 border-2 border-orange-400 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          Scanning for duplicates...
        </div>
      )}

      {!dupLoading && dupGroups.length === 0 && dupTotalCount === 0 && (
        <div className="bg-white rounded-md border border-gray-200 py-12 text-center">
          <p className="text-muted-foreground text-sm">Click &quot;Scan for Duplicates&quot; to check for duplicate students</p>
        </div>
      )}

      <div className="space-y-4">
        {dupGroups.map(group => (
          <div key={group.keep.id}
            className={`bg-white rounded-md border overflow-hidden ${selectedDupGroups.has(group.keep.id) ? 'border-orange-300' : 'border-gray-200'}`}>
            <div className="px-5 py-3 bg-orange-50 border-b border-orange-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <input type="checkbox"
                  checked={selectedDupGroups.has(group.keep.id)}
                  onChange={e => onSelectGroup(group.keep.id, e.target.checked)}
                  className="rounded border-gray-300" />
                <div>
                  <span className="font-semibold text-orange-800 text-sm">{group.keep.name}</span>
                  <span className="ml-2 text-xs text-orange-600">
                    Grade {group.keep.grade}{group.keep.section ? ` · Section ${group.keep.section}` : ''}
                    {group.keep.school_roll_number != null ? ` · Roll ${group.keep.school_roll_number}` : ''}
                  </span>
                  <span className="ml-2 text-xs text-muted-foreground">— {reasonLabel(group.reason)}</span>
                </div>
              </div>
              <button
                data-testid={`delete-group-${group.keep.id}`}
                onClick={() => onSelectGroup(group.keep.id, true)}
                className="text-xs text-red-600 hover:text-red-800 border border-red-200 hover:border-red-400 px-2 py-1 rounded-lg transition-colors">
                Select Group
              </button>
            </div>

            <div className="divide-y divide-gray-100">
              <div className="px-5 py-3 flex items-center gap-4 bg-green-50/30">
                <span className="text-xs font-semibold text-green-700 w-14 flex-shrink-0">KEEP</span>
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-gray-900">{group.keep.name}</span>
                  <span className="ml-2 text-xs text-muted-foreground font-mono">{group.keep.roll_number}</span>
                </div>
                <span className="text-xs text-muted-foreground">Created {fmtTime(group.keep.created_at)}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${group.keep.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {group.keep.status}
                </span>
              </div>

              {group.duplicates.map(dup => (
                <div key={dup.id} className="px-5 py-3 flex items-center gap-4 bg-red-50/20">
                  <span className="text-xs font-semibold text-red-600 w-14 flex-shrink-0">DELETE</span>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium text-gray-700">{dup.name}</span>
                    <span className="ml-2 text-xs text-muted-foreground font-mono">{dup.roll_number}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">Created {fmtTime(dup.created_at)}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${dup.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {dup.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {dupConfirm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-bold text-gray-900 mb-3">
              Delete {dupConfirm === 'all' ? dupTotalCount : selectedDupCount} duplicate record{(dupConfirm === 'all' ? dupTotalCount : selectedDupCount) !== 1 ? 's' : ''}?
            </h3>
            <div className="space-y-2 mb-5 text-sm">
              <p className="flex items-center gap-2 text-green-700">
                <span>✓</span> Keeping oldest record for each student
              </p>
              <p className="flex items-center gap-2 text-red-700">
                <span>✗</span> Deleting {dupConfirm === 'all' ? dupTotalCount : selectedDupCount} newer duplicate{(dupConfirm === 'all' ? dupTotalCount : selectedDupCount) !== 1 ? 's' : ''}
              </p>
              <p className="flex items-center gap-2 text-amber-700">
                <span>⚠</span> Fee records will be reassigned to the kept record
              </p>
            </div>
            <div className="flex gap-3 justify-end">
              <button onClick={onCancelConfirm}
                className="px-4 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button
                data-testid="confirm-delete-duplicates-btn"
                onClick={() => onConfirmDelete(dupConfirm)}
                disabled={dupDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium disabled:opacity-40">
                {dupDeleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const StudentProfile = dynamic(() => import('./StudentProfile'), { ssr: false })

export default function StudentsManagement({ schoolId, refreshKey }: Props) {
  const { confirm, ConfirmDialog } = useConfirm()
  const [students, setStudents] = useState<Student[]>([])   // the current page only
  const [total, setTotal] = useState(0)                      // rows matching the filters, across all pages
  const [summary, setSummary] = useState<Summary | null>(null)
  const [page, setPage] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [initialLoading, setInitialLoading] = useState(true)
  const requestId = useRef(0)
  const [error, setError] = useState('')
  const [gradeFilter, setGradeFilter] = useState('all')
  const [sectionFilter, setSectionFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all' | 'duplicates'>('active')
  const [dupGroups, setDupGroups] = useState<DupGroup[]>([])
  const [dupLoading, setDupLoading] = useState(false)
  const [dupTotalCount, setDupTotalCount] = useState(0)
  const [selectedDupGroups, setSelectedDupGroups] = useState<Set<number>>(new Set())
  const [dupError, setDupError] = useState('')
  // Cleanup can now finish "successfully" (200 OK) while still SKIPPING some
  // duplicates that have real financial history attached — dupError alone
  // (a full-request failure banner) never covered that partial-success case,
  // so an admin had no way to see which duplicates were left alone or why.
  const [dupResult, setDupResult] = useState<{ deleted: number; skipped: number; errors: Array<{ dup_id: number; reason: string }> } | null>(null)
  const [dupConfirm, setDupConfirm] = useState<'selected' | 'all' | null>(null)
  const [dupDeleting, setDupDeleting] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [selected, setSelected] = useState<Student | null>(null)
  const [profileId, setProfileId] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState<EditForm>({})
  const [saving, setSaving] = useState(false)

  // Auto-scroll to top when this module opens
  useEffect(() => {
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search.trim()); setPage(0) }, 300)
    return () => clearTimeout(t)
  }, [search])

  // Counts and grade/section options come from a small summary, not the roster.
  useEffect(() => {
    fetch(`/api/students?school_id=${schoolId}&summary=1`).then(r => r.json())
      .then((d: Summary) => { if (d?.counts) setSummary(d) })
      .catch(() => { /* non-critical: counts and filter options stay as they were */ })
  }, [schoolId, refreshKey, reloadTick])

  useEffect(() => {
    if (statusFilter === 'duplicates') return
    const params = new URLSearchParams({
      school_id: String(schoolId), limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE), status: statusFilter,
    })
    if (gradeFilter !== 'all') params.set('grade', gradeFilter)
    if (sectionFilter !== 'all') params.set('section', sectionFilter)
    if (debouncedSearch) params.set('q', debouncedSearch)
    const timer = setTimeout(() => {
      const id = ++requestId.current
      setLoading(true)
      fetch(`/api/students?${params}`).then(r => r.json()).then(res => {
        if (id !== requestId.current) return   // a newer request superseded this one
        if (!Array.isArray(res?.data)) throw new Error('bad response')
        // Normalise section to uppercase so "a" and "A" are the same class
        setStudents(res.data.map((s: Student) => ({ ...s, section: s.section?.toUpperCase() ?? s.section })))
        setTotal(res.total ?? res.data.length)
        setError('')
      }).catch(() => { if (id === requestId.current) setError('Failed to load students') })
        .finally(() => { if (id === requestId.current) { setLoading(false); setInitialLoading(false) } })
    }, 0)
    return () => clearTimeout(timer)
  }, [schoolId, refreshKey, reloadTick, statusFilter, gradeFilter, sectionFilter, debouncedSearch, page])

  function reloadStudents() { setReloadTick(t => t + 1) }

  const loadDuplicates = useCallback(async () => {
    setDupLoading(true); setDupError(''); setDupResult(null)
    try {
      const res = await fetch(`/api/students/duplicates?school_id=${schoolId}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setDupGroups(data.groups ?? [])
      setDupTotalCount(data.total_duplicates ?? 0)
      setSelectedDupGroups(new Set())
    } catch (err: unknown) {
      setDupError(err instanceof Error ? err.message : 'Failed to scan duplicates')
    } finally { setDupLoading(false) }
  }, [schoolId])

  async function handleDeleteDuplicates(mode: 'selected' | 'all') {
    setDupDeleting(true); setDupConfirm(null); setDupError(''); setDupResult(null)
    try {
      const body = mode === 'all'
        ? { school_id: schoolId, cleanup_all: true }
        : {
            school_id: schoolId,
            duplicate_ids: Array.from(selectedDupGroups).flatMap(keepId => {
              const g = dupGroups.find(grp => grp.keep.id === keepId)
              return g ? g.duplicates.map(d => d.id) : []
            }),
          }
      const res = await fetch('/api/students/duplicates/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      // loadDuplicates() below resets dupResult (a fresh scan shouldn't carry
      // a stale result banner) — set this AFTER it, or it would be wiped out
      // immediately. A 200 response can still include per-duplicate skips
      // (real financial history found); surface those explicitly rather than
      // treating this as a silent, fully-successful cleanup.
      await loadDuplicates()
      setDupResult({ deleted: data.deleted ?? 0, skipped: data.skipped ?? 0, errors: data.errors ?? [] })
      reloadStudents()
    } catch (err: unknown) {
      setDupError(err instanceof Error ? err.message : 'Cleanup failed')
    } finally { setDupDeleting(false) }
  }

  function validateSave(): string | null {
    const name = (editForm.name ?? selected?.name ?? '').trim()
    const parentName = (editForm.parent_name ?? selected?.parent_name ?? '').trim()
    const phone = (editForm.phone ?? selected?.phone ?? '').trim()
    const parentPhone = (editForm.parent_phone ?? selected?.parent_phone ?? '').trim()
    const email = (editForm.email ?? selected?.email ?? '').trim()
    const parentEmail = (editForm.parent_email ?? selected?.parent_email ?? '').trim()
    const grade = (editForm.grade ?? selected?.grade ?? '').trim()
    const section = (editForm.section ?? selected?.section ?? '').trim()
    const roll = editForm.school_roll_number ?? selected?.school_roll_number
    if (!name) return 'Student name is required'
    if (!isValidName(name)) return `Student Name: ${NAME_INVALID_MESSAGE}`
    if (!grade) return 'Grade is required'
    if (!section) return 'Section is required'
    if (!parentName) return 'Parent name is required'
    if (!isValidName(parentName)) return `Parent Name: ${NAME_INVALID_MESSAGE}`
    if (phone && !INDIAN_MOBILE_RE.test(phone)) return 'Student phone must be a valid 10-digit Indian mobile number'
    if (!INDIAN_MOBILE_RE.test(parentPhone)) return "Parent's phone must be a valid 10-digit Indian mobile number"
    if (email && !EMAIL_RE.test(email)) return 'Enter a valid student email address'
    if (parentEmail && !EMAIL_RE.test(parentEmail)) return 'Enter a valid parent email address'
    if (parsePositiveInteger(roll) === null) return 'Roll No must be a positive integer'
    return null
  }

  async function handleSave() {
    if (!selected) return
    const validErr = validateSave()
    if (validErr) { setError(validErr); return }
    setSaving(true)
    try {
      const res = await fetch(`/api/students/${selected.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setStudents(prev => prev.map(s => s.id === selected.id ? { ...s, ...data } : s))
      setSelected({ ...selected, ...data })
      setSearch('')
      reloadStudents()   // grade/section edits change the counts and filter options
      setEditing(false)
      setEditForm({})
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save student')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(student: Student) {
    const ok = await confirm(`Remove ${student.name}? They will be marked inactive and can be restored later.`, { title: 'Remove student?', confirmText: 'Remove', destructive: true })
    if (!ok) return
    try {
      const res = await fetch(`/api/students/${student.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setStudents(prev => prev.map(s => s.id === student.id ? { ...s, status: 'inactive' } : s))
      if (selected?.id === student.id) setSelected({ ...student, status: 'inactive' })
      reloadStudents()
    } catch {
      setError('Failed to remove student')
    }
  }

  async function handleRestore(student: Student) {
    try {
      const res = await fetch(`/api/students/${student.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'active' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setStudents(prev => prev.map(s => s.id === student.id ? { ...s, status: 'active' } : s))
      if (selected?.id === student.id) setSelected({ ...student, status: 'active' })
      reloadStudents()
    } catch {
      setError('Failed to restore student')
    }
  }

  const counts = summary?.counts ?? { total: 0, active: 0, inactive: 0 }
  const classRows = useMemo(() => (summary?.classes ?? []).filter(c =>
    statusFilter === 'inactive' ? c.status === 'inactive' : statusFilter === 'all' ? true : c.status !== 'inactive'
  ), [summary, statusFilter])

  const grades = useMemo(() => ['all', ...Array.from(new Set(classRows.map(c => c.grade).filter((g): g is string => !!g)))
    .sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0))], [classRows])
  const sections = useMemo(() => ['all', ...Array.from(new Set(
    classRows.filter(c => gradeFilter === 'all' || c.grade === gradeFilter).map(c => c.section ?? '').filter(Boolean)
  )).sort()], [classRows, gradeFilter])

  // Students in a class across all pages, for the group header (a class can span pages).
  const classTotal = (grade: string, section: string) =>
    classRows.filter(c => c.grade === grade && (c.section ?? '') === section).reduce((n, c) => n + c.count, 0)

  const filtered = students
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // Group the current page by grade-section; sorted numerically by grade then section
  const grouped: Record<string, Student[]> = useMemo(() => {
    const g: Record<string, Student[]> = {}
    filtered.forEach(s => {
      const sec = (s.section ?? '').toUpperCase()
      const key = s.grade && sec ? `Grade ${s.grade} – Section ${sec}` : s.grade ? `Grade ${s.grade}` : 'Unassigned'
      if (!g[key]) g[key] = []
      g[key].push(s)
    })
    return g
  }, [filtered])

  function sortGroupKey(a: string, b: string) {
    const ga = parseInt(a.match(/Grade (\d+)/)?.[1] ?? '0')
    const gb = parseInt(b.match(/Grade (\d+)/)?.[1] ?? '0')
    if (ga !== gb) return ga - gb
    return a.localeCompare(b)
  }

  const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-green-300'

  if (initialLoading) return <div className="py-12 text-center text-muted-foreground">Loading students...</div>

  return (
    <div className="flex flex-col xl:flex-row gap-6">
      {ConfirmDialog}
      {profileId !== null && <StudentProfile studentId={profileId} onClose={() => setProfileId(null)} />}
      {/* Left: List */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-gray-900">Students</h2>
          <div className="flex items-center gap-3 flex-wrap justify-end">
            <span className="text-sm text-muted-foreground">{counts.total} total · {counts.active} active · {counts.inactive} removed</span>
            <button onClick={reloadStudents} disabled={loading}
              title="Refresh student list"
              className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 text-gray-500 rounded-lg text-xs hover:bg-gray-50 transition-colors disabled:opacity-40">
              <svg className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              Refresh
            </button>
          </div>
        </div>

        {/* Status tabs */}
        <div className="flex gap-1 mb-4 bg-gray-100 rounded-lg p-1 w-fit">
          {(['active', 'inactive', 'all'] as const).map(key => {
            const labels: Record<string, string> = { active: 'Active', inactive: 'Removed', all: 'All' }
            return (
              <button key={key} onClick={() => { setStatusFilter(key); setGradeFilter('all'); setSectionFilter('all'); setPage(0) }}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${statusFilter === key ? 'bg-white text-gray-900 ' : 'text-gray-500 hover:text-gray-700'}`}>
                {labels[key]}
                {key === 'inactive' && counts.inactive > 0 && (
                  <span className="ml-1.5 bg-red-100 text-red-600 text-xs px-1.5 py-0.5 rounded-full">{counts.inactive}</span>
                )}
              </button>
            )
          })}
          <button
            data-testid="duplicates-tab-btn"
            onClick={() => { setStatusFilter('duplicates'); if (dupGroups.length === 0 && !dupLoading) loadDuplicates() }}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${statusFilter === 'duplicates' ? 'bg-white text-gray-900 ' : 'text-gray-500 hover:text-gray-700'}`}>
            Duplicates
            {dupTotalCount > 0 && (
              <span className="ml-1.5 bg-orange-100 text-orange-600 text-xs px-1.5 py-0.5 rounded-full">{dupTotalCount}</span>
            )}
          </button>
        </div>

        {error && (
          <div role="alert" aria-live="assertive" className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex justify-between text-sm">
            <span>{error}</span>
            <button onClick={() => setError('')} className="text-red-400 hover:text-red-600 ml-4">✕</button>
          </div>
        )}

        {statusFilter === 'duplicates' ? (
          <DuplicatesPanel
            dupGroups={dupGroups}
            dupLoading={dupLoading}
            dupError={dupError}
            dupResult={dupResult}
            dupTotalCount={dupTotalCount}
            selectedDupGroups={selectedDupGroups}
            dupDeleting={dupDeleting}
            dupConfirm={dupConfirm}
            onScan={loadDuplicates}
            onSelectGroup={(keepId, checked) => {
              setSelectedDupGroups(prev => {
                const next = new Set(prev)
                if (checked) next.add(keepId); else next.delete(keepId)
                return next
              })
            }}
            onSelectAll={checked => {
              if (checked) setSelectedDupGroups(new Set(dupGroups.map(g => g.keep.id)))
              else setSelectedDupGroups(new Set())
            }}
            onDeleteSelected={() => setDupConfirm('selected')}
            onDeleteAll={() => setDupConfirm('all')}
            onConfirmDelete={handleDeleteDuplicates}
            onCancelConfirm={() => setDupConfirm(null)}
          />
        ) : (
        <>
        {/* Filters */}
        <div className="flex gap-3 mb-4 flex-wrap">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or ID..."
            className="flex-1 min-w-[160px] border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-green-300" />
          <select value={gradeFilter} onChange={e => { setGradeFilter(e.target.value); setSectionFilter('all'); setPage(0) }}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-green-300">
            {grades.map(g => <option key={g} value={g}>{g === 'all' ? 'All Grades' : `Grade ${g}`}</option>)}
          </select>
          <select value={sectionFilter} onChange={e => { setSectionFilter(e.target.value); setPage(0) }}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-green-300">
            {sections.map(s => <option key={s} value={s}>{s === 'all' ? 'All Sections' : `Section ${s}`}</option>)}
          </select>
        </div>

        {filtered.length > 0 && (
          <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500" data-testid="students-row-hint">
            <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" /><b className="font-semibold text-violet-700">Profile</b> opens the full student profile</span>
            <span className="inline-flex items-center gap-1"><Pencil className="h-3.5 w-3.5 text-green-700" aria-hidden="true" /><b className="font-semibold text-green-700">Edit</b> changes this student&apos;s details</span>
            <span className="inline-flex items-center gap-1"><ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />Click anywhere on a row for a quick view</span>
          </p>
        )}

        {filtered.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No students found"
            description="Try adjusting your search or filters."
            className="bg-white"
          />
        ) : (
          <div className="space-y-4">
            {Object.entries(grouped).sort(([a], [b]) => sortGroupKey(a, b)).map(([group, members]) => (
              <div key={group} className="bg-white rounded-md border border-gray-200 overflow-hidden">
                <div className="px-5 py-3 bg-green-50 border-b border-green-100 flex items-center justify-between">
                  <span className="font-semibold text-green-800 text-sm">{group}</span>
                  <span className="text-xs text-green-600 font-medium">{(() => { const n = Math.max(members.length, classTotal(members[0].grade, (members[0].section ?? '').toUpperCase())); return `${n} student${n !== 1 ? 's' : ''}` })()}</span>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b border-gray-100">
                    <tr>
                      <th className="text-left px-3 py-2.5 font-medium text-amber-700 text-xs bg-amber-50 w-14">Roll</th>
                      <th className="text-left px-5 py-2.5 font-medium text-gray-500 text-xs">Name</th>
                      <th className="text-left px-5 py-2.5 font-medium text-gray-500 text-xs">Parent</th>
                      <th className="text-left px-5 py-2.5 font-medium text-gray-500 text-xs">Contact</th>
                      <th className="text-left px-5 py-2.5 font-medium text-gray-500 text-xs">Status</th>
                      <th className="text-right px-5 py-2.5 font-medium text-gray-500 text-xs">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {[...members].sort((a, b) => {
                      if (a.school_roll_number != null && b.school_roll_number != null) return a.school_roll_number - b.school_roll_number
                      if (a.school_roll_number != null) return -1
                      if (b.school_roll_number != null) return 1
                      return a.name.localeCompare(b.name)
                    }).map(s => (
                      <tr key={s.id} onClick={() => { setSelected(s); setEditing(false); setEditForm({}); }}
                        data-testid={`student-row-${s.id}`}
                        title="Click for quick view"
                        className={`group cursor-pointer transition-colors ${selected?.id === s.id ? 'bg-green-50 shadow-[inset_3px_0_0_#16a34a]' : 'hover:bg-gray-50'}`}>
                        <td className="px-3 py-3 text-center font-semibold text-sm text-amber-700 bg-amber-50/40">
                          {s.school_roll_number ?? <span className="text-gray-300 font-normal text-xs">—</span>}
                        </td>
                        <td className="px-5 py-3 font-medium text-gray-900">
                          <button type="button" data-testid={`student-name-${s.id}`} aria-label={`Open full profile of ${s.name}`}
                            title="Open full profile" onClick={e => { e.stopPropagation(); setProfileId(s.id) }} className="text-left text-violet-700 hover:underline">{s.name}</button>
                        </td>
                        <td className="px-5 py-3 text-gray-600 text-xs">{s.parent_name || '—'}</td>
                        <td className="px-5 py-3 text-gray-500 text-xs">{s.parent_phone || s.phone || '—'}</td>
                        <td className="px-5 py-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${s.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                            {s.status}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                            <button type="button" data-testid={`student-profile-btn-${s.id}`} aria-label={`Open full profile of ${s.name}`}
                              onClick={e => { e.stopPropagation(); setProfileId(s.id) }}
                              className="inline-flex items-center gap-1 rounded-lg border border-violet-200 px-2.5 py-1 text-xs font-medium text-violet-700 hover:bg-violet-50">
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />Profile
                            </button>
                            <button type="button" data-testid={`student-edit-btn-${s.id}`} aria-label={`Edit ${s.name}`}
                              onClick={e => { e.stopPropagation(); setSelected(s); setEditForm({}); setEditing(true) }}
                              className="inline-flex items-center gap-1 rounded-lg border border-green-200 px-2.5 py-1 text-xs font-medium text-green-700 hover:bg-green-50">
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {total > PAGE_SIZE && (
          <div className="mt-4 flex items-center justify-between text-sm text-gray-600" data-testid="students-pagination">
            <span data-testid="students-page-range">Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}</span>
            <div className="flex items-center gap-2">
              <button type="button" data-testid="students-prev-page" disabled={page === 0 || loading} onClick={() => setPage(p => Math.max(0, p - 1))}
                className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs hover:bg-gray-50 disabled:opacity-40">Previous</button>
              <span>Page {page + 1} of {pageCount}</span>
              <button type="button" data-testid="students-next-page" disabled={page + 1 >= pageCount || loading} onClick={() => setPage(p => p + 1)}
                className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs hover:bg-gray-50 disabled:opacity-40">Next</button>
            </div>
          </div>
        )}

        {/* Removed Classes section — shows class-groups from inactive students */}
        {statusFilter === 'active' && counts.inactive > 0 && (() => {
          const removedGroups: Record<string, number> = {}
          ;(summary?.classes ?? []).filter(c => c.status === 'inactive').forEach(c => {
            if (c.grade && c.section) {
              const key = `${c.grade}-${c.section}`
              removedGroups[key] = (removedGroups[key] || 0) + c.count
            }
          })
          const keys = Object.keys(removedGroups).sort((a, b) => {
            const [ag] = a.split('-'); const [bg] = b.split('-')
            return (parseInt(ag) || 0) - (parseInt(bg) || 0)
          })
          if (keys.length === 0) return null
          return (
            <div className="mt-4 bg-white rounded-md border border-red-100 overflow-hidden">
              <div className="px-5 py-3 bg-red-50 border-b border-red-100 flex items-center justify-between">
                <span className="font-semibold text-red-700 text-sm">Removed Classes</span>
                <span className="text-xs text-red-500">{keys.length} class{keys.length !== 1 ? 'es' : ''} · {counts.inactive} students deactivated</span>
              </div>
              <div className="divide-y divide-gray-100">
                {keys.map(k => (
                  <div key={k} className="flex items-center justify-between px-5 py-2.5">
                    <span className="text-sm font-medium text-gray-500 line-through">Grade {k.split('-')[0]} – Section {k.split('-')[1]}</span>
                    <span className="text-xs text-muted-foreground">{removedGroups[k]} student{removedGroups[k] !== 1 ? 's' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}
        </>
        )}
      </div>

      {/* Right: Detail panel */}
      {selected && (
        <div className="w-full xl:w-72 flex-shrink-0">
          <div className="bg-white rounded-md border border-gray-200 xl:sticky xl:top-6 flex flex-col max-h-[calc(100vh-6rem)] overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{editing ? 'Editing student' : 'Quick view'}</span>
              <button onClick={() => setSelected(null)} className="text-muted-foreground hover:text-gray-600 text-lg leading-none">×</button>
            </div>

            <div className="overflow-y-auto flex-1">
            <><div className="px-5 py-5 border-b border-gray-100">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-full bg-green-600 flex items-center justify-center text-white font-bold text-lg flex-shrink-0">
                  {selected.name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <p className="font-bold text-gray-900">{selected.name}</p>
                  <p className="text-xs text-muted-foreground font-mono mt-0.5">{selected.roll_number}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {selected.grade && selected.section ? `Grade ${selected.grade} – Section ${selected.section}` : ''}
                  </p>
                  <button type="button" onClick={() => setProfileId(selected.id)} data-testid="student-open-profile"
                    className="mt-1.5 text-xs font-semibold text-violet-600 border border-violet-200 rounded-lg px-2.5 py-1 hover:bg-violet-50">Open full profile →</button>
                </div>
              </div>

              {!editing ? (
                <div className="space-y-2 text-sm">
                  {[
                    { label: 'Email', value: selected.email },
                    { label: 'Phone', value: selected.phone },
                    { label: 'Parent', value: selected.parent_name },
                    { label: 'Parent Ph.', value: selected.parent_phone },
                  ].map(({ label, value }) => value ? (
                    <div key={label} className="flex gap-2">
                      <span className="text-muted-foreground w-20 flex-shrink-0 text-xs">{label}</span>
                      <span className="text-gray-700 text-xs break-all">{value}</span>
                    </div>
                  ) : null)}
                </div>
              ) : (
                <div className="space-y-3">
                  {[
                    { field: 'name', label: 'Name *', type: 'text', placeholder: 'Full name' },
                    { field: 'school_roll_number', label: 'Roll No *', type: 'number', placeholder: 'e.g. 12' },
                    { field: 'email', label: 'Email', type: 'email', placeholder: 'student@email.com' },
                    { field: 'grade', label: 'Grade *', type: 'text', placeholder: 'e.g. 8' },
                    { field: 'section', label: 'Section *', type: 'text', placeholder: 'e.g. A' },
                    { field: 'phone', label: 'Phone', type: 'tel', placeholder: '10-digit number' },
                    { field: 'parent_name', label: 'Parent Name *', type: 'text', placeholder: 'Parent full name' },
                    { field: 'parent_phone', label: 'Parent Phone *', type: 'tel', placeholder: '10-digit number' },
                    { field: 'parent_email', label: 'Parent Email', type: 'email', placeholder: 'parent@email.com' },
                  ].map(({ field, label, type, placeholder }) => (
                    <div key={field}>
                      <label className="block text-xs text-gray-500 mb-1">{label}</label>
                      <input type={type} placeholder={placeholder}
                        data-testid={`student-edit-${field}-input`}
                        inputMode={field === 'parent_phone' ? 'numeric' : undefined}
                        value={(editForm as Record<string, unknown>)[field] as string ?? (selected as Record<string, unknown>)[field] as string ?? ''}
                        onChange={e => setEditForm(f => ({ ...f, [field]: field === 'parent_phone' ? sanitizeMobileTyping(e.target.value) : e.target.value }))}
                        className={inputCls + ' !text-xs !py-1.5'} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-4 space-y-2">
              {editing ? (
                <div className="flex gap-2">
                  <button onClick={handleSave} disabled={saving}
                    className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
                    {saving ? 'Saving...' : 'Save'}
                  </button>
                  <button onClick={() => { setEditing(false); setEditForm({}) }}
                    className="flex-1 border border-gray-200 text-gray-600 py-2 rounded-lg text-sm hover:bg-gray-50">
                    Cancel
                  </button>
                </div>
              ) : (
                <button onClick={() => setEditing(true)}
                  className="w-full border border-green-200 text-green-600 py-2 rounded-lg text-sm font-medium hover:bg-green-50 transition-colors">
                  Edit Details
                </button>
              )}
              {selected.status === 'inactive' ? (
                <button onClick={() => handleRestore(selected)}
                  className="w-full border border-green-300 text-green-700 py-2 rounded-lg text-sm font-medium hover:bg-green-50 transition-colors">
                  ↩ Restore Student
                </button>
              ) : (
                <button onClick={() => handleDelete(selected)}
                  className="w-full border border-red-200 text-red-600 py-2 rounded-lg text-sm font-medium hover:bg-red-50 transition-colors">
                  Remove Student
                </button>
              )}
            </div>
            </>
            </div> {/* end scroll wrapper */}

          </div>
        </div>
      )}
    </div>
  )
}







