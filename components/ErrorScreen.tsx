'use client'

import { useEffect } from 'react'
import { NetworkError } from '@/lib/network/safeFetch'
import { useNetworkStatus } from '@/lib/network/status'
import { isStaleBuildError, reloadForUpdate } from '@/lib/network/staleBuild'

// The one crash screen: used by the error pages and by SectionBoundary. Says what to do, never what broke.
export default function ErrorScreen({ error, onRetry, compact = false }: { error: unknown; onRetry: () => void; compact?: boolean }) {
  useEffect(() => { if (!reloadForUpdate(error)) console.error('[screen]', error) }, [error])
  useEffect(() => {
    if (compact) return
    useNetworkStatus.setState({ pageError: true })
    return () => useNetworkStatus.setState({ pageError: false })
  }, [compact])
  // A page file that failed to download stays failed until the page is loaded again.
  const missingFile = isStaleBuildError(error)
  const lost = error instanceof NetworkError
  return (
    <div role="alert" data-testid={compact ? 'section-error' : 'page-error'} className={`flex flex-col items-center justify-center px-6 text-center ${compact ? 'min-h-[320px] py-10' : 'min-h-screen py-16'}`}>
      <h1 className="text-xl font-bold text-gray-900">{missingFile ? 'This page could not be opened' : lost ? 'We could not connect' : 'Something went wrong here'}</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-600">
        {missingFile
          ? 'Check your internet, then reload the page.'
          : lost ? error.message : 'Everything you saved earlier is safe. Please try again, and if it happens again reload the page.'}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {!missingFile && <button type="button" data-testid="error-retry" onClick={onRetry} className="min-h-11 rounded-lg bg-[var(--look-action,#235b46)] px-5 text-sm font-semibold text-white hover:bg-[var(--look-action-strong,#1b4837)]">Try again</button>}
        <button type="button" data-testid="error-reload" onClick={() => window.location.reload()} className="min-h-11 rounded-lg border border-gray-300 bg-white px-5 text-sm font-semibold text-gray-800 hover:bg-gray-50">Reload page</button>
      </div>
    </div>
  )
}
