// Screen Time rules (#647) with no database or browser code, shared by the server, the student portal and the tests.

export type EyeMode = 'evening' | 'always' | 'off'
export const EYE_MODES: readonly EyeMode[] = ['evening', 'always', 'off']

/** Limits a parent can pick, in minutes. null = no limit. */
export const LIMIT_CHOICES: readonly (number | null)[] = [null, 30, 45, 60, 90, 120, 180, 240]
export const MIN_LIMIT_MINUTES = 15
export const MAX_LIMIT_MINUTES = 600

/** One tick reports at most this many seconds, however long the gap. */
export const MAX_TICK_SECONDS = 120
/** How often the portal and the app report, in seconds. */
export const TICK_EVERY_SECONDS = 60
/** Grace added to the time since the last tick, for slow networks. */
export const TICK_SLACK_SECONDS = 10
/** The student is warned when this much is left. */
export const WARN_AT_SECONDS = 5 * 60
/** The 20-20-20 reminder: every 20 minutes of use, look 20 feet away for 20 seconds. */
export const EYE_BREAK_EVERY_MINUTES = 20
export const EYE_BREAK_SECONDS = 20
/** Evening mode is on from 19:00 to 06:00 India time. */
export const EVENING_FROM_HOUR = 19
export const EVENING_TO_HOUR = 6
/** Daily totals are kept this long. */
export const KEEP_DAYS = 60

const IST_OFFSET_MS = 330 * 60 * 1000

/** The India-time calendar day, YYYY-MM-DD. */
export function istDay(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10)
}

/** The India-time hour, 0-23. */
export function istHour(now: Date = new Date()): number {
  return new Date(now.getTime() + IST_OFFSET_MS).getUTCHours()
}

/** Seconds until the next India-time midnight. */
export function secondsToIstMidnight(now: Date = new Date()): number {
  const ist = new Date(now.getTime() + IST_OFFSET_MS)
  const next = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1)
  return Math.max(0, Math.ceil((next - ist.getTime()) / 1000))
}

export function eyeProtectionOn(mode: EyeMode, now: Date = new Date()): boolean {
  if (mode === 'always') return true
  if (mode === 'off') return false
  const h = istHour(now)
  return h >= EVENING_FROM_HOUR || h < EVENING_TO_HOUR
}

/**
 * How many of the reported seconds count. A report can't be longer than the time since the last counted report
 * (plus slack), so two tabs or a tab and the app never count the same minute twice.
 */
export function creditedSeconds(reported: number, lastTickAt: Date | null, now: Date = new Date()): number {
  if (!Number.isFinite(reported) || reported <= 0) return 0
  const capped = Math.min(Math.floor(reported), MAX_TICK_SECONDS)
  if (!lastTickAt) return capped
  const since = Math.floor((now.getTime() - lastTickAt.getTime()) / 1000)
  if (since <= 0) return 0
  return Math.max(0, Math.min(capped, since + TICK_SLACK_SECONDS))
}

export type ScreenTimeStatus = {
  enabled: boolean
  limitMinutes: number | null
  usedSeconds: number
  remainingSeconds: number | null
  locked: boolean
  warn: boolean
  eyeMode: EyeMode
  eyeProtection: boolean
  eyeBreakEveryMinutes: number
  eyeBreakSeconds: number
  tickEverySeconds: number
  resetsInSeconds: number
}

export function buildStatus(input: { enabled: boolean; limitMinutes: number | null; usedSeconds: number; eyeMode: EyeMode }, now: Date = new Date()): ScreenTimeStatus {
  const { enabled, limitMinutes, eyeMode } = input
  const usedSeconds = Math.max(0, Math.floor(input.usedSeconds))
  const remainingSeconds = enabled && limitMinutes != null ? Math.max(0, limitMinutes * 60 - usedSeconds) : null
  return {
    enabled,
    limitMinutes: enabled ? limitMinutes : null,
    usedSeconds,
    remainingSeconds,
    locked: remainingSeconds === 0,
    warn: remainingSeconds != null && remainingSeconds > 0 && remainingSeconds <= WARN_AT_SECONDS,
    eyeMode,
    eyeProtection: enabled && eyeProtectionOn(eyeMode, now),
    eyeBreakEveryMinutes: EYE_BREAK_EVERY_MINUTES,
    eyeBreakSeconds: EYE_BREAK_SECONDS,
    tickEverySeconds: TICK_EVERY_SECONDS,
    resetsInSeconds: secondsToIstMidnight(now),
  }
}

/** "1 h 30 min", "45 min", "under a minute". */
export function minutesLabel(seconds: number): string {
  const total = Math.floor(seconds / 60)
  if (total < 1) return 'under a minute'
  const h = Math.floor(total / 60)
  const m = total % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}

export function limitLabel(minutes: number | null): string {
  return minutes == null ? 'No limit' : minutesLabel(minutes * 60)
}
