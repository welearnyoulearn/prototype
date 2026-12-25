'use client'

import { useEffect, useState } from 'react'
import { ROLES, isStaffRole } from '@/lib/staff/roles'
import { Loading } from '@/components/ui/loading'
import { EmptyState } from '@/components/ui/empty-state'
import { ScrollText } from 'lucide-react'

type AuditLog = {
  id: number
  action: string
  entity_type: string
  entity_id: number | null
  entity_name: string | null
  details: Record<string, unknown>
  created_at: string
  actor_email: string | null
}

const staffRole = (r: unknown) => (isStaffRole(r) ? ROLES[r].label : 'No role')

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  create_school:       { label: 'Created School',       color: 'bg-green-100 text-green-700' },
  update_school:       { label: 'Updated School',       color: 'bg-blue-100 text-blue-700' },
  delete_school:       { label: 'Deleted School',       color: 'bg-red-100 text-red-700' },
  update_subscription: { label: 'Changed Plan',         color: 'bg-purple-100 text-purple-700' },
  reset_password:      { label: 'Reset Password',       color: 'bg-amber-100 text-amber-700' },
  plan_renewal_request: { label: 'Renewal Requested',   color: 'bg-amber-100 text-amber-700' },
  school_data_export:  { label: 'School Data Export',   color: 'bg-gray-100 text-gray-700' },
  add_staff:           { label: 'Added Staff',          color: 'bg-green-100 text-green-700' },
  change_staff:        { label: 'Changed Staff Access', color: 'bg-amber-100 text-amber-700' },
  change_demo_school:  { label: 'Changed Demo School',  color: 'bg-gray-100 text-gray-700' },
  reset_staff_login:   { label: 'Reset Staff Sign-in',  color: 'bg-amber-100 text-amber-700' },
  backfill_portal_access: { label: 'Activated Portal Access', color: 'bg-teal-100 text-teal-700' },
  two_step_on:         { label: 'Turned On Two-step',   color: 'bg-green-100 text-green-700' },
  two_step_off:        { label: 'Turned Off Two-step',  color: 'bg-red-100 text-red-700' },
  two_step_new_codes:  { label: 'New Recovery Codes',   color: 'bg-amber-100 text-amber-700' },
  two_step_recovery_used: { label: 'Used Recovery Code', color: 'bg-amber-100 text-amber-700' },
  sign_in:             { label: 'Signed In',            color: 'bg-slate-100 text-slate-700' },
}

// Lines written for any other Platform change (#618) have actions like 'patch subjects/:id'.
const VERB: Record<string, { label: string; color: string }> = {
  post:   { label: 'Added',   color: 'bg-green-50 text-green-700' },
  put:    { label: 'Changed', color: 'bg-blue-50 text-blue-700' },
  patch:  { label: 'Changed', color: 'bg-blue-50 text-blue-700' },
  delete: { label: 'Deleted', color: 'bg-red-50 text-red-700' },
}
function actionMeta(action: string): { label: string; color: string } {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action]
  const [verb, path] = action.split(' ')
  const v = VERB[verb]
  if (!v || !path) return { label: action, color: 'bg-gray-100 text-gray-600' }
  const what = path.split('/').filter(p => p !== ':id').join(' › ').replace(/-/g, ' ')
  return { label: `${v.label} · ${what}`, color: v.color }
}

function formatDetails(action: string, details: Record<string, unknown>): string {
  if (action === 'sign_in') return details.ip ? `from ${details.ip}` : ''
  if (action === 'two_step_recovery_used') return `${details.remaining ?? '?'} left`
  if (/^(post|put|patch|delete) /.test(action) && typeof details.path === 'string') return details.path
  if (action === 'update_subscription') {
    return `${details.from ?? '?'} → ${details.to ?? '?'}`
  }
  if (action === 'plan_renewal_request') {
    return `${details.tier ?? '?'} · ${details.plan_status ?? ''}${details.plan_end_date ? ` · ends ${details.plan_end_date}` : ''}`
  }
  if (action === 'add_staff') return staffRole(details.role)
  if (action === 'change_staff') {
    const [role, status] = [details.role, details.status].map(v => Array.isArray(v) ? v : null)
    return [role && `${staffRole(role[0])} → ${staffRole(role[1])}`, status && (status[1] === 'active' ? 'Switched on' : 'Switched off')].filter(Boolean).join(' · ')
  }
  if (action === 'school_data_export') return `${details.dataset ?? ''}`
  if (action === 'update_school' && Array.isArray(details.updated_fields)) {
    return `Fields: ${(details.updated_fields as string[]).join(', ')}`
  }
  if (action === 'create_school') {
    return `${details.type || ''}${details.city ? ` · ${details.city}` : ''}`
  }
  if (action === 'backfill_portal_access') {
    const parts = [
      details.students_credentialed ? `${details.students_credentialed} student(s)` : '',
      details.parents_credentialed ? `${details.parents_credentialed} parent(s)` : '',
    ].filter(Boolean)
    return `${parts.join(', ') || 'no pending accounts'}${details.actor_label ? ` · by ${details.actor_label}` : ''}`
  }
  return ''
}

export default function AuditLogPage() {
  const [logs, setLogs]     = useState<AuditLog[]>([])
  const [total, setTotal]   = useState(0)
  const [loading, setLoading] = useState(true)
  const [page, setPage]     = useState(0)
  const PAGE_SIZE = 50

  useEffect(() => {
    load(page)
  }, [page])

  async function load(p: number) {
    setLoading(true)
    try {
      const res = await fetch(`/api/platform/audit?limit=${PAGE_SIZE}&offset=${p * PAGE_SIZE}`)
      if (res.ok) {
        const data = await res.json()
        setLogs(data.logs)
        setTotal(data.total)
      }
    } finally { setLoading(false) }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-5xl mx-auto px-6 py-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Audit Log</h1>
            <p className="text-muted-foreground text-sm mt-0.5">{total} total actions recorded</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-border overflow-hidden shadow-xs">
          {loading ? (
            <Loading />
          ) : logs.length === 0 ? (
            <EmptyState icon={ScrollText} className="rounded-2xl border border-border bg-card py-14 shadow-xs" title="No actions recorded yet." />
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-5 py-3 font-medium text-gray-500">Action</th>
                  <th className="text-left px-5 py-3 font-medium text-gray-500">School</th>
                  <th className="text-left px-5 py-3 font-medium text-gray-500">Details</th>
                  <th className="text-left px-5 py-3 font-medium text-gray-500">By</th>
                  <th className="text-left px-5 py-3 font-medium text-gray-500">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.map(log => {
                  const meta = actionMeta(log.action)
                  return (
                    <tr key={log.id} className="hover:bg-gray-50">
                      <td className="px-5 py-3.5">
                        <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${meta.color}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        {log.entity_name ? (
                          <span className="text-gray-800 font-medium">{log.entity_name}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                        {log.entity_id && (
                          <span className="text-muted-foreground text-xs ml-1">#{log.entity_id}</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-gray-500 text-xs">
                        {formatDetails(log.action, log.details) || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-gray-500 text-xs">
                        {log.actor_email || 'System'}
                      </td>
                      <td className="px-5 py-3.5 text-gray-500 text-xs">
                        {new Date(log.created_at).toLocaleString('en-IN', {
                          day: '2-digit', month: 'short', year: 'numeric',
                          hour: '2-digit', minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between mt-4">
            <span className="text-sm text-gray-500">
              Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}
            </span>
            <div className="flex gap-2">
              <button onClick={() => setPage(p => p - 1)} disabled={page === 0}
                className="text-sm px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors">
                Previous
              </button>
              <button onClick={() => setPage(p => p + 1)} disabled={(page + 1) * PAGE_SIZE >= total}
                className="text-sm px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors">
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
