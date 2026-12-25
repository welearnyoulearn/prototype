'use client'

import ErrorScreen from '@/components/ErrorScreen'

export default function PageError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorScreen error={error} onRetry={retry} />
}
