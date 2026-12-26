'use client'

import { createContext, useContext } from 'react'

// Set of enabled feature keys for the current school's plan. Shared across
// every portal (school-admin, teacher, ...) that needs to hide UI for a
// feature the school's plan doesn't include — not school-admin-specific.
//
// undefined = no provider above this component (not a plan-gated screen), so
// everything shows. null = the provider is still loading the school's plan,
// so plan-gated UI stays hidden until it is confirmed (fail closed). An empty
// set is a real answer: the plan includes none of these features.
const FeaturesContext = createContext<Set<string> | null | undefined>(undefined)

export const FeaturesProvider = FeaturesContext.Provider

// Returns true if the feature is enabled for this school's plan
export function useFeature(key: string): boolean {
  const features = useContext(FeaturesContext)
  if (features === undefined) return true
  return features?.has(key) ?? false
}

// Returns the full set — use when you need to check multiple features.
// Empty while the plan is still loading.
export function useFeatures(): Set<string> {
  return useContext(FeaturesContext) ?? new Set()
}
