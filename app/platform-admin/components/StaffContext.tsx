'use client'

import { createContext, useContext } from 'react'
import { can as roleCan, type Permission, type StaffRole } from '@/lib/staff/roles'

export type Staff = { id: number; name: string; role: StaffRole | null; twoStepOn?: boolean; twoStepNeeded?: boolean }
export const StaffContext = createContext<Staff | null>(null)

/** Who is signed in to Platform Admin. `can` hides buttons their role cannot use; the server checks again. */
export function useStaff() {
  const staff = useContext(StaffContext)
  return { id: staff?.id ?? 0, role: staff?.role ?? null, can: (need: Permission | readonly Permission[]) => roleCan(staff?.role, need) }
}
