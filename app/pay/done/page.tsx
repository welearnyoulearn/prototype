import type { Metadata } from 'next'
import { Suspense } from 'react'
import PayDone from './PayDone'

export const metadata: Metadata = { title: 'Payment · WeLearnYouLearn', robots: { index: false } }

// Where Cashfree sends a school after it pays a WLYL bill (#650), and a parent after paying school fees (#652).
// Public: the payer may not have a WLYL login on this browser.
export default function PayDonePage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
      <Suspense fallback={<p className="text-sm text-gray-500">Checking your payment…</p>}><PayDone /></Suspense>
    </main>
  )
}
