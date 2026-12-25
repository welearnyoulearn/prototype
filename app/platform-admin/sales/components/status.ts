import type { QuoteStatus } from '@/lib/sales/quotes'

export const STATUS_STYLE: Record<QuoteStatus, string> = {
  draft: 'bg-gray-100 text-gray-700', pending: 'bg-amber-100 text-amber-900', approved: 'bg-blue-100 text-blue-800', rejected: 'bg-red-100 text-red-700',
  sent: 'bg-primary-soft text-primary-strong', won: 'bg-green-100 text-green-800', lost: 'bg-gray-200 text-gray-600',
}
