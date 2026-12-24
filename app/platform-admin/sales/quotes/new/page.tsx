'use client'

import { useRouter } from 'next/navigation'
import QuoteForm from '../../components/QuoteForm'

// Platform Admin → Sales → New quote (#597).
export default function NewQuotePage() {
  const router = useRouter()
  return (
    <div className="max-w-6xl p-6" data-testid="new-quote-page">
      <h1 className="text-xl font-bold text-gray-900">New quote</h1>
      <p className="mt-1 mb-5 text-sm text-gray-500">Prices come from today’s plans. Save it, then share it with the school.</p>
      <QuoteForm onSaved={q => router.replace(`/platform-admin/sales/quotes/${q.id}`)} onCancel={() => router.push('/platform-admin/sales')} />
    </div>
  )
}
