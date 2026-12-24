// After a release, a tab left open asks for page files that no longer exist. A reload fixes it, so do it once
// instead of showing an error. Never while offline: the reload would replace our page with the browser's own.
const KEY = 'wlyl_reloaded_for_update'
const ONCE_EVERY_MS = 60_000

export function isStaleBuildError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'ChunkLoadError' || /loading (css )?chunk|dynamically imported module|importing a module script failed|failed to find server action/i.test(error.message)
}

export function reloadForUpdate(error: unknown): boolean {
  if (typeof window === 'undefined' || !isStaleBuildError(error) || !navigator.onLine) return false
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < ONCE_EVERY_MS) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch { return false } // without storage we could not tell a second time, and would loop
  window.location.reload()
  return true
}
