'use client'

import { useOfflineAttendance } from '@/app/school-admin/hooks/useOfflineAttendance'

// Attendance submitted without internet waits on this device and sends itself later. Shows what is still
// waiting, and anything the school server then refused.
export default function OfflineQueueNotice() {
  const { queue, retryFailed, dismissRejected } = useOfflineAttendance()
  const refused = queue.filter(q => q.terminal)
  const waiting = queue.length - refused.length
  if (queue.length === 0) return null
  return (
    <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status" data-testid="att-offline-queue">
      {waiting > 0 && (
        <p>
          {waiting === 1 ? '1 attendance sheet is' : `${waiting} attendance sheets are`} waiting to be sent from this device.{' '}
          <button type="button" onClick={() => void retryFailed()} data-testid="att-offline-send" className="font-semibold underline underline-offset-2">Send now</button>
        </p>
      )}
      {refused.map(q => <p key={q.id} className="text-red-700">Attendance not saved: {q.reason}</p>)}
      {refused.length > 0 && <button type="button" onClick={() => void dismissRejected()} data-testid="att-offline-dismiss" className="font-semibold underline underline-offset-2">Dismiss</button>}
    </div>
  )
}
