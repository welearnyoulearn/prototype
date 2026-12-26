'use client'

import { useEffect, useState } from 'react'
import { todayIST } from '@/lib/attendanceRules'

/** True for the first look at the home page each day on this device, which gets the big hello. */
export function useDailyHello(studentId: number): boolean {
  const key = `wlyl-hello:${studentId}`
  const [first] = useState(() => { try { return localStorage.getItem(key) !== todayIST() } catch { return false } })
  useEffect(() => { try { localStorage.setItem(key, todayIST()) } catch { /* storage switched off: no big hello */ } }, [key])
  return first
}

export function isBirthday(dateOfBirth: string | null | undefined): boolean {
  return !!dateOfBirth && dateOfBirth.slice(5, 10) === todayIST().slice(5, 10)
}
