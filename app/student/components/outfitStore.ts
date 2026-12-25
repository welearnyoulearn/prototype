'use client'

// What Infi is wearing. The choice stays on this device, one for each student who uses it.
import { useEffect, useSyncExternalStore } from 'react'
import { OUTFITS, type OutfitKey } from './infiOutfits'

const key = (studentId: number) => `wlyl-infi-outfit:${studentId}`
let owner: number | null = null
let worn: OutfitKey | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach(l => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** Call once in the portal with the signed-in student; Infi is undressed again when they leave. */
export function useOutfitOwner(studentId: number | undefined) {
  useEffect(() => {
    if (studentId === undefined) return
    owner = studentId
    try { worn = OUTFITS.find(o => o.key === localStorage.getItem(key(studentId)))?.key ?? null } catch { worn = null }
    tell()
    return () => { owner = null; worn = null; tell() }
  }, [studentId])
}

export function wear(outfit: OutfitKey | null) {
  worn = outfit
  if (owner !== null) {
    try { if (outfit) localStorage.setItem(key(owner), outfit); else localStorage.removeItem(key(owner)) } catch { /* storage switched off: worn until the page closes */ }
  }
  tell()
}

export const useWornOutfit = () => useSyncExternalStore(subscribe, () => worn, () => null)
