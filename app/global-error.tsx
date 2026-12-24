'use client'

import './globals.css'
import ErrorScreen from '@/components/ErrorScreen'

// Only when the root layout itself breaks, so it brings its own <html> and styles.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-gray-50 antialiased">
        <title>Something went wrong – We Learn You Learn</title>
        <ErrorScreen error={error} onRetry={retry} />
      </body>
    </html>
  )
}
