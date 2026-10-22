import type { Metadata } from 'next'
import { Suspense } from 'react'
import PayBill from './PayBill'

// The public pay link of a WLYL bill. No login: the link itself is the secret. DOCS/PAYMENTS-WORKFLOW.md §2.
export const metadata: Metadata = { title: 'Pay your WLYL bill · WeLearnYouLearn', robots: { index: false, follow: false } }

export default async function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return (
    <Suspense fallback={null}>
      <PayBill token={token} />
    </Suspense>
  )
}
