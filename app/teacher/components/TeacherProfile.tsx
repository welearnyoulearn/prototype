'use client'

import { useState } from 'react'
import BirthdayField from '@/app/components/BirthdayField'
import { Glyph } from '@/components/ui/glyph'

type Teacher = {
  id: number
  school_id: number
  name: string
  employee_id: string
  subject: string
  department: string
  qualification: string
  email: string
  phone: string
  staff_type: string
  date_of_joining: string | null
  teaches_grades: string | null
  class_teacher_grade: string | null
  class_teacher_section: string | null
  status: string
  date_of_birth?: string | null
}

type AcademicYearOption = { id: number; label: string; is_current: boolean }

type Props = {
  teacher: Teacher
  onUpdate: (updated: Teacher) => void
  availableYears: AcademicYearOption[]
  selectedAcademicYear: string
  schoolCurrentYear: string
  onSelectYear: (label: string) => void
}

type PwForm = { current: string; next: string; confirm: string }

export default function TeacherProfile({ teacher, onUpdate, availableYears, selectedAcademicYear, schoolCurrentYear, onSelectYear }: Props) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Partial<Teacher>>({})
  const [dob, setDob] = useState(teacher.date_of_birth ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [pwSection, setPwSection] = useState(false)
  const [pwForm, setPwForm] = useState<PwForm>({ current: '', next: '', confirm: '' })
  const [pwError, setPwError] = useState('')
  const [pwSuccess, setPwSuccess] = useState('')
  const [pwSaving, setPwSaving] = useState(false)

  async function handleSave() {
    setSaving(true)
    setError('')
    try {
      if (Object.keys(form).length === 0) { setEditing(false); return }
      const res = await fetch('/api/teacher/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      onUpdate({ ...teacher, ...data })
      setEditing(false)
      setForm({})
      setSuccess('Profile updated successfully')
      setTimeout(() => setSuccess(''), 3000)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  async function handlePasswordChange() {
    setPwError('')
    if (!pwForm.current || !pwForm.next || !pwForm.confirm) {
      setPwError('All fields are required'); return
    }
    if (pwForm.next.length < 8) {
      setPwError('New password must be at least 8 characters'); return
    }
    if (pwForm.next !== pwForm.confirm) {
      setPwError('Passwords do not match'); return
    }
    setPwSaving(true)
    try {
      const res = await fetch(`/api/teachers/${teacher.id}/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: pwForm.current,
          new_password: pwForm.next,
          school_id: teacher.school_id,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setPwSuccess('Password changed successfully')
      setPwForm({ current: '', next: '', confirm: '' })
      setPwSection(false)
      setTimeout(() => setPwSuccess(''), 4000)
    } catch (err: unknown) {
      setPwError(err instanceof Error ? err.message : 'Failed to change password')
    } finally {
      setPwSaving(false)
    }
  }

  const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-primary/25'

  // A teacher keeps their own contact details up to date; everything else belongs to the school admin.
  const fields: { field: 'phone' | 'qualification'; label: string; type?: string }[] = [
    { field: 'phone', label: 'Phone', type: 'tel' },
    { field: 'qualification', label: 'Qualification' },
  ]

  return (
    <div className="mx-auto w-full max-w-5xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-gray-900">My Profile</h2>
          <p className="text-sm text-gray-500 mt-0.5">View and update your information</p>
        </div>
        {!editing ? (
          <button onClick={() => setEditing(true)}
            className="border border-primary/30 text-primary px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary-soft transition-colors">
            Edit Profile
          </button>
        ) : (
          <div className="flex gap-2">
            <button onClick={handleSave} disabled={saving}
              className="bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50">
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button onClick={() => { setEditing(false); setForm({}) }}
              className="border border-gray-200 text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50">
              Cancel
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>
      )}
      {success && (
        <div className="mb-4 bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm font-medium">✓ {success}</div>
      )}

      {/* Avatar + badge */}
      <div className="bg-white rounded-2xl border border-border p-6 mb-4 shadow-xs">
        <div className="flex items-center gap-4 mb-6">
          <div className="w-12 h-12 rounded-md bg-secondary flex items-center justify-center text-primary font-semibold text-xl flex-shrink-0" aria-hidden="true">
            {teacher.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">{teacher.name}</h3>
            <p className="text-sm text-gray-500 font-mono">{teacher.employee_id}</p>
            <div className="flex items-center gap-2 mt-1">
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${teacher.staff_type === 'teaching' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                {teacher.staff_type === 'teaching' ? 'Teaching Staff' : 'Non-Teaching Staff'}
              </span>
              {teacher.class_teacher_grade && teacher.class_teacher_section && (
                <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-orange-100 text-orange-700">
                  CT: Grade {teacher.class_teacher_grade} – Sec {teacher.class_teacher_section}
                </span>
              )}
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${teacher.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                {teacher.status}
              </span>
            </div>
          </div>
        </div>

        {!editing ? (
          <div className="grid grid-cols-2 gap-4">
            {[
              { label: 'Email', value: teacher.email },
              { label: 'Phone', value: teacher.phone },
              { label: 'Subject', value: teacher.subject },
              { label: 'Department', value: teacher.department },
              { label: 'Qualification', value: teacher.qualification },
              { label: 'Date of Joining', value: teacher.date_of_joining ? new Date(teacher.date_of_joining).toLocaleDateString() : null },
              { label: 'Teaches Grades', value: teacher.teaches_grades },
            ].map(({ label, value }) => (
              <div key={label}>
                <p className="text-xs text-muted-foreground mb-0.5">{label}</p>
                <p className="text-sm text-gray-900 font-medium">{value || <span className="text-gray-300">Not set</span>}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">You can change your phone number and qualification. Ask your school admin to change anything else.</p>
            {fields.map(({ field, label, type }) => (
              <div key={field}>
                <label htmlFor={`teacher-profile-${field}`} className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
                <input id={`teacher-profile-${field}`} type={type || 'text'}
                  value={(form[field] as string) ?? (teacher[field] as string) ?? ''}
                  onChange={e => setForm(f => ({ ...f, [field]: e.target.value }))}
                  className={inputCls} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Birthday — saved on its own, like the contact details above (PUT /api/teacher/profile). */}
      <div className="bg-white rounded-2xl border border-border p-6 mb-4 shadow-xs">
        <h3 className="text-base font-semibold text-gray-900 mb-0.5">Birthday</h3>
        <p className="text-xs text-muted-foreground mb-4">Shared with your school so they can wish you on the day</p>
        <BirthdayField
          value={dob}
          endpoint="/api/teacher/auth/date-of-birth"
          kind="adult"
          ring="focus:ring-primary/25"
          accentGradient="from-blue-600 to-blue-700"
          onSaved={setDob}
        />
      </div>

      {/* Password change section */}
      <div className="bg-white rounded-2xl border border-border p-6 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold text-gray-900">Password</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Change your login password</p>
          </div>
          {!pwSection && (
            <button onClick={() => { setPwSection(true); setPwError(''); setPwSuccess('') }}
              className="border border-gray-200 text-gray-600 px-3 py-1.5 rounded-lg text-sm hover:bg-gray-50 transition-colors">
              Change Password
            </button>
          )}
        </div>

        {pwSuccess && (
          <div className="mb-4 bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm font-medium">✓ {pwSuccess}</div>
        )}

        {pwSection && (
          <div className="space-y-3">
            {pwError && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-sm">{pwError}</div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Current Password</label>
              <input type="password" value={pwForm.current}
                onChange={e => setPwForm(f => ({ ...f, current: e.target.value }))}
                className={inputCls} placeholder="Enter current password" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">New Password</label>
              <input type="password" value={pwForm.next}
                onChange={e => setPwForm(f => ({ ...f, next: e.target.value }))}
                className={inputCls} placeholder="Min 8 characters" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Confirm New Password</label>
              <input type="password" value={pwForm.confirm}
                onChange={e => setPwForm(f => ({ ...f, confirm: e.target.value }))}
                className={inputCls} placeholder="Re-enter new password" />
            </div>
            <div className="flex gap-2 pt-1">
              <button onClick={handlePasswordChange} disabled={pwSaving}
                className="bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50">
                {pwSaving ? 'Saving...' : 'Update Password'}
              </button>
              <button onClick={() => { setPwSection(false); setPwForm({ current: '', next: '', confirm: '' }); setPwError('') }}
                className="border border-gray-200 text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Academic year — independent of school admin's active year. Every
          fresh login resets this to whatever school admin has set as
          current; a teacher can look back at a past (closed) year, but that
          list is view-only here — no add/create, that stays a school-admin
          capability. Selecting a non-current year makes the rest of the
          portal (currently: Syllabus tracking) read-only. */}
      {availableYears.length > 0 && (
        <div className="bg-white rounded-2xl border border-border p-6 mt-4 shadow-xs">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-gray-900">Academic Year</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Choose which year to view across your portal. Only the current year is editable.</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={selectedAcademicYear}
              onChange={e => onSelectYear(e.target.value)}
              data-testid="teacher-academic-year-select"
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-primary/25"
            >
              {availableYears.map(y => (
                <option key={y.id} value={y.label}>{y.label}{y.is_current ? ' (current)' : ''}</option>
              ))}
            </select>
            {selectedAcademicYear && selectedAcademicYear !== schoolCurrentYear && (
              <span className="text-xs px-3 py-1.5 rounded-full font-medium bg-amber-100 text-amber-700" data-testid="teacher-year-readonly-badge">
                <Glyph name="eye" /> View only — {selectedAcademicYear} is closed
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
