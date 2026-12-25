'use client'

import { useEffect, useState } from 'react'
import { GRADE_SEQUENCE, FINAL_GRADE } from '@/lib/grades'
import { Glyph } from '@/components/ui/glyph'
import { Loading } from '@/components/ui/loading'
import { readJson } from '@/lib/network/readJson'

// ── Types ──────────────────────────────────────────────────────────────────

type AcademicYear = {
  id: number
  label: string
  start_date: string
  end_date: string
  is_current: boolean
  student_snapshot_count: number
}

type Readiness = {
  current_year: { id: number; label: string } | null
  next_year: { id: number; label: string } | null
  fee_gate_required: boolean
  fee_closed: boolean
  fee_open_count: number
  fee_open_total: number
  rolled_over: boolean
  can_run: boolean
}

type RosterStudent = { id: number; name: string; grade: string | null; section: string | null; school_roll_number: number | null }
type ClassRow = { grade: string; section: string }
type Exception = { action: 'repeat' } | { action: 'move'; to_section: string }

type GradeGroup = { grade: string; section: string; student_count: number }

type RolloverResult = {
  snapshotted: number
  promoted: number
  graduated: number
  repeated?: number
  moved?: number
  roll_numbers_cleared?: number
  classes_created?: string[]
  errors: string[]
  message: string
}

// Default grade sequence — admin can edit in UI
const DEFAULT_SEQUENCE = GRADE_SEQUENCE

// ── Helper ─────────────────────────────────────────────────────────────────

function nextGrade(grade: string, sequence: string[]): string | null {
  const idx = sequence.indexOf(grade)
  if (idx === -1 || idx === sequence.length - 1) return null
  return sequence[idx + 1]
}

function genLabel(startYear: number) {
  return `${startYear}-${String(startYear + 1).slice(-2)}`
}

// ── Component ──────────────────────────────────────────────────────────────

export default function YearRollover({ schoolId, onGoToFeeYearEnd }: { schoolId: number; onGoToFeeYearEnd?: () => void }) {
  const [years, setYears]             = useState<AcademicYear[]>([])
  const [groups, setGroups]           = useState<GradeGroup[]>([])
  const [loading, setLoading]         = useState(true)
  const [step, setStep]               = useState<'setup' | 'configure' | 'confirm' | 'done'>('setup')
  const [result, setResult]           = useState<RolloverResult | null>(null)
  const [rolling, setRolling]         = useState(false)
  const [error, setError]             = useState('')
  const [readiness, setReadiness]     = useState<Readiness | null>(null)
  const [showFeeGate, setShowFeeGate]  = useState(false)
  // Per-student exceptions to "everyone moves up one grade, same section"
  const [roster, setRoster]            = useState<RosterStudent[]>([])
  const [classes, setClasses]          = useState<ClassRow[]>([])
  const [exceptions, setExceptions]    = useState<Record<number, Exception>>({})
  const [studentSearch, setStudentSearch] = useState('')
  const [changesOnly, setChangesOnly]  = useState(false)

  // Year setup form
  const currentYear = new Date().getFullYear()
  const [newLabel, setNewLabel]       = useState(genLabel(currentYear))
  const [newStart, setNewStart]       = useState(`${currentYear + 1}-04-01`)
  const [newEnd, setNewEnd]           = useState(`${currentYear + 2}-03-31`)
  const [creatingYear, setCreatingYear]     = useState(false)
  const [selectedToYear, setSelectedToYear] = useState<number | null>(null)
  const [settingCurrent, setSettingCurrent] = useState<number | null>(null)

  // Grade config
  const [sequenceStr, setSequenceStr] = useState(DEFAULT_SEQUENCE.join(', '))
  const [finalGrade, setFinalGrade]   = useState(FINAL_GRADE)

  useEffect(() => { init() }, [schoolId])

  async function init() {
    setLoading(true)
    try {
      const [yr, gr, rd, st, cl] = await Promise.all([
        fetch(`/api/academic-years?school_id=${schoolId}`).then(readJson),
        fetch(`/api/students/promote?school_id=${schoolId}`).then(readJson),
        fetch(`/api/academic-years/rollover?school_id=${schoolId}&readiness=1`).then(r => r.ok ? r.json() : null),
        fetch(`/api/students?school_id=${schoolId}`).then(readJson),
        fetch(`/api/classes?school_id=${schoolId}`).then(readJson),
      ])
      setRoster(Array.isArray(st) ? st : [])
      setClasses(Array.isArray(cl) ? cl : [])
      setYears(Array.isArray(yr) ? yr : [])
      setGroups(gr.groups ?? [])
      setReadiness(rd)
      // The year to roll into is always the one after the current year — no manual picking
      if (rd?.next_year) setSelectedToYear(rd.next_year.id)
      if (rd?.current_year) {
        const startNum = parseInt(rd.current_year.label.split('-')[0])
        if (!isNaN(startNum)) {
          setNewLabel(genLabel(startNum + 1)); setNewStart(`${startNum + 1}-04-01`); setNewEnd(`${startNum + 2}-03-31`)
        }
      }
    } finally {
      setLoading(false)
    }
  }

  const currentYearObj = years.find(y => y.is_current)
  const sequence = sequenceStr.split(',').map(s => s.trim()).filter(Boolean)

  // Preview: what happens to each grade group
  const preview = groups.map(g => {
    const isGrad = g.grade === finalGrade
    const to = isGrad ? null : nextGrade(g.grade, sequence)
    return { ...g, to, isGrad }
  })

  const activeExceptions = Object.entries(exceptions)
  const repeatCount = activeExceptions.filter(([, e]) => e.action === 'repeat').length
  const moveCount   = activeExceptions.filter(([, e]) => e.action === 'move').length
  // A repeating student is not promoted (or graduated); a moved one is promoted into another section
  const isFinal = (grade: string | null) => !!grade && grade === finalGrade
  const finalRepeaters = activeExceptions.filter(([id, e]) => e.action === 'repeat' && isFinal(roster.find(r => r.id === Number(id))?.grade ?? null)).length

  function setException(studentId: number, value: string) {
    setExceptions(prev => {
      const next = { ...prev }
      if (value === 'default') delete next[studentId]
      else if (value === 'repeat') next[studentId] = { action: 'repeat' }
      else if (value.startsWith('move:')) next[studentId] = { action: 'move', to_section: value.slice(5) }
      return next
    })
  }

  const visibleStudents = roster
    .filter(st => st.grade)
    .filter(st => !changesOnly || exceptions[st.id])
    .filter(st => !studentSearch.trim() || `${st.name} ${st.grade}-${st.section ?? ''}`.toLowerCase().includes(studentSearch.trim().toLowerCase()))
    .slice(0, 200)

  const totalStudents  = groups.reduce((s, g) => s + g.student_count, 0)
  const gradStudents   = groups.filter(g => g.grade === finalGrade).reduce((s, g) => s + g.student_count, 0) - finalRepeaters
  const promoteStudents = totalStudents - gradStudents - repeatCount

  // ── Set a year as current ────────────────────────────────────────────────

  async function setAsCurrent(yearId: number) {
    setSettingCurrent(yearId); setError('')
    try {
      const r = await fetch(`/api/academic-years?id=${yearId}&school_id=${schoolId}`, {
        method: 'PATCH',
      })
      if (!r.ok) throw new Error((await r.json()).error)
      await init()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to set current year')
    } finally {
      setSettingCurrent(null)
    }
  }

  // ── Create new academic year ─────────────────────────────────────────────

  async function createYear() {
    setCreatingYear(true); setError('')
    try {
      const r = await fetch('/api/academic-years', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: schoolId,
          label: newLabel,
          start_date: newStart,
          end_date: newEnd,
          set_current: false,
        }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error)
      await init()
      setSelectedToYear(d.id)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to create year')
    } finally {
      setCreatingYear(false)
    }
  }

  // ── Execute rollover ─────────────────────────────────────────────────────

  async function doRollover() {
    if (!currentYearObj || !selectedToYear) return
    setRolling(true); setError('')
    try {
      const r = await fetch('/api/academic-years/rollover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: schoolId,
          from_year_id: currentYearObj.id,
          to_year_id: selectedToYear,
          final_grade: finalGrade || null,
          grade_sequence: sequence,
          exceptions: activeExceptions.map(([id, e]) => ({ student_id: Number(id), ...e })),
        }),
      })
      const d = await r.json()
      if (!r.ok) {
        if (d.code === 'FEES_NOT_CLOSED') { setShowFeeGate(true); setStep('configure'); await init(); return }
        throw new Error(d.error)
      }
      setResult(d)
      setStep('done')
      await init()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Rollover failed')
      setStep('configure')
    } finally {
      setRolling(false)
    }
  }

  if (loading) return <Loading />

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-gray-900">Academic Year Rollover</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Close the year for the whole school: students move up, and the new academic year becomes active everywhere. Fee year-end must be completed first.
        </p>
      </div>

      {/* How it works */}
      <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-5">
        <p className="text-xs font-bold text-indigo-700 uppercase tracking-widest mb-3">How this works (after Fee Year-End is closed)</p>
        <div className="grid grid-cols-2 gap-3 text-center lg:grid-cols-4">
          {[
            { step: '1', label: 'Snapshot', desc: 'Every student\'s current grade is archived permanently under the current year' },
            { step: '2', label: 'Promote', desc: 'Each student\'s grade is incremented (6→7, 7→8, etc.) automatically' },
            { step: '3', label: 'Graduate', desc: 'Final grade students are marked Graduated — not just updated' },
            { step: '4', label: 'Switch Year', desc: 'New academic year becomes active — full history preserved' },
          ].map(s => (
            <div key={s.step} className="bg-white rounded-xl p-3 shadow-sm">
              <div className="w-7 h-7 bg-primary text-white rounded-full flex items-center justify-center text-sm font-bold mx-auto mb-2">{s.step}</div>
              <p className="text-xs font-semibold text-gray-700 mb-1">{s.label}</p>
              <p className="text-xs text-muted-foreground leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-100 text-red-600 text-sm px-4 py-3 rounded-xl">{error}</div>
      )}

      {/* ── Fee year-end not completed: block ─────────────────────── */}
      {showFeeGate && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setShowFeeGate(false)}>
          <div data-testid="fee-gate-modal" role="alertdialog" className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <span className="text-3xl"><Glyph name="warning" /></span>
              <div>
                <h3 className="text-base font-bold text-gray-900">Complete the fee year-end first</h3>
                <p className="text-sm text-gray-600 mt-1">
                  The year cannot be rolled over until Fee Management → Year-End for <strong>{currentYearObj?.label}</strong> is completed:
                  decide each student’s pending dues (carry forward, write off, passout or leave open) and close the year.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button data-testid="btn-fee-gate-close" onClick={() => setShowFeeGate(false)}
                className="flex-1 border border-gray-200 text-gray-600 py-2 rounded-lg text-sm hover:bg-gray-50">Not now</button>
              <button data-testid="btn-fee-gate-go" onClick={() => { setShowFeeGate(false); onGoToFeeYearEnd?.() }}
                className="flex-1 bg-primary text-white py-2 rounded-lg text-sm font-semibold hover:bg-primary-strong">Go to Fee Year-End →</button>
            </div>
          </div>
        </div>
      )}

      {/* ── DONE STATE ────────────────────────────────────────────── */}
      {step === 'done' && result && (
        <div className="bg-white border-2 border-green-200 rounded-2xl p-8 text-center space-y-5">
          <div className="text-5xl"><Glyph name="graduate" /></div>
          <h3 className="text-xl font-bold text-gray-800">Rollover Complete!</h3>
          <p className="text-sm text-gray-500">{result.message}</p>
          {((result.repeated ?? 0) > 0 || (result.moved ?? 0) > 0) && (
            <p data-testid="rollover-exceptions-result" className="text-xs text-gray-500">{result.repeated ?? 0} repeating the year · {result.moved ?? 0} moved to a different section</p>
          )}
          <div className="grid grid-cols-3 gap-4 max-w-md mx-auto">
            <div className="bg-blue-50 rounded-xl p-4">
              <p className="text-3xl font-black text-blue-600">{result.snapshotted}</p>
              <p className="text-xs text-gray-500 mt-1">History Records Created</p>
            </div>
            <div className="bg-green-50 rounded-xl p-4">
              <p className="text-3xl font-black text-green-600">{result.promoted}</p>
              <p className="text-xs text-gray-500 mt-1">Students Promoted</p>
            </div>
            <div className="bg-purple-50 rounded-xl p-4">
              <p className="text-3xl font-black text-purple-600">{result.graduated}</p>
              <p className="text-xs text-gray-500 mt-1">Students Graduated</p>
            </div>
          </div>
          {(result.roll_numbers_cleared ?? 0) > 0 && (
            <div data-testid="rollover-rolls-cleared" className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-left max-w-lg mx-auto text-xs text-amber-700">
              {result.roll_numbers_cleared} student{result.roll_numbers_cleared === 1 ? '' : 's'} need a new class roll number — the old one is already taken in the new class. Set it in Students.
            </div>
          )}
          {(result.classes_created?.length ?? 0) > 0 && (
            <div data-testid="rollover-classes-created" className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-left max-w-lg mx-auto text-xs text-amber-700">
              New class{result.classes_created!.length === 1 ? '' : 'es'} created: {result.classes_created!.join(', ')}. Assign class teachers and check subjects in Class Management.
            </div>
          )}
          {result.errors.length > 0 && (
            <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-left max-w-lg mx-auto">
              <p className="text-xs font-semibold text-amber-700 mb-2"><Glyph name="warning" /> {result.errors.length} warning(s):</p>
              {result.errors.slice(0, 5).map((e, i) => (
                <p key={i} className="text-xs text-amber-600">{e}</p>
              ))}
            </div>
          )}
          <div className="bg-green-50 border border-green-100 rounded-xl p-4 text-sm text-green-700">
            <strong>Every student's previous class is now permanently recorded.</strong><br />
            Any student profile will show their full academic journey year by year.
          </div>
        </div>
      )}

      {step !== 'done' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">

          {/* LEFT: Academic Years panel */}
          <div className="space-y-4">
            {/* Step indicator */}
            <div className="bg-white border border-border rounded-2xl shadow-sm p-4 space-y-2">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Steps to Rollover</p>
              {[
                { n: 1, testid: 'step-current-year', label: 'Current year', done: !!currentYearObj, hint: currentYearObj ? `✓ ${currentYearObj.label} is current` : 'Create the school’s first year and click "Set as Current"' },
                { n: 2, testid: 'step-next-year', label: 'Create next year', done: !!readiness?.next_year, hint: readiness?.next_year ? `✓ ${readiness.next_year.label} is ready` : 'Create the next academic year below' },
                { n: 3, testid: 'step-fee-year-end', label: 'Fee year-end completed', done: !readiness?.fee_gate_required || !!readiness?.fee_closed, hint: !readiness?.fee_gate_required ? 'Not needed — Fee Management is off for this school' : readiness?.fee_closed ? '✓ Fee year closed' : 'Fee Management → Year-End: decide dues and close the year' },
              ].map(s => (
                <div key={s.n} data-testid={s.testid} className={`flex items-start gap-3 px-3 py-2 rounded-lg ${s.done ? 'bg-green-50' : 'bg-gray-50'}`}>
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 mt-0.5 ${s.done ? 'bg-green-500 text-white' : 'bg-gray-300 text-gray-600'}`}>
                    {s.done ? '✓' : s.n}
                  </div>
                  <div>
                    <p className={`text-xs font-semibold ${s.done ? 'text-green-700' : 'text-gray-700'}`}>{s.label}</p>
                    <p className="text-xs text-muted-foreground">{s.hint}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Create next year — the ONLY place a new academic year is created */}
            {!readiness?.next_year && (
            <div data-testid="create-next-year" className="bg-white border border-border rounded-2xl shadow-sm p-5 space-y-3">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Create Next Academic Year</p>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Label (e.g. 2025-26)</label>
                <input
                  data-testid="new-year-label" readOnly={!!currentYearObj}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 read-only:bg-gray-50"
                  value={newLabel}
                  onChange={e => setNewLabel(e.target.value)}
                  placeholder="2025-26"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Start Date</label>
                  <input type="date"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25"
                    value={newStart} onChange={e => setNewStart(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">End Date</label>
                  <input type="date"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25"
                    value={newEnd} onChange={e => setNewEnd(e.target.value)} />
                </div>
              </div>
              <button data-testid="btn-create-year" onClick={createYear} disabled={creatingYear || !newLabel.trim()}
                className="w-full py-2 bg-primary hover:bg-primary-strong text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50">
                {creatingYear ? 'Creating…' : '+ Create Year'}
              </button>
            </div>
            )}

            {/* All years list */}
            {years.length > 0 && (
              <div className="bg-white border border-border rounded-2xl shadow-sm overflow-hidden">
                <p className="px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide border-b border-gray-50">All Academic Years</p>
                <div className="divide-y divide-gray-50">
                  {years.map(y => (
                    <div key={y.id}
                      className={`px-5 py-3 transition-colors ${
                        y.is_current ? 'bg-green-50/50' :
                        selectedToYear === y.id ? 'bg-indigo-50/60' : 'hover:bg-gray-50'
                      }`}>
                      <div className="flex items-center gap-3">
                        <div className={`w-2 h-2 rounded-full flex-shrink-0 ${y.is_current ? 'bg-green-500' : selectedToYear === y.id ? 'bg-indigo-500' : 'bg-gray-300'}`} />
                        <div className="flex-1">
                          <p className="text-sm font-semibold text-gray-800">{y.label}</p>
                          <p className="text-xs text-muted-foreground">{y.start_date} → {y.end_date}</p>
                          {y.student_snapshot_count > 0 && (
                            <p className="text-[11px] text-indigo-500">{y.student_snapshot_count} students archived</p>
                          )}
                        </div>
                        {/* Action buttons */}
                        <div className="flex gap-2 flex-shrink-0">
                          {y.is_current ? (
                            <span className="text-xs bg-green-100 text-green-700 px-2.5 py-1 rounded-full font-bold">✓ CURRENT</span>
                          ) : !currentYearObj && (
                            <button
                              onClick={() => setAsCurrent(y.id)}
                              disabled={settingCurrent === y.id}
                              className="text-xs bg-green-100 hover:bg-green-200 text-green-700 px-2.5 py-1 rounded-full font-semibold transition-colors disabled:opacity-50"
                            >
                              {settingCurrent === y.id ? '…' : 'Set as Current'}
                            </button>
                          )}
                          {!y.is_current && readiness?.next_year?.id === y.id && (
                            <span className="text-xs bg-primary text-white px-2.5 py-1 rounded-full font-bold">✓ Next Year</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Promotion config + preview */}
          <div className="space-y-4">
            {/* Grade sequence */}
            <div className="bg-white border border-border rounded-2xl shadow-sm p-5 space-y-3">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Grade Sequence</p>
              <p className="text-xs text-muted-foreground">Comma-separated, in order from lowest to highest. Students move to the next grade in this list.</p>
              <textarea
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 resize-none font-mono"
                rows={3}
                value={sequenceStr}
                onChange={e => setSequenceStr(e.target.value)}
              />
              <div className="flex gap-1 flex-wrap">
                {sequence.map((g, i) => (
                  <span key={i} className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-medium">{g}</span>
                ))}
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Final Grade (graduates)</label>
                <input
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 w-28"
                  value={finalGrade}
                  onChange={e => setFinalGrade(e.target.value)}
                  placeholder="12"
                />
              </div>
            </div>

            {/* Promotion preview */}
            <div className="bg-white border border-border rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-50 flex items-center justify-between">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Promotion Preview</p>
                <span className="text-xs text-muted-foreground">{totalStudents} students total</span>
              </div>
              {groups.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground text-sm">No active students found</div>
              ) : (
                <div className="divide-y divide-gray-50 max-h-64 overflow-y-auto">
                  {preview.map((g, i) => (
                    <div key={i} className={`flex items-center gap-3 px-5 py-2.5 text-sm ${g.isGrad ? 'bg-purple-50/50' : ''}`}>
                      <span className="text-gray-600 font-medium w-20">{g.grade}-{g.section}</span>
                      <span className="text-xs text-muted-foreground">{g.student_count} students</span>
                      <span className="ml-auto flex items-center gap-1.5">
                        {g.isGrad ? (
                          <span className="text-xs font-bold text-purple-600 bg-purple-100 px-2 py-0.5 rounded-full"><Glyph name="graduate" /> Graduate</span>
                        ) : g.to ? (
                          <>
                            <span className="text-muted-foreground text-xs">{g.grade}</span>
                            <span className="text-indigo-400">→</span>
                            <span className="text-indigo-700 font-bold text-xs">{g.to}</span>
                          </>
                        ) : (
                          <span className="text-xs text-red-500 bg-red-50 px-2 py-0.5 rounded-full"><Glyph name="warning" /> Not in sequence</span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="px-5 py-3 border-t border-gray-50 bg-gray-50/50 flex gap-4 text-xs text-gray-500">
                <span><Glyph name="up" /> {promoteStudents} promoted</span>
                <span><Glyph name="graduate" /> {gradStudents} graduate</span>
                <span><Glyph name="book" /> {totalStudents} history records</span>
              </div>
            </div>

            {/* Exceptions: repeat a year / change section */}
            <div data-testid="rollover-exceptions" className="bg-white border border-border rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-50 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Exceptions (optional)</p>
                  <p className="text-xs text-muted-foreground mt-0.5">By default everyone moves up one grade and keeps their section. Change it for individual students.</p>
                </div>
                <span data-testid="exceptions-count" className="text-xs text-gray-500 whitespace-nowrap">{repeatCount} repeat · {moveCount} section change</span>
              </div>
              <div className="px-5 py-3 flex items-center gap-3 border-b border-gray-50">
                <input data-testid="exceptions-search" value={studentSearch} onChange={e => setStudentSearch(e.target.value)}
                  placeholder="Search name or class, e.g. 6-A"
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25" />
                <label className="text-xs text-gray-500 flex items-center gap-1.5 whitespace-nowrap">
                  <input data-testid="exceptions-changes-only" type="checkbox" checked={changesOnly} onChange={e => setChangesOnly(e.target.checked)} /> Changes only
                </label>
              </div>
              <div className="divide-y divide-gray-50 max-h-72 overflow-y-auto">
                {visibleStudents.length === 0 ? (
                  <div className="text-center py-6 text-muted-foreground text-sm">{changesOnly ? 'No exceptions set' : 'No students found'}</div>
                ) : visibleStudents.map(st => {
                  const grad = isFinal(st.grade)
                  const target = grad ? null : nextGrade(st.grade as string, sequence)
                  const sections = target ? classes.filter(c => c.grade === target && c.section !== st.section).map(c => c.section) : []
                  const ex = exceptions[st.id]
                  const value = !ex ? 'default' : ex.action === 'repeat' ? 'repeat' : `move:${ex.to_section}`
                  return (
                    <div key={st.id} data-testid={`exception-row-${st.id}`} className={`flex items-center gap-3 px-5 py-2 text-sm ${ex ? 'bg-amber-50/60' : ''}`}>
                      <div className="flex-1 min-w-0">
                        <p className="text-gray-800 font-medium truncate">{st.name}</p>
                        <p className="text-xs text-muted-foreground">{st.grade}-{st.section ?? '—'}{st.school_roll_number != null ? ` · roll ${st.school_roll_number}` : ''}</p>
                      </div>
                      <select data-testid={`exception-select-${st.id}`} value={value} onChange={e => setException(st.id, e.target.value)}
                        className="border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-primary/25">
                        <option value="default">{grad ? 'Graduates' : target ? `Promote → ${target}-${st.section ?? ''}` : '⚠ Not in sequence'}</option>
                        <option value="repeat">↺ Repeat {st.grade}-{st.section ?? ''}</option>
                        {sections.map(sec => <option key={sec} value={`move:${sec}`}>Promote → {target}-{sec}</option>)}
                      </select>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Execute button */}
            {step === 'setup' || step === 'configure' ? (
              <div className="space-y-3">
                {(!currentYearObj || !selectedToYear) && (
                  <div className="bg-amber-50 border border-amber-100 text-amber-700 text-xs px-4 py-3 rounded-xl space-y-1">
                    {!currentYearObj && <p>① Create the school’s first year → click <strong>"Set as Current"</strong></p>}
                    {currentYearObj && !selectedToYear && <p>② Create the next academic year using the form on the left</p>}
                  </div>
                )}
                {readiness?.rolled_over && (
                  <div data-testid="rollover-already-done" className="bg-green-50 border border-green-200 text-green-700 text-xs px-4 py-3 rounded-xl">
                    ✓ {currentYearObj?.label} has already been rolled over. It cannot be run again.
                  </div>
                )}
                {readiness && readiness.fee_gate_required && !readiness.fee_closed && currentYearObj && (
                  <div data-testid="fee-gate-banner" className="bg-red-50 border border-red-100 text-red-700 text-xs px-4 py-3 rounded-xl">
                    <Glyph name="warning" /> Fee year-end for <strong>{currentYearObj.label}</strong> is not completed. Finish it in Fee Management first.
                  </div>
                )}
                <button
                  data-testid="btn-review-rollover"
                  onClick={() => {
                    if (readiness && readiness.fee_gate_required && !readiness.fee_closed) { setShowFeeGate(true); return }
                    setStep('confirm')
                  }}
                  disabled={!currentYearObj || !selectedToYear || groups.length === 0 || !!readiness?.rolled_over}
                  className="w-full py-3 bg-amber-500 hover:bg-amber-600 text-white font-semibold text-sm rounded-xl transition-colors disabled:opacity-40"
                >
                  Review Rollover →
                </button>
              </div>
            ) : step === 'confirm' ? (
              <div className="bg-white border-2 border-red-200 rounded-xl p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <span className="text-2xl"><Glyph name="warning" /></span>
                  <div>
                    <p className="text-sm font-bold text-red-800">This cannot be undone</p>
                    <p className="text-xs text-red-600 mt-1">
                      <strong>{currentYearObj?.label}</strong> → <strong>{years.find(y => y.id === selectedToYear)?.label}</strong><br />
                      {promoteStudents} students promoted{moveCount > 0 ? ` (${moveCount} into a different section)` : ''} · {repeatCount} repeating · {gradStudents} graduated · {totalStudents} history records written
                    </p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <button data-testid="btn-execute-rollover" onClick={doRollover} disabled={rolling}
                    className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold text-sm rounded-lg transition-colors disabled:opacity-50">
                    {rolling ? 'Processing…' : '✓ Execute Rollover'}
                  </button>
                  <button onClick={() => setStep('configure')}
                    className="px-4 py-2.5 border border-gray-200 text-gray-600 text-sm rounded-lg hover:bg-gray-50 transition-colors">
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}
