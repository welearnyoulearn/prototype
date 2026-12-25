'use client'

import { LayoutGrid } from 'lucide-react'

/**
 * The sidebar button that opens the "All features" window: the one filled control in the nav, in the
 * portal's role colour. Unread notifications ride on it as a white count pill.
 */
export default function FeatureLauncherButton({ label, unread = 0, onClick }: {
  label: string
  unread?: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="nav-launcher"
      aria-haspopup="dialog"
      className="wl-launcher group"
    >
      <span className="launcher-shine" aria-hidden="true" />
      <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-white/16">
        <LayoutGrid className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="flex-1 text-left">{label}</span>
      {unread > 0 && (
        <span
          data-testid="nav-badge-launcher"
          aria-label={`${unread} unread notification${unread === 1 ? '' : 's'}`}
          className="inline-flex h-5 min-w-5 flex-shrink-0 items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-extrabold leading-none text-red-600 shadow-sm"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </button>
  )
}
